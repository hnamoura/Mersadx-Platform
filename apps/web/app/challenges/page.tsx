"use client";

import * as React from "react";
import { MarketingNav } from "@/components/layout/MarketingNav";
import { MobileNav } from "@/components/layout/MobileNav";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { fetchKlines, type Kline } from "@mersadx/shared";
import { getSupabaseClient } from "@/lib/supabase";
import { useToast } from "@/lib/toast";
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
} from "lucide-react";

const CROWD_ASSETS = [
  { symbol: "BTCUSDT", label: "Bitcoin (BTC)" },
  { symbol: "ETHUSDT", label: "Ethereum (ETH)" },
  { symbol: "SOLUSDT", label: "Solana (SOL)" },
  { symbol: "XAUUSD=X", label: "Gold (XAU/USD)" },
  { symbol: "EURUSD=X", label: "EUR/USD" },
  { symbol: "NVDA", label: "NVIDIA (NVDA)" },
];

type ChallengeTab = "arena" | "funded";

export default function ChallengesPage() {
  const { tx } = useLocale();
  const { profile } = useChartStore();
  const { add: addToast } = useToast();

  const [activeTab, setActiveTab] = React.useState<ChallengeTab>("arena");

  // Crowd Trade Voting State (hydrated from Supabase crowd_votes when configured)
  const [votes, setVotes] = React.useState<Record<string, { buy: number; sell: number; myVote?: "buy" | "sell" }>>({
    BTCUSDT: { buy: 0, sell: 0 },
    ETHUSDT: { buy: 0, sell: 0 },
    SOLUSDT: { buy: 0, sell: 0 },
    "XAUUSD=X": { buy: 0, sell: 0 },
    "EURUSD=X": { buy: 0, sell: 0 },
    NVDA: { buy: 0, sell: 0 },
  });

  // What Happened Next? Blind Puzzle & 1v1 Duel
  const [rating, setRating] = React.useState(1200);
  const [wins, setWins] = React.useState(0);
  const [losses, setLosses] = React.useState(0);
  const [streak, setStreak] = React.useState(0);
  const [puzzleBars, setPuzzleBars] = React.useState<Kline[]>([]);
  const [puzzleFuture, setPuzzleFuture] = React.useState<Kline[]>([]);
  const [puzzleMeta, setPuzzleMeta] = React.useState<{ sym: string; tf: string; start: number } | null>(null);
  const [isDuelMode, setIsDuelMode] = React.useState(false);
  const [revealed, setRevealed] = React.useState(false);
  const [lastOutcome, setLastOutcome] = React.useState<{ guess: string; actual: string; delta: number; pct: number } | null>(null);
  const [loadingPuzzle, setLoadingPuzzle] = React.useState(false);

  // Funded Challenge ($100k Prop Simulation: +8% target / -4% max drawdown)
  const [fundedSym, setFundedSym] = React.useState("BTCUSDT");
  const [fundedSeries, setFundedSeries] = React.useState<Kline[]>([]);
  const [fundedIdx, setFundedIdx] = React.useState(40);
  const [fundedCash, setFundedCash] = React.useState(100000);
  const [fundedPos, setFundedPos] = React.useState<{ side: "long" | "short"; qty: number; entry: number } | null>(null);
  const [fundedLoading, setFundedLoading] = React.useState(false);

  const loadPuzzleWithSeed = React.useCallback(async (seedSym?: string, seedTf?: string, seedStart?: number) => {
    setLoadingPuzzle(true);
    setRevealed(false);
    setLastOutcome(null);
    try {
      const syms = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "BNBUSDT"];
      const pickSym = seedSym && syms.includes(seedSym) ? seedSym : syms[Math.floor(Math.random() * syms.length)];
      const pickTf = seedTf || "4h";
      const klines = await fetchKlines(pickSym, pickTf, 300);
      if (klines.length >= 60) {
        const maxStart = Math.max(0, klines.length - 52);
        const start = typeof seedStart === "number" && !Number.isNaN(seedStart)
          ? Math.max(0, Math.min(maxStart, seedStart))
          : Math.floor(Math.random() * (maxStart + 1));
        setPuzzleBars(klines.slice(start, start + 38));
        setPuzzleFuture(klines.slice(start + 38, start + 50));
        setPuzzleMeta({ sym: pickSym, tf: pickTf, start });
      }
    } catch {
      // ignore fetch error
    } finally {
      setLoadingPuzzle(false);
    }
  }, []);

  const loadFundedChallenge = React.useCallback(async (sym = fundedSym) => {
    setFundedLoading(true);
    setFundedPos(null);
    setFundedCash(100000);
    try {
      const klines = await fetchKlines(sym, "1h", 200);
      if (klines.length >= 60) {
        setFundedSeries(klines);
        setFundedIdx(40);
      }
    } catch {
      // ignore fetch failure
    } finally {
      setFundedLoading(false);
    }
  }, [fundedSym]);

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
    void loadFundedChallenge(fundedSym);
  }, [fundedSym, loadFundedChallenge]);

  // Hydrate challenge_scores & live daily crowd_votes from Supabase
  React.useEffect(() => {
    const sb = getSupabaseClient();
    if (!sb) return;
    let active = true;
    const today = new Date().toISOString().slice(0, 10);

    void sb
      .from("crowd_votes")
      .select("user_id,symbol,direction")
      .eq("vote_date", today)
      .then(({ data }) => {
        if (!active || !Array.isArray(data)) return;
        setVotes(() => {
          const next: Record<string, { buy: number; sell: number; myVote?: "buy" | "sell" }> = {};
          for (const a of CROWD_ASSETS) next[a.symbol] = { buy: 0, sell: 0 };
          for (const r of data as any[]) {
            const sym = String(r.symbol);
            if (!next[sym]) next[sym] = { buy: 0, sell: 0 };
            if (r.direction === "buy") next[sym].buy += 1;
            else if (r.direction === "sell") next[sym].sell += 1;
            if (profile && r.user_id === profile.id) {
              next[sym].myVote = r.direction === "buy" ? "buy" : "sell";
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

    return () => {
      active = false;
    };
  }, [profile]);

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

  const answerPuzzle = (guess: "up" | "down" | "flat") => {
    if (revealed || puzzleBars.length === 0 || puzzleFuture.length === 0) return;
    const cutPrice = puzzleBars[puzzleBars.length - 1].close;
    const endPrice = puzzleFuture[puzzleFuture.length - 1].close;
    const pct = ((endPrice - cutPrice) / cutPrice) * 100;
    const actual: "up" | "down" | "flat" = pct > 1.2 ? "up" : pct < -1.2 ? "down" : "flat";
    const won = guess === actual;
    const delta = won ? 18 : -14;
    const nextRating = Math.max(800, rating + delta);
    const nextWins = wins + (won ? 1 : 0);
    const nextLosses = losses + (won ? 0 : 1);
    const nextStreak = won ? streak + 1 : 0;
    setRating(nextRating);
    setWins(nextWins);
    setLosses(nextLosses);
    setStreak(nextStreak);
    setRevealed(true);
    setLastOutcome({ guess, actual, delta, pct });

    const sb = getSupabaseClient();
    if (sb && profile) {
      void sb.from("challenge_scores").upsert(
        {
          user_id: profile.id,
          rating: nextRating,
          wins: nextWins,
          losses: nextLosses,
          streak: nextStreak,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" }
      );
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

  // Funded Challenge computed telemetry
  const fundedVisible = fundedSeries.slice(0, fundedIdx);
  const fundedCurClose = fundedVisible.length > 0 ? fundedVisible[fundedVisible.length - 1].close : 0;
  const fundedUnrealized = fundedPos && fundedCurClose > 0
    ? (fundedPos.side === "long" ? fundedCurClose - fundedPos.entry : fundedPos.entry - fundedCurClose) * fundedPos.qty
    : 0;
  const fundedEquity = fundedCash + fundedUnrealized;
  const fundedReturnPct = ((fundedEquity - 100000) / 100000) * 100;
  const fundedStatus: "active" | "passed" | "failed" =
    fundedReturnPct >= 8 ? "passed" : fundedReturnPct <= -4 ? "failed" : "active";

  const openFundedTrade = (side: "long" | "short") => {
    if (fundedStatus !== "active" || fundedCurClose <= 0) return;
    let cashNow = fundedCash;
    if (fundedPos) {
      cashNow += fundedUnrealized;
    }
    setFundedCash(cashNow);
    const notional = 50000;
    setFundedPos({ side, qty: notional / fundedCurClose, entry: fundedCurClose });
  };

  const closeFundedTrade = () => {
    if (!fundedPos) return;
    setFundedCash((c) => c + fundedUnrealized);
    setFundedPos(null);
  };

  const chartSeries = revealed ? [...puzzleBars, ...puzzleFuture] : puzzleBars;
  const minP = chartSeries.length > 0 ? Math.min(...chartSeries.map((b) => b.low)) : 0;
  const maxP = chartSeries.length > 0 ? Math.max(...chartSeries.map((b) => b.high)) : 1;
  const span = Math.max(0.0001, maxP - minP);

  return (
    <div className="min-h-screen bg-surface text-text flex flex-col">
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
                "اختبر قراءتك لحركة السعر على شموع حقيقية، نافس في مبارزات 1v1، وخُض محاكاة تحدي الحساب الممول.",
                "Sharpen price intuition on blind historical candles, duel friends 1v1, or pass the $100K Funded Challenge."
              )}
            </p>
          </div>
          <div className="flex items-center gap-3 px-4 py-2 rounded-xl border border-border bg-surface-2 font-mono text-xs shrink-0">
            <div>
              <div className="text-[10px] text-muted">{tx("تقييمك (ELO)", "Trader Rating")}</div>
              <div className="text-lg font-bold text-accent">{rating}</div>
            </div>
            <div className="border-s border-border ps-3">
              <div className="text-[10px] text-muted">{tx("النتيجة", "W / L")}</div>
              <div className="text-sm font-semibold">
                <span className="text-up">{wins}</span> / <span className="text-down">{losses}</span>
              </div>
            </div>
            <div className="border-s border-border ps-3">
              <div className="text-[10px] text-muted flex items-center gap-0.5">
                <Flame className="w-3 h-3 text-amber-400" />
                <span>{tx("سلسلة الفوز", "Streak")}</span>
              </div>
              <div className="text-sm font-bold text-amber-400">{streak}</div>
            </div>
          </div>
        </div>

        {/* Mode Switcher */}
        <div className="flex items-center gap-2">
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
        </div>

        {activeTab === "arena" ? (
          <>
            {/* Section 1: What Happened Next Blind Candle Puzzle & 1v1 Duel */}
            <section className="rounded-xl border border-border bg-surface-2/60 p-5 space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-bold text-text">{tx("تحدي: ماذا حدث بعد هذه الشمعة؟", "Puzzle: What Happened Next?")}</h2>
                    {isDuelMode && (
                      <span className="px-2 py-0.5 rounded bg-accent/15 border border-accent/40 text-accent text-[10px] font-bold">
                        {tx("وضع مبارزة 1v1", "1v1 DUEL ACTIVE")}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-muted">
                    {tx(
                      "شموع تاريخية حقيقية مع إخفاء الرمز والتاريخ — توقع حركة الـ 12 شمعة القادمة.",
                      "Real historical candlesticks with symbol & dates hidden — predict the next 12 bars."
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
                      const x = (i / Math.max(1, chartSeries.length)) * 580 + 10;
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
                    {revealed && puzzleBars.length > 0 && (
                      <line
                        x1={(puzzleBars.length / Math.max(1, chartSeries.length)) * 580 + 10}
                        y1="0"
                        x2={(puzzleBars.length / Math.max(1, chartSeries.length)) * 580 + 10}
                        y2="180"
                        stroke="#7c3aed"
                        strokeDasharray="4 4"
                      />
                    )}
                  </svg>
                ) : (
                  <span className="text-xs text-muted">{tx("جاري تحميل الشموع…", "Loading historical bars…")}</span>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    disabled={revealed}
                    onClick={() => answerPuzzle("up")}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-lg border border-up/40 bg-up/15 text-up hover:bg-up hover:text-white text-xs font-semibold disabled:opacity-50"
                  >
                    <TrendingUp className="w-4 h-4" />
                    <span>{tx("صعود (+1.2%+)", "Up (+1.2%+)")}</span>
                  </button>
                  <button
                    type="button"
                    disabled={revealed}
                    onClick={() => answerPuzzle("flat")}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-lg border border-border bg-surface text-text hover:border-accent text-xs font-semibold disabled:opacity-50"
                  >
                    <Minus className="w-4 h-4" />
                    <span>{tx("عرضي / محايد", "Sideways")}</span>
                  </button>
                  <button
                    type="button"
                    disabled={revealed}
                    onClick={() => answerPuzzle("down")}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-lg border border-down/40 bg-down/15 text-down hover:bg-down hover:text-white text-xs font-semibold disabled:opacity-50"
                  >
                    <TrendingDown className="w-4 h-4" />
                    <span>{tx("هبوط (-1.2%-)", "Down (-1.2%-)")}</span>
                  </button>
                </div>
                {lastOutcome && (
                  <div className={`px-3 py-1.5 rounded-lg border text-xs font-mono font-bold ${lastOutcome.delta > 0 ? "border-up/40 bg-up/10 text-up" : "border-down/40 bg-down/10 text-down"}`}>
                    {lastOutcome.delta > 0 ? tx("إجابة صحيحة!", "Correct Read!") : tx("توقع معاكس", "Missed!")}{" "}
                    ({lastOutcome.pct >= 0 ? `+${lastOutcome.pct.toFixed(2)}%` : `${lastOutcome.pct.toFixed(2)}%`} ·{" "}
                    {lastOutcome.delta > 0 ? `+${lastOutcome.delta}` : lastOutcome.delta} ELO)
                  </div>
                )}
              </div>
            </section>

            {/* Section 2: Crowd Trade Daily Majority Poll */}
            <section className="space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <h2 className="text-xl font-bold flex items-center gap-2">
                  <Users className="w-5 h-5 text-accent" />
                  <span>{tx("Crowd Trade: التصويت اليومي المباشر", "Crowd Trade: Live Daily Poll")}</span>
                </h2>
                <span className="text-[11px] text-muted font-mono">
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
                    <div key={a.symbol} className="p-4 rounded-xl border border-border bg-surface-2/60 space-y-3">
                      <div className="flex items-center justify-between text-xs font-mono">
                        <span className="font-bold text-text">{a.label}</span>
                        <span className="text-muted">{tot} {tx("صوت", "votes")}</span>
                      </div>
                      <div className="h-2 rounded-full bg-down/40 overflow-hidden flex">
                        <div className="h-full bg-up transition-all" style={{ width: `${buyPct}%` }} />
                      </div>
                      <div className="flex items-center justify-between text-[11px] font-mono">
                        <span className="text-up">{tx("شراء", "Buy")} {tot > 0 ? `${buyPct.toFixed(0)}%` : "—"}</span>
                        <span className="text-down">{tx("بيع", "Sell")} {tot > 0 ? `${sellPct.toFixed(0)}%` : "—"}</span>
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
        ) : (
          /* Section 3: Funded Account Challenge ($100K Prop Evaluation) */
          <section className="rounded-xl border border-border bg-surface-2/60 p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-text flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-up" />
                  <span>{tx("اختبار الحساب الممول ($100,000)", "Funded Prop Challenge ($100,000)")}</span>
                </h2>
                <p className="text-xs text-muted">
                  {tx(
                    "حقق +8% هدف ربح ($108,000) دون تجاوز -4% حد خسارة ($96,000) على شموع تاريخية متتابعة.",
                    "Reach +8% target ($108,000) without breaching -4% max drawdown ($96,000) stepping bar-by-bar."
                  )}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {(["BTCUSDT", "ETHUSDT", "SOLUSDT"] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setFundedSym(s)}
                    className={`px-3 py-1 rounded text-xs font-mono border ${
                      fundedSym === s ? "bg-accent text-white border-accent" : "border-border bg-surface text-muted"
                    }`}
                  >
                    {s.replace("USDT", "")}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => void loadFundedChallenge(fundedSym)}
                  disabled={fundedLoading}
                  className="flex items-center gap-1 px-3 py-1 rounded border border-border bg-surface text-xs hover:border-accent"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${fundedLoading ? "animate-spin" : ""}`} />
                  <span>{tx("إعادة ضبط", "Reset")}</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
              <div className="p-3 rounded-lg border border-border bg-surface">
                <div className="text-[10px] text-muted">{tx("قيمة الحساب", "Equity")}</div>
                <div className={`text-base font-bold ${fundedEquity >= 100000 ? "text-up" : "text-down"}`}>
                  ${fundedEquity.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                </div>
              </div>
              <div className="p-3 rounded-lg border border-border bg-surface">
                <div className="text-[10px] text-muted">{tx("العائد / التراجع", "Return %")}</div>
                <div className={`text-base font-bold ${fundedReturnPct >= 0 ? "text-up" : "text-down"}`}>
                  {fundedReturnPct >= 0 ? "+" : ""}{fundedReturnPct.toFixed(2)}%
                </div>
              </div>
              <div className="p-3 rounded-lg border border-border bg-surface">
                <div className="text-[10px] text-muted">{tx("السعر الحالي", "Current Close")}</div>
                <div className="text-base font-bold text-text">${fundedCurClose.toFixed(2)}</div>
              </div>
              <div className="p-3 rounded-lg border border-border bg-surface">
                <div className="text-[10px] text-muted">{tx("حالة الاختبار", "Challenge Status")}</div>
                <div className={`text-base font-bold uppercase ${
                  fundedStatus === "passed" ? "text-up" : fundedStatus === "failed" ? "text-down" : "text-amber-400"
                }`}>
                  {fundedStatus === "passed"
                    ? tx("نجحت!", "PASSED")
                    : fundedStatus === "failed"
                      ? tx("تجاوزت التراجع", "BREACHED")
                      : tx("نشط", "ACTIVE")}
                </div>
              </div>
            </div>

            {/* Funded Chart SVG */}
            <div className="h-56 rounded-xl border border-border bg-surface p-3 flex items-center justify-center">
              {fundedVisible.length > 0 ? (() => {
                const slice = fundedVisible.slice(-60);
                const mn = Math.min(...slice.map((k) => k.low));
                const mx = Math.max(...slice.map((k) => k.high));
                const sp = Math.max(0.0001, mx - mn);
                return (
                  <svg viewBox="0 0 600 180" style={{ direction: "ltr" }} className="w-full h-full">
                    {fundedPos && (
                      <line
                        x1="0"
                        y1={165 - ((fundedPos.entry - mn) / sp) * 150}
                        x2="600"
                        y2={165 - ((fundedPos.entry - mn) / sp) * 150}
                        stroke={fundedPos.side === "long" ? "#22c55e" : "#ef4444"}
                        strokeDasharray="4 4"
                      />
                    )}
                    {slice.map((b, i) => {
                      const x = (i / Math.max(1, slice.length)) * 580 + 10;
                      const yH = 165 - ((b.high - mn) / sp) * 150;
                      const yL = 165 - ((b.low - mn) / sp) * 150;
                      const yO = 165 - ((b.open - mn) / sp) * 150;
                      const yC = 165 - ((b.close - mn) / sp) * 150;
                      const up = b.close >= b.open;
                      const col = up ? "#22c55e" : "#ef4444";
                      return (
                        <g key={b.openTime}>
                          <line x1={x} y1={yH} x2={x} y2={yL} stroke={col} strokeWidth="1.2" />
                          <rect x={x - 3} y={Math.min(yO, yC)} width="6" height={Math.max(2, Math.abs(yC - yO))} fill={col} />
                        </g>
                      );
                    })}
                  </svg>
                );
              })() : (
                <span className="text-xs text-muted">{tx("جاري التحميل…", "Loading bars…")}</span>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  disabled={fundedStatus !== "active" || fundedIdx >= fundedSeries.length}
                  onClick={() => setFundedIdx((i) => Math.min(fundedSeries.length, i + 1))}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-accent text-white text-xs font-semibold disabled:opacity-50"
                >
                  <StepForward className="w-4 h-4" />
                  <span>{tx("شمعة تالية (+1)", "Next Bar (+1)")}</span>
                </button>
                <button
                  type="button"
                  disabled={fundedStatus !== "active"}
                  onClick={() => openFundedTrade("long")}
                  className="px-4 py-2 rounded-lg bg-up/15 border border-up/40 text-up hover:bg-up hover:text-white text-xs font-semibold disabled:opacity-50"
                >
                  {tx("شراء ($50K)", "Buy ($50K)")}
                </button>
                <button
                  type="button"
                  disabled={fundedStatus !== "active"}
                  onClick={() => openFundedTrade("short")}
                  className="px-4 py-2 rounded-lg bg-down/15 border border-down/40 text-down hover:bg-down hover:text-white text-xs font-semibold disabled:opacity-50"
                >
                  {tx("بيع ($50K)", "Sell ($50K)")}
                </button>
                {fundedPos && (
                  <button
                    type="button"
                    onClick={closeFundedTrade}
                    className="px-4 py-2 rounded-lg border border-border bg-surface text-xs font-semibold hover:border-accent"
                  >
                    {tx("إغلاق الصفقة", "Close Position")} ({fundedUnrealized >= 0 ? "+" : ""}${fundedUnrealized.toFixed(0)})
                  </button>
                )}
              </div>
              <span className="text-[11px] font-mono text-muted">
                {tx("الشمعة:", "Bar:")} {fundedIdx} / {fundedSeries.length}
              </span>
            </div>
          </section>
        )}
      </main>
      <MobileNav />
    </div>
  );
}
