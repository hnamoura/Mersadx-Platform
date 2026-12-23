"use client";

import * as React from "react";
import Link from "next/link";
import { MarketingNav } from "@/components/layout/MarketingNav";
import { MarketingFooter } from "@/components/layout/MarketingFooter";
import { MobileNav } from "@/components/layout/MobileNav";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { getApiBaseUrl } from "@/lib/api";
import type { Kline } from "@mersadx/shared";
import { fetchUnifiedKlines } from "@/lib/market-data";
import { getSupabaseClient } from "@/lib/supabase";
import { useToast } from "@/lib/toast";
import { computeAnalystStats, type AnalystPrediction, type AnalystStats } from "@/lib/ideas-utils";
import { PropChallengeSimulator } from "@/components/challenges/PropChallengeSimulator";
import type { PropChallengeRules } from "@/lib/prop-challenge";
import {
  Trophy,
  TrendingUp,
  TrendingDown,
  Minus,
  RefreshCw,
  Users,
  Swords,
  ShieldCheck,
  Flame,
  Copy,
  StepForward,
  Award,
} from "lucide-react";

const CROWD_ASSETS = [
  { symbol: "BTCUSDT", labelAr: "بيتكوين (BTC)", labelEn: "Bitcoin (BTC)" },
  { symbol: "ETHUSDT", labelAr: "إيثيريوم (ETH)", labelEn: "Ethereum (ETH)" },
  { symbol: "SOLUSDT", labelAr: "سولانا (SOL)", labelEn: "Solana (SOL)" },
  { symbol: "GC=F", labelAr: "الذهب (XAU/USD)", labelEn: "Gold (XAU/USD)" },
  { symbol: "EURUSD=X", labelAr: "يورو / دولار", labelEn: "EUR/USD" },
  { symbol: "NVDA", labelAr: "إنفيديا (NVDA)", labelEn: "NVIDIA (NVDA)" },
];

const FUNDED_ASSETS = [
  { symbol: "BTCUSDT", labelAr: "بيتكوين", labelEn: "BTC" },
  { symbol: "ETHUSDT", labelAr: "إيثيريوم", labelEn: "ETH" },
  { symbol: "SOLUSDT", labelAr: "سولانا", labelEn: "SOL" },
  { symbol: "GC=F", labelAr: "الذهب", labelEn: "GOLD" },
  { symbol: "EURUSD=X", labelAr: "يورو/دولار", labelEn: "EUR/USD" },
  { symbol: "NVDA", labelAr: "إنفيديا", labelEn: "NVDA" },
];

type ChallengeTab = "arena" | "funded" | "leaderboard" | "analysts";

type FundedClosedTrade = {
  side: "long" | "short";
  qty: number;
  entry: number;
  exit: number;
  pnl: number;
  reason: string;
  bar_idx: number;
};

type FundedRunState = {
  id: string;
  symbol: string;
  timeframe: string;
  status: "active" | "passed" | "breached" | "completed";
  initial_balance: number;
  equity: number;
  peak_equity: number;
  max_drawdown_pct: number;
  idx: number;
  bars_total: number;
  cash: number;
  pos: { side: "long" | "short"; qty: number; entry: number; sl?: number | null; tp?: number | null } | null;
  last_event?: string | null;
  visible_bars: Array<{ time: number; open: number; high: number; low: number; close: number; volume: number }>;
  trades?: FundedClosedTrade[];
  equity_history?: number[];
  current_utc_day?: string;
  day_start_baseline?: number;
  daily_loss_floor?: number;
  max_drawdown_floor?: number;
  profit_target_level?: number;
  trading_days_utc?: string[];
};

type LeaderboardRow = {
  user_id: string;
  name: string;
  rating: number;
  wins: number;
  losses: number;
  streak: number;
};

export default function ChallengesPage() {
  const { tx } = useLocale();
  const { profile, setAuthModalOpen } = useChartStore();
  const { add: addToast } = useToast();

  const [activeTab, setActiveTab] = React.useState<ChallengeTab>("arena");

  const [votes, setVotes] = React.useState<Record<string, { buy: number; sell: number; myVote?: "buy" | "sell" }>>({
    BTCUSDT: { buy: 0, sell: 0 },
    ETHUSDT: { buy: 0, sell: 0 },
    SOLUSDT: { buy: 0, sell: 0 },
    "GC=F": { buy: 0, sell: 0 },
    "EURUSD=X": { buy: 0, sell: 0 },
    NVDA: { buy: 0, sell: 0 },
  });

  // Blind Puzzle & 1v1 Duel
  const [rating, setRating] = React.useState(1200);
  const [wins, setWins] = React.useState(0);
  const [losses, setLosses] = React.useState(0);
  const [streak, setStreak] = React.useState(0);
  const [puzzleBars, setPuzzleBars] = React.useState<Kline[]>([]);
  const [puzzleFuture, setPuzzleFuture] = React.useState<Kline[]>([]);
  const [puzzleMeta, setPuzzleMeta] = React.useState<{ sym: string; tf: string; start: number } | null>(null);
  const [isDuelMode, setIsDuelMode] = React.useState(false);
  const [revealed, setRevealed] = React.useState(false);
  const [puzzleSubmitting, setPuzzleSubmitting] = React.useState(false);
  const [lastOutcome, setLastOutcome] = React.useState<{ guess: string; actual: string; delta: number; pct: number } | null>(null);
  const [loadingPuzzle, setLoadingPuzzle] = React.useState(false);
  const [puzzleError, setPuzzleError] = React.useState(false);

  // Funded Challenge ($100k Prop Simulation backed by server runs)
  const [fundedSym, setFundedSym] = React.useState("BTCUSDT");
  const [fundedRun, setFundedRun] = React.useState<FundedRunState | null>(null);
  const [fundedLoading, setFundedLoading] = React.useState(false);
  const [fundedError, setFundedError] = React.useState<string | null>(null);
  const [fundedActing, setFundedActing] = React.useState(false);
  const [riskPct, setRiskPct] = React.useState(30);
  const [fundedSlInput, setFundedSlInput] = React.useState("");
  const [fundedTpInput, setFundedTpInput] = React.useState("");
  const [selectedPropRules, setSelectedPropRules] = React.useState<PropChallengeRules | null>(null);

  // Top Traders Leaderboard & Analyst Leaderboard
  const [leaderboard, setLeaderboard] = React.useState<LeaderboardRow[]>([]);
  const [analystsBoard, setAnalystsBoard] = React.useState<AnalystStats[]>([]);

  const loadAnalystLeaderboard = React.useCallback(async () => {
    const sb = getSupabaseClient();
    if (!sb) return;
    const { data } = await sb
      .from("analyst_predictions")
      .select("id,user_id,author_name,symbol,timeframe,direction,entry_price,stop_price,target_price,status,pnl_pct,notes,created_at")
      .order("created_at", { ascending: false })
      .limit(200);
    if (Array.isArray(data)) {
      setAnalystsBoard(computeAnalystStats(data as AnalystPrediction[]));
    }
  }, []);

  const getToken = React.useCallback(async () => {
    const sb = getSupabaseClient();
    if (!sb) return null;
    const { data } = await sb.auth.getSession();
    return data.session?.access_token ?? null;
  }, []);

  const loadLeaderboard = React.useCallback(async () => {
    const sb = getSupabaseClient();
    if (!sb) return;
    const { data } = await sb
      .from("challenge_scores")
      .select("user_id,rating,wins,losses,streak")
      .order("rating", { ascending: false })
      .limit(12);
    if (!Array.isArray(data) || data.length === 0) {
      setLeaderboard([]);
      return;
    }
    const ids = data.map((r: any) => String(r.user_id));
    const names: Record<string, string> = {};
    try {
      const { data: authors } = await sb.rpc("list_public_script_authors", { p_owner_ids: ids });
      if (Array.isArray(authors)) {
        for (const a of authors as any[]) {
          names[String(a.id)] = String(a.display_name || a.username || `Trader ${String(a.id).slice(0, 6)}`);
        }
      }
    } catch {
      // ignore if RPC unavailable
    }
    setLeaderboard(
      (data as any[]).map((r) => ({
        user_id: String(r.user_id),
        name: names[String(r.user_id)] || `Trader ${String(r.user_id).slice(0, 6)}`,
        rating: Number(r.rating ?? 1200),
        wins: Number(r.wins ?? 0),
        losses: Number(r.losses ?? 0),
        streak: Number(r.streak ?? 0),
      }))
    );
  }, []);

  const loadPuzzleWithSeed = React.useCallback(async (seedSym?: string, seedTf?: string, seedStart?: number) => {
    setLoadingPuzzle(true);
    setPuzzleError(false);
    setRevealed(false);
    setLastOutcome(null);
    try {
      const syms = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "BNBUSDT"];
      const pickSym = seedSym && syms.includes(seedSym) ? seedSym : syms[Math.floor(Math.random() * syms.length)];
      const pickTf = seedTf || "4h";
      const { klines } = await fetchUnifiedKlines(pickSym, pickTf, 300);
      if (klines.length >= 60) {
        const maxStart = Math.max(0, klines.length - 52);
        const start = typeof seedStart === "number" && !Number.isNaN(seedStart)
          ? Math.max(0, Math.min(maxStart, seedStart))
          : Math.floor(Math.random() * (maxStart + 1));
        setPuzzleBars(klines.slice(start, start + 38));
        setPuzzleFuture(klines.slice(start + 38, start + 50));
        setPuzzleMeta({ sym: pickSym, tf: pickTf, start });
      } else {
        setPuzzleError(true);
      }
    } catch {
      setPuzzleError(true);
    } finally {
      setLoadingPuzzle(false);
    }
  }, []);

  const startFreshFundedChallenge = React.useCallback(
    async (sym = fundedSym) => {
      const token = await getToken();
      if (!token) return;
      setFundedLoading(true);
      setFundedError(null);
      try {
        const resp = await fetch(`${getApiBaseUrl()}/api/v1/challenges/funded`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            symbol: sym,
            timeframe: "1h",
            ...(selectedPropRules
              ? {
                  rules: {
                    initial_balance: selectedPropRules.initialBalance,
                    profit_target_pct: selectedPropRules.profitTargetPct,
                    daily_dd_pct: selectedPropRules.dailyDdLimitPct,
                    max_dd_pct: selectedPropRules.maxDdLimitPct,
                    drawdown_mode: selectedPropRules.drawdownMode,
                    lock_trailing_at_initial: selectedPropRules.lockTrailingAtInitial,
                    min_trading_days: selectedPropRules.minTradingDays,
                  },
                }
              : {}),
          }),
        });
        const json = await resp.json().catch(() => ({}));
        if (!resp.ok) throw new Error(json.detail || `Error ${resp.status}`);
        if (json.run) {
          setFundedRun(json.run as FundedRunState);
          setFundedSym(String(json.run.symbol || sym));
          setFundedSlInput("");
          setFundedTpInput("");
        }
      } catch (err: any) {
        setFundedError(err?.message || tx("تعذر بدء اختبار التمويل", "Funded Start Failed"));
        addToast({ title: tx("تعذر بدء اختبار التمويل", "Funded Start Failed"), description: err?.message, type: "error" });
      } finally {
        setFundedLoading(false);
      }
    },
    [fundedSym, getToken, addToast, tx, selectedPropRules]
  );

  const loadFundedChallenge = React.useCallback(async () => {
    const token = await getToken();
    if (!token) return;
    setFundedLoading(true);
    setFundedError(null);
    try {
      const resp = await fetch(`${getApiBaseUrl()}/api/v1/challenges/funded`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await resp.json().catch(() => ({}));
      if (resp.ok && json.run) {
        setFundedRun(json.run as FundedRunState);
        setFundedSym(String(json.run.symbol || "BTCUSDT"));
      } else if (!resp.ok) {
        throw new Error(json.detail || `Error ${resp.status}`);
      } else {
        await startFreshFundedChallenge(fundedSym);
      }
    } catch (err: any) {
      setFundedError(err?.message || tx("تعذر تحميل اختبار التمويل", "Failed to load funded run"));
    } finally {
      setFundedLoading(false);
    }
  }, [getToken, startFreshFundedChallenge, fundedSym, tx]);

  React.useEffect(() => {
    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      const duelParam = sp.get("duel");
      if (duelParam) {
        const [dSym, dTf, dStartRaw] = duelParam.split(":");
        const dStart = Number(dStartRaw);
        if (dSym && !Number.isNaN(dStart)) {
          setIsDuelMode(true);
          void loadPuzzleWithSeed(dSym, dTf || "4h", dStart);
          return;
        }
      }
    }
    setIsDuelMode(false);
    void loadPuzzleWithSeed();
  }, [loadPuzzleWithSeed]);

  React.useEffect(() => {
    if (profile && !fundedRun) {
      void loadFundedChallenge();
    }
  }, [profile, fundedRun, loadFundedChallenge]);

  React.useEffect(() => {
    const sb = getSupabaseClient();
    if (!sb) return;
    let active = true;
    const today = new Date().toISOString().slice(0, 10);

    void sb
      .rpc("list_crowd_sentiment_today")
      .then(async ({ data, error }) => {
        let rows: any[] = Array.isArray(data) ? data : [];
        if (error) {
          const fallback = await sb
            .from("crowd_votes")
            .select("user_id,symbol,direction")
            .eq("vote_date", today);
          rows = Array.isArray(fallback.data) ? fallback.data : [];
        }
        if (!active) return;
        setVotes(() => {
          const next: Record<string, { buy: number; sell: number; myVote?: "buy" | "sell" }> = {};
          for (const a of CROWD_ASSETS) next[a.symbol] = { buy: 0, sell: 0 };
          for (const r of rows) {
            const sym = String(r.symbol);
            if (!next[sym]) next[sym] = { buy: 0, sell: 0 };
            if (typeof r.buy_count === "number" || typeof r.sell_count === "number") {
              next[sym].buy = Number(r.buy_count ?? 0);
              next[sym].sell = Number(r.sell_count ?? 0);
              if (r.my_vote === "buy" || r.my_vote === "sell") next[sym].myVote = r.my_vote;
            } else {
              if (r.direction === "buy") next[sym].buy += 1;
              else if (r.direction === "sell") next[sym].sell += 1;
              if (profile && r.user_id === profile.id) {
                next[sym].myVote = r.direction === "buy" ? "buy" : "sell";
              }
            }
          }
          return next;
        });
      });

    if (profile) {
      void sb
        .from("challenge_scores")
        .select("*")
        .eq("user_id", profile.id)
        .maybeSingle()
        .then(({ data }) => {
          if (active && data) {
            setRating(Number(data.rating ?? 1200));
            setWins(Number(data.wins ?? 0));
            setLosses(Number(data.losses ?? 0));
            setStreak(Number(data.streak ?? 0));
          }
        });
    }

    void loadLeaderboard();

    return () => {
      active = false;
    };
  }, [profile, loadLeaderboard]);

  const submitCrowdVote = (sym: string, dir: "buy" | "sell") => {
    setVotes((prev) => {
      const cur = prev[sym] ?? { buy: 0, sell: 0 };
      if (cur.myVote === dir) return prev;
      return {
        ...prev,
        [sym]: {
          buy: dir === "buy" ? cur.buy + 1 : cur.myVote === "buy" ? Math.max(0, cur.buy - 1) : cur.buy,
          sell: dir === "sell" ? cur.sell + 1 : cur.myVote === "sell" ? Math.max(0, cur.sell - 1) : cur.sell,
          myVote: dir,
        },
      };
    });
    const sb = getSupabaseClient();
    if (sb && profile) {
      void sb
        .from("crowd_votes")
        .upsert(
          { user_id: profile.id, symbol: sym, direction: dir },
          { onConflict: "user_id,symbol,vote_date" }
        );
    }
  };

  const answerPuzzle = async (guess: "up" | "down" | "flat") => {
    if (revealed || puzzleSubmitting || !puzzleMeta || puzzleBars.length === 0 || puzzleFuture.length === 0) return;
    const token = await getToken();
    if (!token) {
      addToast({ title: tx("سجّل دخولك لتوثيق النتيجة", "Sign in to record official ELO"), type: "warning" });
      return;
    }
    setPuzzleSubmitting(true);
    try {
      const resp = await fetch(`${getApiBaseUrl()}/api/v1/challenges/puzzle-result`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          symbol: puzzleMeta.sym,
          timeframe: puzzleMeta.tf,
          start: puzzleMeta.start,
          guess,
        }),
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(json.detail || `Error ${resp.status}`);
      if (json.score) {
        setRating(Number(json.score.rating ?? rating));
        setWins(Number(json.score.wins ?? wins));
        setLosses(Number(json.score.losses ?? losses));
        setStreak(Number(json.score.streak ?? streak));
      }
      setRevealed(true);
      setLastOutcome({
        guess,
        actual: String(json.actual),
        delta: Number(json.delta ?? 0),
        pct: Number(json.pct ?? 0),
      });
      void loadLeaderboard();
    } catch (err: any) {
      addToast({ title: tx("تعذر التحقق من اللغز", "Puzzle Scoring Error"), description: err?.message, type: "error" });
    } finally {
      setPuzzleSubmitting(false);
    }
  };

  const sendFundedAction = async (action: "next_bar" | "buy" | "sell" | "close") => {
    if (!fundedRun || fundedActing) return;
    const token = await getToken();
    if (!token) return;
    setFundedActing(true);
    try {
      const slNum = Number(fundedSlInput);
      const tpNum = Number(fundedTpInput);
      const resp = await fetch(`${getApiBaseUrl()}/api/v1/challenges/funded`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          run_id: fundedRun.id,
          action,
          risk_pct: riskPct,
          stop_loss: action === "buy" || action === "sell" ? (Number.isFinite(slNum) && slNum > 0 ? slNum : null) : null,
          take_profit: action === "buy" || action === "sell" ? (Number.isFinite(tpNum) && tpNum > 0 ? tpNum : null) : null,
        }),
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(json.detail || `Error ${resp.status}`);
      if (json.run) {
        const nextRun = json.run as FundedRunState;
        setFundedRun(nextRun);
        if (nextRun.last_event === "stop_loss" || nextRun.last_event === "take_profit") {
          addToast({
            title: nextRun.last_event === "take_profit" ? tx("تحقق الهدف (TP)", "Take Profit Hit") : tx("تفعّل وقف الخسارة (SL)", "Stop Loss Triggered"),
            type: nextRun.last_event === "take_profit" ? "success" : "warning",
          });
        }
        if (nextRun.status === "passed" || nextRun.status === "breached") {
          void loadLeaderboard();
        }
      }
    } catch (err: any) {
      addToast({ title: tx("تعذر تنفيذ الخطوة", "Funded Step Failed"), description: err?.message, type: "error" });
    } finally {
      setFundedActing(false);
    }
  };

  const copyDuelLink = () => {
    if (!puzzleMeta || typeof window === "undefined") return;
    const url = `${window.location.origin}/challenges?duel=${encodeURIComponent(
      `${puzzleMeta.sym}:${puzzleMeta.tf}:${puzzleMeta.start}`
    )}`;
    void navigator.clipboard?.writeText(url);
    addToast({
      title: tx("تم نسخ رابط مبارزة 1v1", "1v1 Duel Link Copied"),
      description: tx("شارك الرابط ليتنافس صديقك على نفس الشموع تماماً.", "Send this URL to challenge a friend on the exact same blind bars."),
      type: "success",
      duration: 3000,
    });
  };

  const fundedVisible = fundedRun?.visible_bars ?? [];
  const fundedCurClose = fundedVisible.length > 0 ? fundedVisible[fundedVisible.length - 1].close : 0;
  const fundedEquity = fundedRun?.equity ?? 100000;
  const fundedReturnPct = ((fundedEquity - 100000) / 100000) * 100;
  const fundedStatus = fundedRun?.status ?? "active";
  const fundedPos = fundedRun?.pos ?? null;
  const fundedUnrealized = fundedPos && fundedCurClose > 0
    ? (fundedPos.side === "long" ? fundedCurClose - fundedPos.entry : fundedPos.entry - fundedCurClose) * fundedPos.qty
    : 0;

  const chartSeries = revealed ? [...puzzleBars, ...puzzleFuture] : puzzleBars;
  const minP = chartSeries.length > 0 ? Math.min(...chartSeries.map((b) => b.low)) : 0;
  const maxP = chartSeries.length > 0 ? Math.max(...chartSeries.map((b) => b.high)) : 1;
  const span = Math.max(0.0001, maxP - minP);

  return (
    <div className="min-h-screen bg-bg text-text flex flex-col">
      <MarketingNav activePath="/challenges" />
      <main className="max-w-6xl mx-auto px-6 py-10 space-y-8 flex-1 w-full">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-6">
          <div>
            <h1 className="text-3xl font-bold tracking-tight flex items-center gap-2">
              <Trophy className="w-7 h-7 text-amber-400" />
              <span>{tx("ساحة التحديات، التمويل والمبارزات", "Challenges, Funded Arena & 1v1 Duels")}</span>
            </h1>
            <p className="text-sm text-muted mt-1">
              {tx(
                "تحديات موثقة من الخادم على شموع حقيقية مع محاكاة حساب $100K بدون استباق.",
                "Server-verified price puzzles, 1v1 duels, and zero-lookahead $100K Funded Prop evaluations."
              )}
            </p>
          </div>
          <div className="flex items-center gap-3 px-4 py-2 rounded-xl border border-border liquid-glass font-mono text-xs shrink-0">
            <div>
              <div className="text-xs text-muted">{tx("تقييمك (ELO)", "Trader Rating")}</div>
              <div dir="ltr" className="text-lg font-bold text-accent">{rating}</div>
            </div>
            <div className="border-s border-border ps-3">
              <div className="text-xs text-muted">{tx("النتيجة", "W / L")}</div>
              <div dir="ltr" className="text-sm font-semibold">
                <span className="text-up">{wins}</span> / <span className="text-down">{losses}</span>
              </div>
            </div>
            <div className="border-s border-border ps-3">
              <div className="text-xs text-muted flex items-center gap-0.5">
                <Flame className="w-3 h-3 text-amber-400" />
                <span>{tx("سلسلة الفوز", "Streak")}</span>
              </div>
              <div dir="ltr" className="text-sm font-bold text-amber-400">{streak}</div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("arena")}
            className={`flex items-center gap-1.5 px-4 py-2 rounded-lg border text-xs font-semibold transition-colors ${
              activeTab === "arena"
                ? "bg-accent text-white border-accent"
                : "border-border bg-surface-2 text-muted hover:text-text"
            }`}
          >
            <Swords className="w-4 h-4" />
            <span>{tx("تحدي الشموع و1v1 وتصويت الجمهور", "Blind Puzzle, 1v1 Duel & Crowd Trade")}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("funded")}
            className={`flex items-center gap-1.5 px-4 py-2 rounded-lg border text-xs font-semibold transition-colors ${
              activeTab === "funded"
                ? "bg-accent text-white border-accent"
                : "border-border bg-surface-2 text-muted hover:text-text"
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
            <span>{tx("محاكاة الحساب الممول ($100K)", "Funded Account Challenge ($100K)")}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab("leaderboard");
              void loadLeaderboard();
            }}
            className={`flex items-center gap-1.5 px-4 py-2 rounded-lg border text-xs font-semibold transition-colors ${
              activeTab === "leaderboard"
                ? "bg-accent text-white border-accent"
                : "border-border bg-surface-2 text-muted hover:text-text"
            }`}
          >
            <Award className="w-4 h-4" />
            <span>{tx("قائمة المتصدرين (ELO)", "Top Traders Leaderboard")}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab("analysts");
              void loadAnalystLeaderboard();
            }}
            className={`flex items-center gap-1.5 px-4 py-2 rounded-lg border text-xs font-semibold transition-colors ${
              activeTab === "analysts"
                ? "bg-accent text-white border-accent"
                : "border-border bg-surface-2 text-muted hover:text-text"
            }`}
          >
            <TrendingUp className="w-4 h-4" />
            <span>{tx("تصنيف المحللين", "Analyst Rankings")}</span>
          </button>
        </div>

        {activeTab === "arena" && (
          <>
            <section className="rounded-2xl liquid-card p-5 space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-bold text-text">{tx("تحدي: ماذا حدث بعد هذه الشمعة؟", "Puzzle: What Happened Next?")}</h2>
                    {isDuelMode && (
                      <span className="px-2 py-0.5 rounded bg-accent/15 border border-accent/40 text-accent text-xs font-bold">
                        {tx("وضع مبارزة 1v1", "1v1 DUEL ACTIVE")}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-muted">
                    {tx(
                      "شموع تاريخية حقيقية مع إخفاء الرمز والتاريخ — توقع حركة الـ 12 شمعة القادمة (نتيجة موثقة من الخادم).",
                      "Real historical candlesticks with symbol & dates hidden — server-verified scoring over next 12 bars."
                    )}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={copyDuelLink}
                    disabled={!puzzleMeta}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-accent/40 bg-accent/10 text-accent hover:bg-accent/20 text-xs font-semibold"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{tx("تحدّ صديقك (1v1)", "1v1 Duel Link")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsDuelMode(false);
                      void loadPuzzleWithSeed();
                    }}
                    disabled={loadingPuzzle}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-surface hover:border-accent text-xs"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingPuzzle ? "animate-spin" : ""}`} />
                    <span>{tx("شارت عشوائي جديد", "New Blind Chart")}</span>
                  </button>
                </div>
              </div>

              <div className="h-56 rounded-xl border border-border bg-surface p-3 flex items-center justify-center relative overflow-hidden">
                {chartSeries.length > 0 ? (
                  <svg viewBox="0 0 600 180" style={{ direction: "ltr" }} className="w-full h-full">
                    {chartSeries.map((b, i) => {
                      const x = (i / Math.max(1, chartSeries.length)) * 545 + 10;
                      const yHigh = 165 - ((b.high - minP) / span) * 150;
                      const yLow = 165 - ((b.low - minP) / span) * 150;
                      const yOpen = 165 - ((b.open - minP) / span) * 150;
                      const yClose = 165 - ((b.close - minP) / span) * 150;
                      const isFuture = i >= puzzleBars.length;
                      const up = b.close >= b.open;
                      const color = isFuture ? (up ? "#38bdf8" : "#f59e0b") : up ? "#22c55e" : "#ef4444";
                      return (
                        <g key={i}>
                          <line x1={x} y1={yHigh} x2={x} y2={yLow} stroke={color} strokeWidth="1.2" />
                          <rect
                            x={x - 3}
                            y={Math.min(yOpen, yClose)}
                            width="6"
                            height={Math.max(2, Math.abs(yClose - yOpen))}
                            fill={color}
                          />
                        </g>
                      );
                    })}
                    {revealed && (
                      <>
                        <line
                          x1={(puzzleBars.length / Math.max(1, chartSeries.length)) * 545 + 10}
                          y1="0"
                          x2={(puzzleBars.length / Math.max(1, chartSeries.length)) * 545 + 10}
                          y2="180"
                          stroke="#7c3aed"
                          strokeDasharray="4 4"
                        />
                        <text x="596" y="16" textAnchor="end" fill="#9ca3af" fontSize="9" fontFamily="monospace">
                          {maxP.toPrecision(5)}
                        </text>
                        <text x="596" y="172" textAnchor="end" fill="#9ca3af" fontSize="9" fontFamily="monospace">
                          {minP.toPrecision(5)}
                        </text>
                      </>
                    )}
                  </svg>
                ) : puzzleError && !loadingPuzzle ? (
                  <div className="text-center space-y-2">
                    <p className="text-xs text-down">{tx("تعذر تحميل شموع اللغز.", "Failed to load challenge bars.")}</p>
                    <button
                      type="button"
                      onClick={() => void loadPuzzleWithSeed()}
                      className="px-3 py-1 rounded bg-accent text-white text-xs hover:bg-accent-hover"
                    >
                      {tx("إعادة المحاولة", "Retry")}
                    </button>
                  </div>
                ) : (
                  <div className="w-full h-full rounded-lg mx-skeleton" />
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    disabled={revealed || puzzleSubmitting}
                    onClick={() => void answerPuzzle("up")}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-lg border border-up/40 bg-up/15 text-up hover:bg-up hover:text-white text-xs font-semibold disabled:opacity-50"
                  >
                    <TrendingUp className="w-4 h-4" />
                    <span>{tx("صعود (+1.2%+)", "Up (+1.2%+)")}</span>
                  </button>
                  <button
                    type="button"
                    disabled={revealed || puzzleSubmitting}
                    onClick={() => void answerPuzzle("flat")}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-lg border border-border bg-surface text-text hover:border-accent text-xs font-semibold disabled:opacity-50"
                  >
                    <Minus className="w-4 h-4" />
                    <span>{tx("عرضي / محايد", "Sideways")}</span>
                  </button>
                  <button
                    type="button"
                    disabled={revealed || puzzleSubmitting}
                    onClick={() => void answerPuzzle("down")}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-lg border border-down/40 bg-down/15 text-down hover:bg-down hover:text-white text-xs font-semibold disabled:opacity-50"
                  >
                    <TrendingDown className="w-4 h-4" />
                    <span>{tx("هبوط (-1.2%-)", "Down (-1.2%-)")}</span>
                  </button>
                </div>
                {lastOutcome && (
                  <div className={`px-3 py-1.5 rounded-lg border text-xs font-mono font-bold ${lastOutcome.delta > 0 ? "border-up/40 bg-up/10 text-up" : "border-down/40 bg-down/10 text-down"}`}>
                    {lastOutcome.delta > 0 ? tx("إجابة صحيحة!", "Correct Read!") : tx("توقع معاكس", "Missed!")}{" "}
                    <span dir="ltr">
                      ({lastOutcome.pct >= 0 ? `+${lastOutcome.pct.toFixed(2)}%` : `${lastOutcome.pct.toFixed(2)}%`} ·{" "}
                      {lastOutcome.delta > 0 ? `+${lastOutcome.delta}` : lastOutcome.delta} ELO)
                    </span>
                  </div>
                )}
              </div>
            </section>

            <section className="space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <h2 className="text-xl font-bold flex items-center gap-2">
                  <Users className="w-5 h-5 text-accent" />
                  <span>{tx("تصويت الجمهور: الاستطلاع اليومي المباشر", "Crowd Trade: Live Daily Poll")}</span>
                </h2>
                <span className="text-xs text-muted font-mono">
                  {tx("إجمالي أصوات اليوم من قاعدة البيانات", "Live Supabase daily tally")}
                </span>
              </div>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {CROWD_ASSETS.map((a) => {
                  const v = votes[a.symbol] ?? { buy: 0, sell: 0 };
                  const tot = v.buy + v.sell;
                  const buyPct = tot > 0 ? (v.buy / tot) * 100 : 50;
                  const sellPct = tot > 0 ? 100 - buyPct : 50;
                  return (
                    <div key={a.symbol} className="p-4 rounded-2xl liquid-card space-y-3">
                      <div className="flex items-center justify-between text-xs font-mono">
                        <span className="font-bold text-text">{tx(a.labelAr, a.labelEn)}</span>
                        <span className="text-muted"><span dir="ltr">{tot}</span> {tx("صوت", "votes")}</span>
                      </div>
                      <div className="h-2 rounded-full bg-down/40 overflow-hidden flex">
                        <div className="h-full bg-up transition-all" style={{ width: `${buyPct}%` }} />
                      </div>
                      <div className="flex items-center justify-between text-xs font-mono">
                        <span className="text-up">{tx("شراء", "Buy")} <span dir="ltr">{tot > 0 ? `${buyPct.toFixed(0)}%` : "—"}</span></span>
                        <span className="text-down">{tx("بيع", "Sell")} <span dir="ltr">{tot > 0 ? `${sellPct.toFixed(0)}%` : "—"}</span></span>
                      </div>
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <button
                          type="button"
                          onClick={() => submitCrowdVote(a.symbol, "buy")}
                          className={`py-1.5 rounded border font-semibold ${
                            v.myVote === "buy" ? "bg-up text-white border-up" : "border-border bg-surface hover:border-up text-up"
                          }`}
                        >
                          {tx("صوّت شراء", "Vote Buy")}
                        </button>
                        <button
                          type="button"
                          onClick={() => submitCrowdVote(a.symbol, "sell")}
                          className={`py-1.5 rounded border font-semibold ${
                            v.myVote === "sell" ? "bg-down text-white border-down" : "border-border bg-surface hover:border-down text-down"
                          }`}
                        >
                          {tx("صوّت بيع", "Vote Sell")}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </>
        )}

        {activeTab === "funded" && (
          <section className="rounded-2xl liquid-card p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-text flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-up" />
                  <span>{tx("اختبار الحساب الممول ($100,000)", "Funded Prop Challenge ($100,000)")}</span>
                </h2>
                <p className="text-xs text-muted">
                  {tx(
                    "حقق +8% هدف ربح ($108,000) دون تجاوز -4% حد خسارة ($96,000) — تفتح كل شمعة جديدة من الخادم دون كشف المستقبل.",
                    "Reach +8% target ($108,000) without breaching -4% drawdown ($96,000) — future bars stay sealed server-side until Next Bar."
                  )}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {FUNDED_ASSETS.map((a) => (
                  <button
                    key={a.symbol}
                    type="button"
                    disabled={fundedLoading}
                    onClick={() => void startFreshFundedChallenge(a.symbol)}
                    className={`px-2.5 py-1 rounded text-xs font-mono border ${
                      fundedSym === a.symbol ? "bg-accent text-white border-accent" : "border-border bg-surface text-muted hover:text-text"
                    }`}
                  >
                    {tx(a.labelAr, a.labelEn)}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => void startFreshFundedChallenge(fundedSym)}
                  disabled={fundedLoading}
                  className="flex items-center gap-1 px-3 py-1 rounded border border-border bg-surface text-xs hover:border-accent"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${fundedLoading ? "animate-spin" : ""}`} />
                  <span>{tx("بدء/إعادة ضبط", "New Run")}</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
              <div className="p-3 rounded-lg border border-border bg-surface">
                <div className="text-xs text-muted">{tx("قيمة الحساب", "Equity")}</div>
                <div dir="ltr" className={`text-base font-bold ${fundedEquity >= 100000 ? "text-up" : "text-down"}`}>
                  ${fundedEquity.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                </div>
              </div>
              <div className="p-3 rounded-lg border border-border bg-surface">
                <div className="text-xs text-muted">{tx("العائد / التراجع الأقصى", "Return % / Max DD")}</div>
                <div className={`text-base font-bold ${fundedReturnPct >= 0 ? "text-up" : "text-down"}`}>
                  <span dir="ltr">{fundedReturnPct >= 0 ? "+" : ""}{fundedReturnPct.toFixed(2)}%</span>{" "}
                  <span className="text-xs text-muted font-normal">
                    ({tx("تراجع", "DD")}{" "}
                    <span dir="ltr">{Number(fundedRun?.max_drawdown_pct ?? 0).toFixed(2)}%</span>)
                  </span>
                </div>
              </div>
              <div className="p-3 rounded-lg border border-border bg-surface">
                <div className="text-xs text-muted">{tx("السعر الحالي", "Current Close")}</div>
                <div dir="ltr" className="text-base font-bold text-text">
                  {fundedSym === "EURUSD=X" ? "" : "$"}{fundedCurClose.toFixed(fundedCurClose < 10 ? 4 : 2)}
                </div>
              </div>
              <div className="p-3 rounded-lg border border-border bg-surface">
                <div className="text-xs text-muted">{tx("حالة الاختبار", "Challenge Status")}</div>
                <div className={`text-base font-bold uppercase ${
                  fundedStatus === "passed" ? "text-up" : fundedStatus === "breached" ? "text-down" : "text-amber-400"
                }`}>
                  {fundedStatus === "passed"
                    ? tx("نجحت! (+35 ELO)", "PASSED (+35 ELO)")
                    : fundedStatus === "breached"
                      ? tx("تجاوزت التراجع", "BREACHED")
                      : tx("نشط", "ACTIVE")}
                </div>
              </div>
            </div>

            <div className="h-60 rounded-xl border border-border bg-surface p-3 flex items-center justify-center">
              {fundedVisible.length > 0 ? (() => {
                const slice = fundedVisible.slice(-60);
                const lows = slice.map((k) => k.low);
                const highs = slice.map((k) => k.high);
                if (fundedPos?.sl) { lows.push(fundedPos.sl); highs.push(fundedPos.sl); }
                if (fundedPos?.tp) { lows.push(fundedPos.tp); highs.push(fundedPos.tp); }
                if (fundedPos?.entry) { lows.push(fundedPos.entry); highs.push(fundedPos.entry); }
                const mn = Math.min(...lows);
                const mx = Math.max(...highs);
                const sp = Math.max(0.0001, mx - mn);
                const toY = (v: number) => 165 - ((v - mn) / sp) * 150;
                return (
                  <svg viewBox="0 0 600 180" style={{ direction: "ltr" }} className="w-full h-full">
                    {fundedPos && (
                      <>
                        <line x1="0" y1={toY(fundedPos.entry)} x2="540" y2={toY(fundedPos.entry)} stroke={fundedPos.side === "long" ? "#22c55e" : "#ef4444"} strokeDasharray="4 4" />
                        {fundedPos.sl && <line x1="0" y1={toY(fundedPos.sl)} x2="540" y2={toY(fundedPos.sl)} stroke="#ef4444" strokeWidth="1" strokeDasharray="2 3" />}
                        {fundedPos.tp && <line x1="0" y1={toY(fundedPos.tp)} x2="540" y2={toY(fundedPos.tp)} stroke="#22c55e" strokeWidth="1" strokeDasharray="2 3" />}
                      </>
                    )}
                    {slice.map((b, i) => {
                      const x = (i / Math.max(1, slice.length)) * 525 + 10;
                      const yH = toY(b.high);
                      const yL = toY(b.low);
                      const yO = toY(b.open);
                      const yC = toY(b.close);
                      const up = b.close >= b.open;
                      const col = up ? "#22c55e" : "#ef4444";
                      return (
                        <g key={b.time}>
                          <line x1={x} y1={yH} x2={x} y2={yL} stroke={col} strokeWidth="1.2" />
                          <rect x={x - 3} y={Math.min(yO, yC)} width="6" height={Math.max(2, Math.abs(yC - yO))} fill={col} />
                        </g>
                      );
                    })}
                    <text x="596" y="18" textAnchor="end" fill="#9ca3af" fontSize="9" fontFamily="monospace">
                      {mx.toPrecision(5)}
                    </text>
                    <text x="596" y="92" textAnchor="end" fill="#9ca3af" fontSize="9" fontFamily="monospace">
                      {((mx + mn) / 2).toPrecision(5)}
                    </text>
                    <text x="596" y="170" textAnchor="end" fill="#9ca3af" fontSize="9" fontFamily="monospace">
                      {mn.toPrecision(5)}
                    </text>
                  </svg>
                );
              })() : !profile ? (
                <div className="text-center space-y-2.5">
                  <p className="text-xs text-muted">
                    {tx(
                      "سجّل دخولك لبدء محاكاة الحساب الممول ($100,000) وحفظ تقدمك على الخادم.",
                      "Sign in to start your $100K Funded Prop evaluation and save your progress."
                    )}
                  </p>
                  <button
                    type="button"
                    onClick={() => setAuthModalOpen(true)}
                    className="px-4 py-1.5 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-semibold transition-colors"
                  >
                    {tx("تسجيل الدخول", "Sign In")}
                  </button>
                </div>
              ) : fundedError && !fundedLoading ? (
                <div className="text-center space-y-2">
                  <p className="text-xs text-down">{fundedError}</p>
                  <button
                    type="button"
                    onClick={() => void loadFundedChallenge()}
                    className="px-3 py-1.5 rounded-lg bg-accent text-white text-xs font-semibold hover:bg-accent-hover"
                  >
                    {tx("إعادة المحاولة", "Retry")}
                  </button>
                </div>
              ) : (
                <div className="w-full h-full rounded-lg mx-skeleton" />
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 p-3 rounded-xl border border-border bg-surface/60 text-xs">
              <div className="space-y-1">
                <span className="text-muted block">{tx(`حجم المخاطرة (${riskPct}%)`, `Allocation Size (${riskPct}%)`)}</span>
                <input
                  type="range"
                  min={10}
                  max={75}
                  step={5}
                  value={riskPct}
                  onChange={(e) => setRiskPct(Number(e.target.value))}
                  className="w-full accent-accent"
                />
              </div>
              <label className="space-y-1">
                <span className="text-muted block">{tx("وقف الخسارة (اختياري)", "Stop Loss (optional)")}</span>
                <input
                  type="number"
                  step="any"
                  value={fundedSlInput}
                  onChange={(e) => setFundedSlInput(e.target.value)}
                  placeholder={fundedCurClose > 0 ? String(Number((fundedCurClose * 0.985).toPrecision(5))) : "SL"}
                  className="w-full rounded border border-border bg-surface px-2.5 py-1.5 font-mono text-text outline-none focus:border-accent"
                />
              </label>
              <label className="space-y-1">
                <span className="text-muted block">{tx("جني الربح (اختياري)", "Take Profit (optional)")}</span>
                <input
                  type="number"
                  step="any"
                  value={fundedTpInput}
                  onChange={(e) => setFundedTpInput(e.target.value)}
                  placeholder={fundedCurClose > 0 ? String(Number((fundedCurClose * 1.03).toPrecision(5))) : "TP"}
                  className="w-full rounded border border-border bg-surface px-2.5 py-1.5 font-mono text-text outline-none focus:border-accent"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  disabled={fundedStatus !== "active" || fundedActing || !fundedRun || fundedRun.idx >= fundedRun.bars_total - 1}
                  onClick={() => void sendFundedAction("next_bar")}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-accent text-white text-xs font-semibold disabled:opacity-50"
                >
                  <StepForward className="w-4 h-4" />
                  <span>{tx("شمعة تالية (+1)", "Next Bar (+1)")}</span>
                </button>
                <button
                  type="button"
                  disabled={fundedStatus !== "active" || fundedActing || !fundedRun}
                  onClick={() => void sendFundedAction("buy")}
                  className="px-4 py-2 rounded-lg bg-up/15 border border-up/40 text-up hover:bg-up hover:text-white text-xs font-semibold disabled:opacity-50"
                >
                  {tx(`شراء (${riskPct}%)`, `Buy (${riskPct}%)`)}
                </button>
                <button
                  type="button"
                  disabled={fundedStatus !== "active" || fundedActing || !fundedRun}
                  onClick={() => void sendFundedAction("sell")}
                  className="px-4 py-2 rounded-lg bg-down/15 border border-down/40 text-down hover:bg-down hover:text-white text-xs font-semibold disabled:opacity-50"
                >
                  {tx(`بيع (${riskPct}%)`, `Sell (${riskPct}%)`)}
                </button>
                {fundedPos && (
                  <button
                    type="button"
                    disabled={fundedActing}
                    onClick={() => void sendFundedAction("close")}
                    className="px-4 py-2 rounded-lg border border-border bg-surface text-xs font-semibold hover:border-accent"
                  >
                    {tx("إغلاق الصفقة", "Close Position")}{" "}
                    <span dir="ltr">({fundedUnrealized >= 0 ? "+" : ""}${fundedUnrealized.toFixed(0)})</span>
                  </button>
                )}
              </div>
              <span className="text-xs font-mono text-muted">
                {tx("الشمعة:", "Bar:")}{" "}
                <span dir="ltr">{fundedRun ? fundedRun.idx + 1 : 0} / {fundedRun?.bars_total ?? 0}</span>
              </span>
            </div>

            <PropChallengeSimulator
              tradeReturnsPct={(fundedRun?.trades ?? []).map((tr) =>
                fundedRun && fundedRun.initial_balance > 0
                  ? (tr.pnl / fundedRun.initial_balance) * 100
                  : 0
              )}
              liveAccount={
                fundedRun
                  ? {
                      equity: fundedRun.equity,
                      balance: fundedRun.cash,
                      peakEquity: fundedRun.peak_equity,
                      initialBalance: fundedRun.initial_balance,
                      currentUtcDay: fundedRun.current_utc_day,
                      dayStartBaseline: fundedRun.day_start_baseline,
                      tradingDaysUtc: fundedRun.trading_days_utc,
                      status: fundedRun.status,
                    }
                  : undefined
              }
              onRulesChange={setSelectedPropRules}
            />

            {((fundedRun?.equity_history && fundedRun.equity_history.length >= 2) ||
              (fundedRun?.trades && fundedRun.trades.length > 0)) && (
              <div className="grid md:grid-cols-2 gap-4 pt-2 border-t border-border/60">
                <div className="rounded-xl border border-border bg-surface p-3 space-y-2">
                  <div className="text-xs font-semibold text-muted">
                    {tx("منحنى رصيد الحساب الممول", "Funded Equity Curve")}
                  </div>
                  {fundedRun?.equity_history && fundedRun.equity_history.length >= 2 ? (() => {
                    const eqs = fundedRun.equity_history;
                    const mn = Math.min(96000, ...eqs);
                    const mx = Math.max(108000, ...eqs);
                    const sp = Math.max(1, mx - mn);
                    const pts = eqs
                      .map((v, i) => `${((i / (eqs.length - 1)) * 380 + 10).toFixed(1)},${(88 - ((v - mn) / sp) * 76).toFixed(1)}`)
                      .join(" ");
                    const baseY = (88 - ((100000 - mn) / sp) * 76).toFixed(1);
                    return (
                      <svg viewBox="0 0 400 96" className="w-full h-24" role="img" aria-label="Funded Equity Curve">
                        <line x1="10" x2="390" y1={baseY} y2={baseY} stroke="currentColor" strokeOpacity="0.2" strokeDasharray="3 3" />
                        <polyline fill="none" stroke={fundedEquity >= 100000 ? "#089981" : "#f23645"} strokeWidth="2" points={pts} />
                      </svg>
                    );
                  })() : (
                    <div className="text-xs text-muted py-6 text-center">{tx("تقدم بالشموع لعرض المنحنى.", "Step bars to plot curve.")}</div>
                  )}
                </div>

                <div className="rounded-xl border border-border bg-surface p-3 space-y-2 max-h-48 overflow-y-auto">
                  <div className="text-xs font-semibold text-muted">
                    {tx("سجل الصفقات المغلقة", "Closed Trades Log")}
                  </div>
                  {fundedRun?.trades && fundedRun.trades.length > 0 ? (
                    <table className="w-full text-xs font-mono">
                      <thead className="text-muted border-b border-border/50">
                        <tr>
                          <th className="py-1 text-start">{tx("الاتجاه", "Side")}</th>
                          <th className="py-1 text-end">{tx("دخول", "Entry")}</th>
                          <th className="py-1 text-end">{tx("خروج", "Exit")}</th>
                          <th className="py-1 text-end">PnL</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[...fundedRun.trades].reverse().map((tr, i) => (
                          <tr key={`${tr.bar_idx}-${i}`} className="border-b border-border/30">
                            <td className={`py-1 font-semibold ${tr.side === "long" ? "text-up" : "text-down"}`}>
                              {tr.side.toUpperCase()}
                            </td>
                            <td dir="ltr" className="py-1 text-end">{tr.entry}</td>
                            <td dir="ltr" className="py-1 text-end">{tr.exit}</td>
                            <td dir="ltr" className={`py-1 text-end font-semibold ${tr.pnl >= 0 ? "text-up" : "text-down"}`}>
                              {tr.pnl >= 0 ? `+$${tr.pnl.toFixed(0)}` : `-$${Math.abs(tr.pnl).toFixed(0)}`}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <div className="text-xs text-muted py-6 text-center">{tx("لا توجد صفقات مغلقة بعد.", "No closed trades yet.")}</div>
                  )}
                </div>
              </div>
            )}
          </section>
        )}

        {activeTab === "leaderboard" && (
          <section className="rounded-2xl liquid-card p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-text flex items-center gap-2">
                  <Award className="w-5 h-5 text-amber-400" />
                  <span>{tx("قائمة المتصدرين (ELO الموثق)", "Official ELO Leaderboard")}</span>
                </h2>
                <p className="text-xs text-muted">
                  {tx("أعلى المتداولين في تحديات الشموع والتمويل.", "Top ranked traders across server-verified puzzles and funded evaluations.")}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadLeaderboard()}
                className="px-3 py-1.5 rounded border border-border bg-surface text-xs text-muted hover:text-text flex items-center gap-1"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{tx("تحديث", "Refresh")}</span>
              </button>
            </div>
            <div className="rounded-xl border border-border bg-surface overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-surface-2 border-b border-border text-muted">
                  <tr>
                    <th className="p-3 text-start">#</th>
                    <th className="p-3 text-start">{tx("المتداول", "Trader")}</th>
                    <th className="p-3 text-end">ELO</th>
                    <th className="p-3 text-end">{tx("فوز / خسارة", "W / L")}</th>
                    <th className="p-3 text-end">{tx("السلسلة", "Streak")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50 font-mono">
                  {leaderboard.map((row, idx) => (
                    <tr key={row.user_id} className="hover:bg-surface-2/40">
                      <td className="p-3 font-bold text-amber-400">#{idx + 1}</td>
                      <td className="p-3 font-sans font-medium text-text">{row.name}</td>
                      <td dir="ltr" className="p-3 text-end font-bold text-accent">{row.rating}</td>
                      <td dir="ltr" className="p-3 text-end">
                        <span className="text-up">{row.wins}</span> / <span className="text-down">{row.losses}</span>
                      </td>
                      <td dir="ltr" className="p-3 text-end text-amber-400">{row.streak}</td>
                    </tr>
                  ))}
                  {leaderboard.length === 0 && (
                    <tr>
                      <td colSpan={5} className="p-6 text-center text-muted font-sans">
                        {tx("لا توجد نتائج مصنفة بعد.", "No ranked leaderboard scores recorded yet.")}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {activeTab === "analysts" && (
          <section className="rounded-2xl liquid-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-text flex items-center gap-2">
                  <TrendingUp className="w-5 h-5 text-up" />
                  <span>{tx("تصنيف المحللين الموثقين", "Verified Analysts Leaderboard")}</span>
                </h2>
                <p className="text-xs text-muted">
                  {tx(
                    "ترتيب المحللين بناءً على التوصيات الموثقة بالخادم ونسبة الفوز ومتوسط العائد R.",
                    "Ranked by server-verified trade calls, win rate, and average R-multiple."
                  )}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Link
                  href="/ideas"
                  className="px-3 py-1.5 rounded bg-accent text-white text-xs font-semibold hover:bg-accent-hover"
                >
                  {tx("أفكار التداول", "Trade Ideas Feed")}
                </Link>
                <button
                  type="button"
                  onClick={() => void loadAnalystLeaderboard()}
                  className="px-3 py-1.5 rounded border border-border bg-surface text-xs text-muted hover:text-text flex items-center gap-1"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{tx("تحديث", "Refresh")}</span>
                </button>
              </div>
            </div>
            <div className="rounded-xl border border-border bg-surface overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-surface-2 border-b border-border text-muted">
                  <tr>
                    <th className="p-3 text-start">#</th>
                    <th className="p-3 text-start">{tx("المحلل", "Analyst")}</th>
                    <th className="p-3 text-end">ELO</th>
                    <th className="p-3 text-end">{tx("نسبة الفوز", "Win Rate")}</th>
                    <th className="p-3 text-end">{tx("متوسط R", "Avg R")}</th>
                    <th className="p-3 text-end">{tx("محقق / الكل", "Resolved / Total")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50 font-mono">
                  {analystsBoard.map((a, idx) => (
                    <tr key={a.key} className="hover:bg-surface-2/40">
                      <td className="p-3 font-bold text-amber-400">#{idx + 1}</td>
                      <td className="p-3 font-sans font-medium text-text">
                        <Link href={`/developers/${encodeURIComponent(a.key)}`} className="hover:text-accent hover:underline">
                          {a.authorName}
                        </Link>
                      </td>
                      <td dir="ltr" className="p-3 text-end font-bold text-accent">{a.eloScore}</td>
                      <td dir="ltr" className="p-3 text-end">{a.winRatePct}%</td>
                      <td dir="ltr" className={`p-3 text-end font-bold ${a.avgR >= 0 ? "text-up" : "text-down"}`}>
                        {a.avgR >= 0 ? `+${a.avgR}R` : `${a.avgR}R`}
                      </td>
                      <td dir="ltr" className="p-3 text-end text-muted">{a.resolvedCalls} / {a.totalCalls}</td>
                    </tr>
                  ))}
                  {analystsBoard.length === 0 && (
                    <tr>
                      <td colSpan={6} className="p-6 text-center text-muted font-sans">
                        {tx("لا توجد توصيات مصنفة بعد — تصفح أفكار التداول.", "No analyst stats recorded yet — publish calls on Trade Ideas.")}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </main>
      <MarketingFooter />
      <MobileNav />
    </div>
  );
}
