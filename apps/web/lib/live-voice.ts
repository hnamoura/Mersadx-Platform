"use client";

import * as React from "react";

export const LIVE_VOICE_ICE_SERVERS: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
];

export type VoiceSignalPayload =
  | { kind: "host-voice-status"; hostPeerId: string; enabled: boolean; muted: boolean }
  | { kind: "listener-join"; listenerPeerId: string }
  | { kind: "listener-leave"; listenerPeerId: string }
  | { kind: "offer"; from: string; to: string; sdp: RTCSessionDescriptionInit }
  | { kind: "answer"; from: string; to: string; sdp: RTCSessionDescriptionInit }
  | { kind: "ice"; from: string; to: string; candidate: RTCIceCandidateInit };

export interface LiveVoiceChannelLike {
  send: (msg: { type: "broadcast"; event: string; payload: any }) => Promise<any> | void;
}

export interface LiveVoiceState {
  voiceSupported: boolean;
  voiceActive: boolean;
  micMuted: boolean;
  listenerJoined: boolean;
  speakerMuted: boolean;
  hostVoiceAvailable: boolean;
  hostMicMuted: boolean;
  listenerCount: number;
  voiceError: string | null;
  remoteAudioRef: React.RefObject<HTMLAudioElement | null>;
  startVoice: () => Promise<void>;
  stopVoice: () => void;
  toggleMicMute: () => void;
  joinVoice: () => void;
  leaveVoice: () => void;
  toggleSpeakerMute: () => void;
  handleSignal: (payload: VoiceSignalPayload) => void;
  announceStatus: () => void;
}

export function isVoiceSignalForPeer(payload: VoiceSignalPayload | null | undefined, peerId: string): boolean {
  if (!payload || typeof payload !== "object") return false;
  if (payload.kind === "offer" || payload.kind === "answer" || payload.kind === "ice") {
    return payload.to === peerId;
  }
  return true;
}

export function useLiveRoomVoice({
  roomId,
  isHost,
  channel,
}: {
  roomId: string | null;
  isHost: boolean;
  channel: LiveVoiceChannelLike | null;
}): LiveVoiceState {
  const peerIdRef = React.useRef<string>(
    `peer-${Math.random().toString(36).slice(2, 10)}`
  );
  const channelRef = React.useRef<LiveVoiceChannelLike | null>(channel);
  channelRef.current = channel;

  const localStreamRef = React.useRef<MediaStream | null>(null);
  const hostPeersRef = React.useRef<Map<string, RTCPeerConnection>>(new Map());
  const listenerPcRef = React.useRef<RTCPeerConnection | null>(null);
  const remoteAudioRef = React.useRef<HTMLAudioElement | null>(null);

  const [voiceActive, setVoiceActive] = React.useState(false);
  const [micMuted, setMicMuted] = React.useState(false);
  const [listenerJoined, setListenerJoined] = React.useState(false);
  const [speakerMuted, setSpeakerMuted] = React.useState(false);
  const [hostVoiceAvailable, setHostVoiceAvailable] = React.useState(false);
  const [hostMicMuted, setHostMicMuted] = React.useState(false);
  const [listenerCount, setListenerCount] = React.useState(0);
  const [voiceError, setVoiceError] = React.useState<string | null>(null);

  const voiceActiveRef = React.useRef(false);
  voiceActiveRef.current = voiceActive;
  const micMutedRef = React.useRef(false);
  micMutedRef.current = micMuted;
  const listenerJoinedRef = React.useRef(false);
  listenerJoinedRef.current = listenerJoined;

  const voiceSupported =
    typeof window !== "undefined" && typeof window.RTCPeerConnection !== "undefined";

  const sendSignal = React.useCallback((payload: VoiceSignalPayload) => {
    const ch = channelRef.current;
    if (!ch) return;
    try {
      void ch.send({ type: "broadcast", event: "voice-signal", payload });
    } catch {
      // ignore offline channel
    }
  }, []);

  const announceStatus = React.useCallback(() => {
    if (!isHost) return;
    sendSignal({
      kind: "host-voice-status",
      hostPeerId: peerIdRef.current,
      enabled: voiceActiveRef.current,
      muted: micMutedRef.current,
    });
  }, [isHost, sendSignal]);

  const cleanupAllPeers = React.useCallback(() => {
    for (const pc of hostPeersRef.current.values()) {
      try {
        pc.close();
      } catch {
        // ignore
      }
    }
    hostPeersRef.current.clear();
    setListenerCount(0);

    if (listenerPcRef.current) {
      try {
        listenerPcRef.current.close();
      } catch {
        // ignore
      }
      listenerPcRef.current = null;
    }
    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      localStreamRef.current = null;
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = null;
    }
  }, []);

  const stopVoice = React.useCallback(() => {
    cleanupAllPeers();
    setVoiceActive(false);
    setMicMuted(false);
    setVoiceError(null);
    if (isHost) {
      sendSignal({
        kind: "host-voice-status",
        hostPeerId: peerIdRef.current,
        enabled: false,
        muted: true,
      });
    }
  }, [cleanupAllPeers, isHost, sendSignal]);

  const startVoice = React.useCallback(async () => {
    if (!isHost) return;
    setVoiceError(null);
    if (!voiceSupported || !navigator?.mediaDevices?.getUserMedia) {
      setVoiceError("Microphone WebRTC is unavailable in this browser");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      localStreamRef.current = stream;
      for (const t of stream.getAudioTracks()) {
        t.enabled = true;
      }
      setVoiceActive(true);
      setMicMuted(false);
      voiceActiveRef.current = true;
      micMutedRef.current = false;
      sendSignal({
        kind: "host-voice-status",
        hostPeerId: peerIdRef.current,
        enabled: true,
        muted: false,
      });
    } catch (err: any) {
      setVoiceError(String(err?.message || "Microphone access denied"));
    }
  }, [isHost, sendSignal, voiceSupported]);

  const toggleMicMute = React.useCallback(() => {
    if (!isHost || !localStreamRef.current) return;
    const nextMuted = !micMutedRef.current;
    for (const track of localStreamRef.current.getAudioTracks()) {
      track.enabled = !nextMuted;
    }
    micMutedRef.current = nextMuted;
    setMicMuted(nextMuted);
    sendSignal({
      kind: "host-voice-status",
      hostPeerId: peerIdRef.current,
      enabled: voiceActiveRef.current,
      muted: nextMuted,
    });
  }, [isHost, sendSignal]);

  const leaveVoice = React.useCallback(() => {
    if (listenerPcRef.current) {
      try {
        listenerPcRef.current.close();
      } catch {
        // ignore
      }
      listenerPcRef.current = null;
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = null;
    }
    if (listenerJoinedRef.current) {
      sendSignal({ kind: "listener-leave", listenerPeerId: peerIdRef.current });
    }
    listenerJoinedRef.current = false;
    setListenerJoined(false);
    setSpeakerMuted(false);
  }, [sendSignal]);

  const joinVoice = React.useCallback(() => {
    if (isHost) return;
    setVoiceError(null);
    if (!voiceSupported) {
      setVoiceError("WebRTC voice is unavailable in this browser");
      return;
    }
    listenerJoinedRef.current = true;
    setListenerJoined(true);
    setSpeakerMuted(false);
    sendSignal({ kind: "listener-join", listenerPeerId: peerIdRef.current });
  }, [isHost, sendSignal, voiceSupported]);

  const toggleSpeakerMute = React.useCallback(() => {
    setSpeakerMuted((prev) => {
      const next = !prev;
      if (remoteAudioRef.current) {
        remoteAudioRef.current.muted = next;
      }
      return next;
    });
  }, []);

  const handleSignal = React.useCallback(
    (payload: VoiceSignalPayload) => {
      if (!payload || !isVoiceSignalForPeer(payload, peerIdRef.current)) return;

      if (payload.kind === "host-voice-status") {
        if (!isHost) {
          setHostVoiceAvailable(Boolean(payload.enabled));
          setHostMicMuted(Boolean(payload.muted));
          if (!payload.enabled && listenerJoinedRef.current) {
            leaveVoice();
          }
        }
        return;
      }

      // Host receives listener-join / answer / ice
      if (isHost) {
        if (payload.kind === "listener-leave") {
          const existing = hostPeersRef.current.get(payload.listenerPeerId);
          if (existing) {
            try {
              existing.close();
            } catch {
              // ignore
            }
            hostPeersRef.current.delete(payload.listenerPeerId);
            setListenerCount(hostPeersRef.current.size);
          }
          return;
        }

        if (payload.kind === "listener-join") {
          if (!voiceActiveRef.current || !localStreamRef.current || !voiceSupported) return;
          const prevPc = hostPeersRef.current.get(payload.listenerPeerId);
          if (prevPc) {
            try {
              prevPc.close();
            } catch {
              // ignore
            }
          }
          const pc = new window.RTCPeerConnection({ iceServers: LIVE_VOICE_ICE_SERVERS });
          hostPeersRef.current.set(payload.listenerPeerId, pc);
          setListenerCount(hostPeersRef.current.size);

          for (const track of localStreamRef.current.getAudioTracks()) {
            pc.addTrack(track, localStreamRef.current);
          }
          pc.onicecandidate = (ev) => {
            if (ev.candidate) {
              sendSignal({
                kind: "ice",
                from: peerIdRef.current,
                to: payload.listenerPeerId,
                candidate: ev.candidate.toJSON(),
              });
            }
          };
          pc.onconnectionstatechange = () => {
            if (pc.connectionState === "failed" || pc.connectionState === "closed" || pc.connectionState === "disconnected") {
              hostPeersRef.current.delete(payload.listenerPeerId);
              setListenerCount(hostPeersRef.current.size);
            }
          };
          void pc
            .createOffer()
            .then((offer) => pc.setLocalDescription(offer).then(() => offer))
            .then((offer) => {
              sendSignal({
                kind: "offer",
                from: peerIdRef.current,
                to: payload.listenerPeerId,
                sdp: offer,
              });
            })
            .catch(() => {});
          return;
        }

        if (payload.kind === "answer") {
          const pc = hostPeersRef.current.get(payload.from);
          if (pc) {
            void pc.setRemoteDescription(new window.RTCSessionDescription(payload.sdp)).catch(() => {});
          }
          return;
        }

        if (payload.kind === "ice") {
          const pc = hostPeersRef.current.get(payload.from);
          if (pc && payload.candidate) {
            void pc.addIceCandidate(new window.RTCIceCandidate(payload.candidate)).catch(() => {});
          }
        }
        return;
      }

      // Listener receives offer / ice
      if (payload.kind === "offer") {
        if (!listenerJoinedRef.current || !voiceSupported) return;
        if (listenerPcRef.current) {
          try {
            listenerPcRef.current.close();
          } catch {
            // ignore
          }
        }
        const pc = new window.RTCPeerConnection({ iceServers: LIVE_VOICE_ICE_SERVERS });
        listenerPcRef.current = pc;
        pc.ontrack = (ev) => {
          const stream = ev.streams?.[0] ?? new MediaStream([ev.track]);
          if (remoteAudioRef.current) {
            remoteAudioRef.current.srcObject = stream;
            remoteAudioRef.current.muted = speakerMuted;
            void remoteAudioRef.current.play().catch(() => {});
          }
        };
        pc.onicecandidate = (ev) => {
          if (ev.candidate) {
            sendSignal({
              kind: "ice",
              from: peerIdRef.current,
              to: payload.from,
              candidate: ev.candidate.toJSON(),
            });
          }
        };
        void pc
          .setRemoteDescription(new window.RTCSessionDescription(payload.sdp))
          .then(() => pc.createAnswer())
          .then((ans) => pc.setLocalDescription(ans).then(() => ans))
          .then((ans) => {
            sendSignal({
              kind: "answer",
              from: peerIdRef.current,
              to: payload.from,
              sdp: ans,
            });
          })
          .catch(() => {});
        return;
      }

      if (payload.kind === "ice") {
        const pc = listenerPcRef.current;
        if (pc && payload.candidate) {
          void pc.addIceCandidate(new window.RTCIceCandidate(payload.candidate)).catch(() => {});
        }
      }
    },
    [isHost, leaveVoice, sendSignal, speakerMuted, voiceSupported]
  );

  // Reset and tear down peers when room changes or unmounts
  React.useEffect(() => {
    const currentPeerId = peerIdRef.current;
    return () => {
      if (!isHost && listenerJoinedRef.current) {
        sendSignal({ kind: "listener-leave", listenerPeerId: currentPeerId });
      }
      if (isHost && voiceActiveRef.current) {
        sendSignal({
          kind: "host-voice-status",
          hostPeerId: currentPeerId,
          enabled: false,
          muted: true,
        });
      }
      cleanupAllPeers();
      setVoiceActive(false);
      setMicMuted(false);
      setListenerJoined(false);
      setHostVoiceAvailable(false);
      setHostMicMuted(false);
    };
  }, [roomId, isHost, cleanupAllPeers, sendSignal]);

  return {
    voiceSupported,
    voiceActive,
    micMuted,
    listenerJoined,
    speakerMuted,
    hostVoiceAvailable,
    hostMicMuted,
    listenerCount,
    voiceError,
    remoteAudioRef,
    startVoice,
    stopVoice,
    toggleMicMute,
    joinVoice,
    leaveVoice,
    toggleSpeakerMute,
    handleSignal,
    announceStatus,
  };
}
