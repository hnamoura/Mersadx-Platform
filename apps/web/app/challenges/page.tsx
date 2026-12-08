"use client";

import * as React from "react";
import { MarketingNav } from "@/components/layout/MarketingNav";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { fetchKlines, type Kline } from "@mersadx/shared";
import { getSupabaseClient } from "@/lib/supabase";
import { Trophy, TrendingUp, TrendingDown, Minus, RefreshCw, Users } from "lucide-react";

const CROWD_ASSETS = [
  { symbol: "BTCUSDT", label: "Bitcoin (BTC)" },
  { symbol: "ETHUSDT", label: "Ethereum (ETH)" },
  { symbol: "SOLUSDT", label: "Solana (SOL)" },
  { symbol: "XAUUSD=X", label: "Gold (XAU/USD)" },
  { symbol: "EURUSD=X", label: "EUR/USD" },
  { symbol: "NVDA", label: "NVIDIA (NVDA)" },
];

export default function ChallengesPage() {
  const { tx } = useLocale();
  const { profile } = useChartStore();

  // Crowd Trade Voting State
  const [votes, setVotes] = React.useState<Record<string, { buy: number; sell: number; myVote?: "buy" | "sell" }>>({
    BTCUSDT: { buy: 64, sell: 36 },
    ETHUSDT: { buy: 58, sell: 42 },
    SOLUSDT: { buy: 61, sell: 39 },
    "XAUUSD=X": { buy: 69, sell: 31 },
    "EURUSD=X": { buy: 47, sell: 53 },
    NVDA: { buy: 72, sell: 28 },
  });

  // What Happened Next? Blind Puzzle Game
  const [rating, setRating] = React.useState(1200);
  const [wins, setWins] = React.useState(0);
  const [losses, setLosses] = React.useState(0);
  const [puzzleBars, setPuzzleBars] = React.useState<Kline[]>([]);
  const [puzzleFuture, setPuzzleFuture] = React.useState<Kline[]>([]);
  const [revealed, setRevealed] = React.useState(false);
  const [lastOutcome, setLastOutcome] = React.useState<{ guess: string; actual: string; delta: number } | null>(null);
  const [loadingPuzzle, setLoadingPuzzle] = React.useState(false);

  const loadNewPuzzle = React.useCallback(async () => {
    setLoadingPuzzle(true);
    setRevealed(false);
    setLastOutcome(null);
    try {
      const syms = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "BNBUSDT"];
      const pickSym = syms[Math.floor(Math.random() * syms.length)];
      const klines = await fetchKlines(pickSym, "4h", 300);
      if (klines.length >= 60) {
        const start = Math.floor(Math.random() * (klines.length - 52));
        setPuzzleBars(klines.slice(start, start + 38));
        setPuzzleFuture(klines.slice(start + 38, start + 50));
      }
    } catch {
      // ignore fetch error
    } finally {
      setLoadingPuzzle(false);
    }
  }, []);

  React.useEffect(() => {
    void loadNewPuzzle();
  }, [loadNewPuzzle]);

  React.useEffect(() => {
    const sb = getSupabaseClient();
    if (!sb || !profile) return;
    void sb
      .from("challenge_scores")
      .select("*")
      .eq("user_id", profile.id)
      .maybeSingle()
      .then(({ data }) => {
        if (data) {
          setRating(Number(data.rating ?? 1200));
          setWins(Number(data.wins ?? 0));
          setLosses(Number(data.losses ?? 0));
        }
      });
  }, [profile]);

  const submitCrowdVote = (sym: string, dir: "buy" | "sell") => {
    setVotes((prev) => {
      const cur = prev[sym] ?? { buy: 50, sell: 50 };
      if (cur.myVote === dir) return prev;
      return {
        ...prev,
        [sym]: {
          buy: dir === "buy" ? cur.buy + 1 : cur.myVote === "buy" ? cur.buy - 1 : cur.buy,
          sell: dir === "sell" ? cur.sell + 1 : cur.myVote === "sell" ? cur.sell - 1 : cur.sell,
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
    setRating(nextRating);
    setWins(nextWins);
    setLosses(nextLosses);
    setRevealed(true);
    setLastOutcome({ guess, actual, delta });

    const sb = getSupabaseClient();
    if (sb && profile) {
      void sb.from("challenge_scores").upsert(
        {
          user_id: profile.id,
          rating: nextRating,
          wins: nextWins,
          losses: nextLosses,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" }
      );
    }
  };

  const chartSeries = revealed ? [...puzzleBars, ...puzzleFuture] : puzzleBars;
  const minP = chartSeries.length > 0 ? Math.min(...chartSeries.map((b) => b.low)) : 0;
  const maxP = chartSeries.length > 0 ? Math.max(...chartSeries.map((b) => b.high)) : 1;
  const span = Math.max(0.0001, maxP - minP);

  return (
    <div className="min-h-screen bg-surface text-text">
      <MarketingNav activePath="/challenges" />
      <main className="max-w-6xl mx-auto px-6 py-10 space-y-10">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-6">
          <div>
            <h1 className="text-3xl font-bold tracking-tight flex items-center gap-2">
              <Trophy className="w-7 h-7 text-amber-400" />
              <span>{tx("ساحة التحديات وتصويت الجمهور", "Challenges Arena & Crowd Trade")}</span>
            </h1>
            <p className="text-sm text-muted mt-1">
              {tx(
                "اختبر قراءتك لحركة السعر على شموع حقيقية، واجمع نقاط التصنيف (ELO).",
                "Sharpen price action intuition on blind historical candles and daily Crowd Trade polls."
              )}
            </p>
          </div>
          <div className="flex items-center gap-3 px-4 py-2 rounded-xl border border-border bg-surface-2 font-mono text-xs">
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
          </div>
        </div>

        {/* Section 1: What Happened Next Blind Candle Puzzle */}
        <section className="rounded-xl border border-border bg-surface-2/60 p-5 space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <h2 className="text-lg font-bold text-text">{tx("تحدي: ماذا حدث بعد هذه الشمعة؟", "Puzzle: What Happened Next?")}</h2>
              <p className="text-xs text-muted">
                {tx(
                  "شموع تاريخية حقيقية مع إخفاء الرمز والتاريخ — توقع حركة الـ 12 شمعة القادمة.",
                  "Real historical candlesticks with symbol & dates hidden — predict the next 12 bars."
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadNewPuzzle()}
              disabled={loadingPuzzle}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-surface hover:border-accent text-xs"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingPuzzle ? "animate-spin" : ""}`} />
              <span>{tx("شارت عشوائي جديد", "New Blind Chart")}</span>
            </button>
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
            <div className="flex items-center gap-2">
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
                {lastOutcome.delta > 0 ? tx("إجابة صحيحة!", "Correct Read!") : tx("توقع معاكس", "Missed!")} ({lastOutcome.delta > 0 ? `+${lastOutcome.delta}` : lastOutcome.delta} ELO)
              </div>
            )}
          </div>
        </section>

        {/* Section 2: Crowd Trade Daily Majority Poll */}
        <section className="space-y-4">
          <h2 className="text-xl font-bold flex items-center gap-2">
            <Users className="w-5 h-5 text-accent" />
            <span>{tx("Crowd Trade: التصويت اليومي للجمهور", "Crowd Trade: Daily Majority Vote")}</span>
          </h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {CROWD_ASSETS.map((a) => {
              const v = votes[a.symbol] ?? { buy: 50, sell: 50 };
              const tot = Math.max(1, v.buy + v.sell);
              const buyPct = (v.buy / tot) * 100;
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
                    <span className="text-up">{tx("شراء", "Buy")} {buyPct.toFixed(0)}%</span>
                    <span className="text-down">{tx("بيع", "Sell")} {(100 - buyPct).toFixed(0)}%</span>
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
      </main>
    </div>
  );
}
