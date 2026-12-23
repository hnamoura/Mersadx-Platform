import type { PaperOrder } from "@/lib/paper-trading";

export type JournalTradeSource = "paper" | "manual";

export interface JournalTagOption {
  value: string;
  labelAr: string;
  labelEn: string;
}

export interface JournalMetadata {
  setupTags: string[];
  emotionTags: string[];
  mistakeTags: string[];
  notes: string;
  rating?: 1 | 2 | 3 | 4 | 5;
}

export interface JournalTradeEntry extends JournalMetadata {
  id: string;
  source: JournalTradeSource;
  paperOrderId?: string;
  symbol: string;
  side: "buy" | "sell";
  qty: number;
  entryPrice: number;
  exitPrice: number;
  sl?: number;
  tp?: number;
  realizedPnl: number;
  rMultiple?: number;
  openedAt: number;
  closedAt: number;
  closeReason?: string;
  updatedAt?: number;
}

export interface JournalPersistenceEnvelopeV1 {
  version: 1;
  updatedAt: number;
  manualEntries: JournalTradeEntry[];
  overridesByOrderId: Record<string, Partial<JournalMetadata> & { updatedAt: number }>;
  deletedManualIds?: Record<string, number>;
}

export const SETUP_TAG_OPTIONS: readonly JournalTagOption[] = [
  { value: "Breakout", labelAr: "اختراق", labelEn: "Breakout" },
  { value: "Pullback", labelAr: "تصحيح", labelEn: "Pullback" },
  { value: "Reversal", labelAr: "انعكاس", labelEn: "Reversal" },
  { value: "SMC", labelAr: "SMC", labelEn: "SMC" },
  { value: "Elliott", labelAr: "إليوت", labelEn: "Elliott" },
  { value: "Scalp", labelAr: "سكالبينج", labelEn: "Scalp" },
  { value: "Range", labelAr: "نطاق", labelEn: "Range" },
  { value: "Trend", labelAr: "اتجاه", labelEn: "Trend" },
];

export const EMOTION_TAG_OPTIONS: readonly JournalTagOption[] = [
  { value: "Calm", labelAr: "هادئ", labelEn: "Calm" },
  { value: "Disciplined", labelAr: "منضبط", labelEn: "Disciplined" },
  { value: "FOMO", labelAr: "خوف فوات الفرصة", labelEn: "FOMO" },
  { value: "Anxious", labelAr: "قلق", labelEn: "Anxious" },
  { value: "Greedy", labelAr: "طمع", labelEn: "Greedy" },
  { value: "Revenge", labelAr: "انتقام", labelEn: "Revenge" },
  { value: "Hesitant", labelAr: "متردد", labelEn: "Hesitant" },
  { value: "Overconfident", labelAr: "ثقة مفرطة", labelEn: "Overconfident" },
];

export const MISTAKE_TAG_OPTIONS: readonly JournalTagOption[] = [
  { value: "FOMO", labelAr: "تسرع FOMO", labelEn: "FOMO" },
  { value: "Early Exit", labelAr: "خروج مبكر", labelEn: "Early Exit" },
  { value: "Moved SL", labelAr: "تحريك الوقف", labelEn: "Moved SL" },
  { value: "Over-sized", labelAr: "حجم زائد", labelEn: "Over-sized" },
  { value: "Revenge", labelAr: "تداول انتقامي", labelEn: "Revenge" },
  { value: "No SL", labelAr: "بدون وقف", labelEn: "No SL" },
  { value: "Chased Entry", labelAr: "مطاردة السعر", labelEn: "Chased Entry" },
  { value: "Ignored Plan", labelAr: "تجاهل الخطة", labelEn: "Ignored Plan" },
];

const POSITIVE_EMOTIONS = new Set(["Calm", "Disciplined"]);
const NEGATIVE_EMOTIONS = new Set(["FOMO", "Revenge", "Anxious", "Greedy"]);

function uniqTags(list: readonly (string | undefined)[] | undefined): string[] {
  if (!list) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of list) {
    const t = typeof raw === "string" ? raw.trim() : "";
    if (t && !seen.has(t)) {
      seen.add(t);
      out.push(t);
    }
  }
  return out;
}

export function getTagLabel(
  value: string,
  options: readonly JournalTagOption[],
  locale: "ar" | "en"
): string {
  const found = options.find((o) => o.value === value);
  if (!found) return value;
  return locale === "ar" ? found.labelAr : found.labelEn;
}

export function projectJournalEntries(
  paperOrders: readonly PaperOrder[],
  manualEntries: readonly JournalTradeEntry[],
  overridesByOrderId: Record<string, Partial<JournalMetadata> & { updatedAt: number }>
): JournalTradeEntry[] {
  const fromPaper: JournalTradeEntry[] = [];
  for (const o of paperOrders) {
    if (o.status !== "closed") continue;
    if (typeof o.realizedPnl !== "number" || !Number.isFinite(o.realizedPnl)) continue;
    const ov = overridesByOrderId[o.id];
    const setupTags = ov?.setupTags !== undefined ? uniqTags(ov.setupTags) : uniqTags([o.setupTag]);
    const emotionTags = ov?.emotionTags !== undefined ? uniqTags(ov.emotionTags) : [];
    const mistakeTags = ov?.mistakeTags !== undefined ? uniqTags(ov.mistakeTags) : uniqTags([o.mistakeTag]);
    const notes = ov?.notes !== undefined ? ov.notes : o.note ?? "";
    const closedAt = typeof o.closedAt === "number" && Number.isFinite(o.closedAt) ? o.closedAt : o.createdAt;
    fromPaper.push({
      id: `paper:${o.id}`,
      source: "paper",
      paperOrderId: o.id,
      symbol: o.symbol,
      side: o.side,
      qty: o.qty,
      entryPrice: o.entryPrice,
      exitPrice: typeof o.exitPrice === "number" && Number.isFinite(o.exitPrice) ? o.exitPrice : o.entryPrice,
      sl: o.initialSl ?? o.sl,
      tp: o.tp,
      realizedPnl: o.realizedPnl,
      rMultiple: typeof o.rMultiple === "number" && Number.isFinite(o.rMultiple) ? o.rMultiple : undefined,
      openedAt: o.createdAt,
      closedAt,
      closeReason: o.closeReason,
      setupTags,
      emotionTags,
      mistakeTags,
      notes,
      rating: ov?.rating,
    });
  }

  const sanitizedManual: JournalTradeEntry[] = manualEntries.map((m) => ({
    ...m,
    source: "manual",
    setupTags: uniqTags(m.setupTags),
    emotionTags: uniqTags(m.emotionTags),
    mistakeTags: uniqTags(m.mistakeTags),
    notes: m.notes ?? "",
  }));

  return [...fromPaper, ...sanitizedManual].sort((a, b) => b.closedAt - a.closedAt);
}

export interface TagPerformanceRow {
  tag: string;
  trades: number;
  wins: number;
  losses: number;
  winRate: number;
  netPnl: number;
  avgR: number | null;
}

export interface JournalAnalytics {
  totalTrades: number;
  wins: number;
  losses: number;
  breakevens: number;
  winRate: number;
  netPnl: number;
  grossProfit: number;
  grossLoss: number;
  profitFactor: number | null;
  avgWin: number;
  avgLoss: number;
  expectancyDollars: number;
  expectancyR: number | null;
  maxWinStreak: number;
  maxLossStreak: number;
  avgRating: number | null;
  bySetup: TagPerformanceRow[];
  byEmotion: TagPerformanceRow[];
  byMistake: TagPerformanceRow[];
}

function buildTagRows(
  entries: readonly JournalTradeEntry[],
  getter: (e: JournalTradeEntry) => readonly string[]
): TagPerformanceRow[] {
  const buckets = new Map<
    string,
    { trades: number; wins: number; losses: number; netPnl: number; rSum: number; rCount: number }
  >();
  for (const e of entries) {
    const tags = getter(e);
    if (tags.length === 0) continue;
    const seen = new Set<string>();
    for (const raw of tags) {
      const tag = raw.trim();
      if (!tag || seen.has(tag)) continue;
      seen.add(tag);
      const cur = buckets.get(tag) ?? {
        trades: 0,
        wins: 0,
        losses: 0,
        netPnl: 0,
        rSum: 0,
        rCount: 0,
      };
      cur.trades += 1;
      if (e.realizedPnl > 0) cur.wins += 1;
      else if (e.realizedPnl < 0) cur.losses += 1;
      cur.netPnl += e.realizedPnl;
      if (typeof e.rMultiple === "number" && Number.isFinite(e.rMultiple)) {
        cur.rSum += e.rMultiple;
        cur.rCount += 1;
      }
      buckets.set(tag, cur);
    }
  }

  return Array.from(buckets.entries())
    .map(([tag, b]) => ({
      tag,
      trades: b.trades,
      wins: b.wins,
      losses: b.losses,
      winRate: b.trades > 0 ? (b.wins / b.trades) * 100 : 0,
      netPnl: b.netPnl,
      avgR: b.rCount > 0 ? b.rSum / b.rCount : null,
    }))
    .sort((a, b) => Math.abs(b.netPnl) - Math.abs(a.netPnl));
}

export function computeJournalAnalytics(entries: readonly JournalTradeEntry[]): JournalAnalytics {
  if (entries.length === 0) {
    return {
      totalTrades: 0,
      wins: 0,
      losses: 0,
      breakevens: 0,
      winRate: 0,
      netPnl: 0,
      grossProfit: 0,
      grossLoss: 0,
      profitFactor: null,
      avgWin: 0,
      avgLoss: 0,
      expectancyDollars: 0,
      expectancyR: null,
      maxWinStreak: 0,
      maxLossStreak: 0,
      avgRating: null,
      bySetup: [],
      byEmotion: [],
      byMistake: [],
    };
  }

  const chronological = [...entries].sort((a, b) => a.closedAt - b.closedAt);

  let wins = 0;
  let losses = 0;
  let breakevens = 0;
  let grossProfit = 0;
  let grossLoss = 0;
  let rSum = 0;
  let rCount = 0;
  let ratingSum = 0;
  let ratingCount = 0;
  let curWinStreak = 0;
  let curLossStreak = 0;
  let maxWinStreak = 0;
  let maxLossStreak = 0;

  for (const e of chronological) {
    const pnl = e.realizedPnl;
    if (pnl > 0) {
      wins += 1;
      grossProfit += pnl;
      curWinStreak += 1;
      curLossStreak = 0;
      if (curWinStreak > maxWinStreak) maxWinStreak = curWinStreak;
    } else if (pnl < 0) {
      losses += 1;
      grossLoss += Math.abs(pnl);
      curLossStreak += 1;
      curWinStreak = 0;
      if (curLossStreak > maxLossStreak) maxLossStreak = curLossStreak;
    } else {
      breakevens += 1;
      curWinStreak = 0;
      curLossStreak = 0;
    }

    if (typeof e.rMultiple === "number" && Number.isFinite(e.rMultiple)) {
      rSum += e.rMultiple;
      rCount += 1;
    }

    if (typeof e.rating === "number" && Number.isFinite(e.rating) && e.rating >= 1 && e.rating <= 5) {
      ratingSum += e.rating;
      ratingCount += 1;
    }
  }

  const totalTrades = chronological.length;
  const winRate = (wins / totalTrades) * 100;
  const winFrac = wins / totalTrades;
  const lossFrac = losses / totalTrades;
  const avgWin = wins > 0 ? grossProfit / wins : 0;
  const avgLoss = losses > 0 ? grossLoss / losses : 0;
  const netPnl = grossProfit - grossLoss;
  const profitFactor =
    grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : 0;
  const expectancyDollars = winFrac * avgWin - lossFrac * avgLoss;
  const expectancyR = rCount > 0 ? rSum / rCount : null;
  const avgRating = ratingCount > 0 ? ratingSum / ratingCount : null;

  return {
    totalTrades,
    wins,
    losses,
    breakevens,
    winRate,
    netPnl,
    grossProfit,
    grossLoss,
    profitFactor,
    avgWin,
    avgLoss,
    expectancyDollars,
    expectancyR,
    maxWinStreak,
    maxLossStreak,
    avgRating,
    bySetup: buildTagRows(chronological, (e) => e.setupTags),
    byEmotion: buildTagRows(chronological, (e) => e.emotionTags),
    byMistake: buildTagRows(chronological, (e) => e.mistakeTags),
  };
}

export type HeatmapIntensity = -3 | -2 | -1 | 0 | 1 | 2 | 3;

export interface CalendarDayCell {
  dateKey: string;
  dayOfMonth: number;
  inMonth: boolean;
  netPnl: number;
  tradeCount: number;
  wins: number;
  losses: number;
  intensity: HeatmapIntensity;
}

export interface MonthlyHeatmapData {
  year: number;
  month: number;
  cells: CalendarDayCell[];
  monthNetPnl: number;
  monthTradeCount: number;
  tradingDays: number;
  greenDays: number;
  redDays: number;
  maxAbsDayPnl: number;
}

export function toLocalDateKey(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function buildMonthlyCalendarHeatmap(
  entries: readonly JournalTradeEntry[],
  year: number,
  month: number
): MonthlyHeatmapData {
  const daily = new Map<
    string,
    { netPnl: number; tradeCount: number; wins: number; losses: number }
  >();

  for (const e of entries) {
    if (!Number.isFinite(e.closedAt)) continue;
    const key = toLocalDateKey(e.closedAt);
    const cur = daily.get(key) ?? { netPnl: 0, tradeCount: 0, wins: 0, losses: 0 };
    cur.netPnl += e.realizedPnl;
    cur.tradeCount += 1;
    if (e.realizedPnl > 0) cur.wins += 1;
    else if (e.realizedPnl < 0) cur.losses += 1;
    daily.set(key, cur);
  }

  const firstOfMonth = new Date(year, month, 1);
  const startDow = firstOfMonth.getDay(); // 0=Sun..6=Sat
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const totalSlots = startDow + daysInMonth;
  const cellCount = totalSlots <= 35 ? 35 : 42;

  let monthNetPnl = 0;
  let monthTradeCount = 0;
  let tradingDays = 0;
  let greenDays = 0;
  let redDays = 0;
  let maxAbsDayPnl = 0;

  for (let day = 1; day <= daysInMonth; day++) {
    const key = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const agg = daily.get(key);
    if (agg && agg.tradeCount > 0) {
      monthNetPnl += agg.netPnl;
      monthTradeCount += agg.tradeCount;
      tradingDays += 1;
      if (agg.netPnl > 0) greenDays += 1;
      else if (agg.netPnl < 0) redDays += 1;
      const abs = Math.abs(agg.netPnl);
      if (abs > maxAbsDayPnl) maxAbsDayPnl = abs;
    }
  }

  const calcIntensity = (netPnl: number, tradeCount: number): HeatmapIntensity => {
    if (tradeCount <= 0 || maxAbsDayPnl <= 0 || netPnl === 0) return 0;
    const ratio = Math.abs(netPnl) / maxAbsDayPnl;
    const mag: 1 | 2 | 3 = ratio <= 0.33 ? 1 : ratio <= 0.66 ? 2 : 3;
    return (netPnl > 0 ? mag : -mag) as HeatmapIntensity;
  };

  const cells: CalendarDayCell[] = [];
  for (let idx = 0; idx < cellCount; idx++) {
    const offset = idx - startDow;
    const d = new Date(year, month, 1 + offset);
    const inMonth = d.getFullYear() === year && d.getMonth() === month;
    const dateKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
      d.getDate()
    ).padStart(2, "0")}`;
    const agg = daily.get(dateKey);
    const netPnl = agg?.netPnl ?? 0;
    const tradeCount = agg?.tradeCount ?? 0;
    cells.push({
      dateKey,
      dayOfMonth: d.getDate(),
      inMonth,
      netPnl,
      tradeCount,
      wins: agg?.wins ?? 0,
      losses: agg?.losses ?? 0,
      intensity: inMonth ? calcIntensity(netPnl, tradeCount) : 0,
    });
  }

  return {
    year,
    month,
    cells,
    monthNetPnl,
    monthTradeCount,
    tradingDays,
    greenDays,
    redDays,
    maxAbsDayPnl,
  };
}

export interface HabitCoachInsight {
  id: string;
  severity: "positive" | "warning" | "critical";
  titleAr: string;
  titleEn: string;
  detailAr: string;
  detailEn: string;
  metricBadge: string;
  sampleSize: number;
}

function fmtSignedUsd(n: number): string {
  return `${n >= 0 ? "+" : "-"}$${Math.abs(n).toFixed(0)}`;
}

/**
 * 100% deterministic, zero-LLM Habit Coach strictly computed from real closed trades.
 * Returns [] when journal is empty — never fabricates sample insights.
 */
export function buildDeterministicHabitCoach(
  entries: readonly JournalTradeEntry[]
): HabitCoachInsight[] {
  if (entries.length === 0) return [];

  const insights: HabitCoachInsight[] = [];
  const chronological = [...entries].sort((a, b) => a.closedAt - b.closedAt);
  const analytics = computeJournalAnalytics(chronological);

  // 1. revenge-clustering: trades opened <= 30 min after a losing trade
  let revengeCount = 0;
  let revengeWins = 0;
  let revengePnl = 0;
  let consecLosses = 0;
  let afterLossStreakCount = 0;
  let afterLossStreakLosses = 0;
  let winsWithRAndTp = 0;
  let earlyCutWins = 0;
  let finiteRCount = 0;

  for (let i = 0; i < chronological.length; i++) {
    const cur = chronological[i];
    if (typeof cur.rMultiple === "number" && Number.isFinite(cur.rMultiple)) {
      finiteRCount += 1;
      if (cur.realizedPnl > 0 && cur.tp && cur.tp > 0) {
        winsWithRAndTp += 1;
        if (cur.rMultiple < 0.8) earlyCutWins += 1;
      }
    }

    if (i > 0) {
      const prev = chronological[i - 1];
      const gapMs = cur.openedAt - prev.closedAt;
      if (prev.realizedPnl < 0 && gapMs >= 0 && gapMs <= 30 * 60_000) {
        revengeCount += 1;
        if (cur.realizedPnl > 0) revengeWins += 1;
        revengePnl += cur.realizedPnl;
      }
    }

    if (consecLosses >= 2) {
      afterLossStreakCount += 1;
      if (cur.realizedPnl < 0) afterLossStreakLosses += 1;
    }
    consecLosses = cur.realizedPnl < 0 ? consecLosses + 1 : 0;
  }

  if (revengeCount >= 2) {
    const revengeWr = (revengeWins / revengeCount) * 100;
    if (revengeWr < analytics.winRate - 10 || revengePnl < 0) {
      insights.push({
        id: "revenge-clustering",
        severity: "critical",
        titleAr: "نمط دخول سريع بعد الخسارة",
        titleEn: "Revenge-Trading Cluster Detected",
        detailAr: `فتحت ${revengeCount} صفقات خلال 30 دقيقة من صفقة خاسرة بنتيجة ${fmtSignedUsd(
          revengePnl
        )} ونسبة نجاح ${revengeWr.toFixed(0)}%. خذ استراحة تهدئة إلزامية.`,
        detailEn: `You opened ${revengeCount} trades within 30m after a loss (${fmtSignedUsd(
          revengePnl
        )}, ${revengeWr.toFixed(0)}% WR). Enforce a cool-down pause after losses.`,
        metricBadge: `${fmtSignedUsd(revengePnl)} · ${revengeWr.toFixed(0)}% WR`,
        sampleSize: revengeCount,
      });
    }
  }

  // 2. post-loss-streak
  if (afterLossStreakCount >= 2) {
    const lossRate = (afterLossStreakLosses / afterLossStreakCount) * 100;
    if (lossRate >= 60) {
      insights.push({
        id: "post-loss-streak",
        severity: "warning",
        titleAr: "انخفاض الأداء بعد خسارتين متتاليتين",
        titleEn: "Post-Loss-Streak Drawdown",
        detailAr: `بعد خسارتين متتاليتين، انتهت ${afterLossStreakLosses} من أصل ${afterLossStreakCount} صفقات بخسارة (${lossRate.toFixed(
          0
        )}%). يُنصح بإيقاف التداول لبقية الجلسة.`,
        detailEn: `After 2 consecutive losses, ${afterLossStreakLosses}/${afterLossStreakCount} follow-up trades lost (${lossRate.toFixed(
          0
        )}% loss rate). Consider a daily stop rule.`,
        metricBadge: `${lossRate.toFixed(0)}% Loss`,
        sampleSize: afterLossStreakCount,
      });
    }
  }

  // 3. costliest-mistake
  const costlyMistakes = analytics.byMistake
    .filter((m) => m.trades >= 2 && m.netPnl < 0)
    .sort((a, b) => a.netPnl - b.netPnl);
  if (costlyMistakes.length > 0) {
    const top = costlyMistakes[0];
    insights.push({
      id: "costliest-mistake",
      severity: "critical",
      titleAr: `أعلى خطأ تكلفة: ${top.tag}`,
      titleEn: `Costliest Mistake: ${top.tag}`,
      detailAr: `تسبب الخطأ "${top.tag}" في خسارة صافية قدرها ${fmtSignedUsd(
        top.netPnl
      )} عبر ${top.trades} صفقات (نسبة نجاح ${top.winRate.toFixed(0)}%).`,
      detailEn: `Mistake tag "${top.tag}" cost ${fmtSignedUsd(top.netPnl)} across ${
        top.trades
      } trades (${top.winRate.toFixed(0)}% WR).`,
      metricBadge: `${fmtSignedUsd(top.netPnl)} · ${top.trades}x`,
      sampleSize: top.trades,
    });
  }

  // 4. emotion-wr-delta
  let posTrades = 0;
  let posWins = 0;
  let negTrades = 0;
  let negWins = 0;
  for (const e of chronological) {
    const hasPos = e.emotionTags.some((t) => POSITIVE_EMOTIONS.has(t));
    const hasNeg = e.emotionTags.some((t) => NEGATIVE_EMOTIONS.has(t));
    if (hasPos) {
      posTrades += 1;
      if (e.realizedPnl > 0) posWins += 1;
    }
    if (hasNeg) {
      negTrades += 1;
      if (e.realizedPnl > 0) negWins += 1;
    }
  }
  if (posTrades >= 2 && negTrades >= 2) {
    const posWr = (posWins / posTrades) * 100;
    const negWr = (negWins / negTrades) * 100;
    const delta = posWr - negWr;
    if (delta >= 15) {
      insights.push({
        id: "emotion-wr-delta",
        severity: "warning",
        titleAr: "فجوة واضحة بسبب الحالة النفسية",
        titleEn: "Emotion Win-Rate Gap",
        detailAr: `نسبة نجاحك أثناء الهدوء/الانضباط (${posWr.toFixed(
          0
        )}%) تتفوق بـ ${delta.toFixed(0)} نقطة مئوية مقارنة بمشاعر التسرع/القلق (${negWr.toFixed(
          0
        )}%).`,
        detailEn: `Calm/Disciplined trades (${posWr.toFixed(0)}% WR) outperform FOMO/Revenge/Anxious trades (${negWr.toFixed(
          0
        )}% WR) by +${delta.toFixed(0)} pts.`,
        metricBadge: `+${delta.toFixed(0)}% WR gap`,
        sampleSize: posTrades + negTrades,
      });
    }
  }

  // 5. best-setup
  const bestSetups = analytics.bySetup
    .filter((s) => s.trades >= 2 && s.netPnl > 0 && s.winRate >= 50)
    .sort((a, b) => b.netPnl - a.netPnl);
  const bestSetup = bestSetups[0];
  if (bestSetup) {
    insights.push({
      id: "best-setup",
      severity: "positive",
      titleAr: `أقوى إعداد لديك: ${bestSetup.tag}`,
      titleEn: `Top-Performing Setup: ${bestSetup.tag}`,
      detailAr: `حقق الإعداد "${bestSetup.tag}" ربحاً صافياً ${fmtSignedUsd(
        bestSetup.netPnl
      )} بنسبة نجاح ${bestSetup.winRate.toFixed(0)}% عبر ${bestSetup.trades} صفقات.`,
      detailEn: `Setup "${bestSetup.tag}" generated ${fmtSignedUsd(
        bestSetup.netPnl
      )} at ${bestSetup.winRate.toFixed(0)}% WR across ${bestSetup.trades} trades.`,
      metricBadge: `${fmtSignedUsd(bestSetup.netPnl)} · ${bestSetup.winRate.toFixed(0)}% WR`,
      sampleSize: bestSetup.trades,
    });
  }

  // 6. worst-setup (distinct from best-setup)
  const worstSetups = analytics.bySetup
    .filter((s) => s.trades >= 2 && s.netPnl < 0 && s.tag !== bestSetup?.tag)
    .sort((a, b) => a.netPnl - b.netPnl);
  if (worstSetups.length > 0) {
    const worst = worstSetups[0];
    insights.push({
      id: "worst-setup",
      severity: "warning",
      titleAr: `إعداد يستنزف الرصيد: ${worst.tag}`,
      titleEn: `Underperforming Setup: ${worst.tag}`,
      detailAr: `خسر الإعداد "${worst.tag}" صافي ${fmtSignedUsd(
        worst.netPnl
      )} بنسبة نجاح ${worst.winRate.toFixed(0)}% عبر ${worst.trades} صفقات. راجع شروط الدخول.`,
      detailEn: `Setup "${worst.tag}" lost ${fmtSignedUsd(
        worst.netPnl
      )} (${worst.winRate.toFixed(0)}% WR) over ${worst.trades} trades. Tighten entry criteria.`,
      metricBadge: `${fmtSignedUsd(worst.netPnl)} · ${worst.winRate.toFixed(0)}% WR`,
      sampleSize: worst.trades,
    });
  }

  // 7. early-winner-cut
  if (finiteRCount >= 3 && winsWithRAndTp > 0 && earlyCutWins / winsWithRAndTp > 0.45) {
    const pct = (earlyCutWins / winsWithRAndTp) * 100;
    insights.push({
      id: "early-winner-cut",
      severity: "warning",
      titleAr: "إغلاق الصفقات الرابحة مبكراً",
      titleEn: "Cutting Winners Early",
      detailAr: `أغلقت ${earlyCutWins} من ${winsWithRAndTp} صفقات رابحة (${pct.toFixed(
        0
      )}%) قبل بلوغ 0.8R رغم وجود هدف TP. اترك صفقاتك تصل لأهدافها.`,
      detailEn: `${earlyCutWins}/${winsWithRAndTp} winning trades with a TP (${pct.toFixed(
        0
      )}%) were closed below 0.8R. Let winning targets breathe.`,
      metricBadge: `${pct.toFixed(0)}% < 0.8R`,
      sampleSize: winsWithRAndTp,
    });
  }

  return insights;
}

function escapeCsvCell(val: string | number | undefined): string {
  const s = val === undefined || val === null ? "" : String(val);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function formatJournalCsv(entries: readonly JournalTradeEntry[]): string {
  const header = [
    "Source",
    "Symbol",
    "Side",
    "Qty",
    "Entry",
    "Exit",
    "SL",
    "TP",
    "RealizedPnL",
    "RMultiple",
    "SetupTags",
    "EmotionTags",
    "MistakeTags",
    "Rating",
    "Notes",
    "OpenedAt",
    "ClosedAt",
    "CloseReason",
  ].join(",");

  const rows = entries.map((e) =>
    [
      e.source,
      e.symbol,
      e.side,
      e.qty,
      e.entryPrice,
      e.exitPrice,
      e.sl ?? "",
      e.tp ?? "",
      e.realizedPnl.toFixed(2),
      e.rMultiple !== undefined ? e.rMultiple.toFixed(2) : "",
      e.setupTags.join("|"),
      e.emotionTags.join("|"),
      e.mistakeTags.join("|"),
      e.rating ?? "",
      e.notes,
      new Date(e.openedAt).toISOString(),
      new Date(e.closedAt).toISOString(),
      e.closeReason ?? "",
    ]
      .map(escapeCsvCell)
      .join(",")
  );

  return [header, ...rows].join("\n");
}
