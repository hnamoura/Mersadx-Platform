"use client";

import { useJournalStore } from "@/lib/stores/journal-store";
import { usePaperStore } from "@/lib/stores/paper-store";
import {
  buildDeterministicHabitCoach,
  computeJournalAnalytics,
  projectJournalEntries,
  type HabitCoachInsight,
  type JournalTradeEntry,
} from "@/lib/trade-journal";
import {
  computeEdgeStats,
  fromJournalEntries,
  type HoldTimeBucketLabel,
} from "@/lib/edge-whatif-analytics";

export const MAX_JOURNAL_SUMMARY_TOKENS = 220;

const WEEKDAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

type SessionKey = "asia" | "london" | "new_york";

const JOURNAL_COACH_INTENT_RE =
  /\b(journal|edge|habit|habits|coach|coaching|win\s*rate|profit\s*factor|expectancy|mistake|mistakes|weekday|session|hold\s*time|my\s+trades|trade\s+history|review\s+trades|drawdown\s+stats)\b|(سجل|دفتر|يوميات|يومياتي|صفقاتي|أدائي|ادائي|عادات|عاداتي|مدرب|معدل\s*الفوز|نسبة\s*النجاح|عامل\s*الربح|أخطائي|اخطائي|بخسر|أخسر|اخسر|خسارتي|ربحي|جلسة|جلسه|مدة\s*الصفقة|مراجعة\s*الصفقات|نقطة\s*القوة)/i;

export interface CompactJournalSummary {
  tradeCount: number;
  winRate: number;
  profitFactor: number | null;
  bestWeekday: { day: string; pnl: number; n: number } | null;
  worstWeekday: { day: string; pnl: number; n: number } | null;
  bestSession: { s: SessionKey; pnl: number; n: number } | null;
  worstSession: { s: SessionKey; pnl: number; n: number } | null;
  holdEdge: { b: HoldTimeBucketLabel; wr: number; pnl: number; n: number } | null;
  topFindings: Array<{ id: string; sev: "pos" | "warn" | "crit"; msg: string }>;
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

function hourToSession(utcHour: number): SessionKey {
  if (utcHour >= 0 && utcHour < 8) return "asia";
  if (utcHour >= 8 && utcHour < 13) return "london";
  return "new_york";
}

function severityRank(sev: HabitCoachInsight["severity"]): number {
  if (sev === "critical") return 0;
  if (sev === "warning") return 1;
  return 2;
}

function shortSeverity(sev: HabitCoachInsight["severity"]): "pos" | "warn" | "crit" {
  if (sev === "critical") return "crit";
  if (sev === "warning") return "warn";
  return "pos";
}

export function estimateJournalSummaryTokens(summary: CompactJournalSummary): number {
  return Math.ceil(JSON.stringify(summary).length / 4);
}

export function isJournalCoachingIntent(prompt: string): boolean {
  return JOURNAL_COACH_INTENT_RE.test(prompt || "");
}

function trimSummaryToBudget(summary: CompactJournalSummary): CompactJournalSummary {
  const out: CompactJournalSummary = {
    ...summary,
    topFindings: summary.topFindings.slice(0, 3).map((f) => ({
      ...f,
      msg: f.msg.slice(0, 68),
    })),
  };

  while (estimateJournalSummaryTokens(out) > MAX_JOURNAL_SUMMARY_TOKENS) {
    if (out.topFindings.some((f) => f.msg.length > 36)) {
      out.topFindings = out.topFindings.map((f) => ({
        ...f,
        msg: f.msg.slice(0, Math.max(24, f.msg.length - 12)),
      }));
    } else if (out.topFindings.length > 1) {
      out.topFindings = out.topFindings.slice(0, out.topFindings.length - 1);
    } else if (out.worstSession) {
      out.worstSession = null;
    } else if (out.worstWeekday) {
      out.worstWeekday = null;
    } else {
      out.topFindings = [];
      break;
    }
  }
  return out;
}

/**
 * Load projected local journal entries from Zustand stores (paper closed orders + manual journal entries).
 */
export function getProjectedLocalJournalEntries(): JournalTradeEntry[] {
  const journal = useJournalStore.getState();
  const paper = usePaperStore.getState();
  return projectJournalEntries(
    paper.paperOrders,
    journal.manualEntries,
    journal.overridesByOrderId
  );
}

/**
 * Build a strictly compact (<= 220 tokens) journal & edge summary for Tier-2 coaching requests.
 * Zero raw trade list leakage.
 */
export function buildCompactJournalSummary(
  entriesOverride?: readonly JournalTradeEntry[]
): CompactJournalSummary {
  const entries = entriesOverride ?? getProjectedLocalJournalEntries();
  if (entries.length === 0) {
    return {
      tradeCount: 0,
      winRate: 0,
      profitFactor: null,
      bestWeekday: null,
      worstWeekday: null,
      bestSession: null,
      worstSession: null,
      holdEdge: null,
      topFindings: [],
    };
  }

  const analytics = computeJournalAnalytics(entries);
  const edge = computeEdgeStats(fromJournalEntries(entries));
  const insights = buildDeterministicHabitCoach(entries);

  // Aggregate UTC weekday & session PnL from the 7x24 matrix
  const weekdayTotals = Array.from({ length: 7 }, (_, day) => ({
    day,
    pnl: 0,
    n: 0,
  }));
  const sessionTotals: Record<SessionKey, { s: SessionKey; pnl: number; n: number }> = {
    asia: { s: "asia", pnl: 0, n: 0 },
    london: { s: "london", pnl: 0, n: 0 },
    new_york: { s: "new_york", pnl: 0, n: 0 },
  };

  for (const cell of edge.dayHourMatrix) {
    if (cell.trades <= 0) continue;
    weekdayTotals[cell.day].pnl += cell.netPnl;
    weekdayTotals[cell.day].n += cell.trades;
    const sk = hourToSession(cell.hour);
    sessionTotals[sk].pnl += cell.netPnl;
    sessionTotals[sk].n += cell.trades;
  }

  const activeDays = weekdayTotals.filter((d) => d.n > 0).sort((a, b) => b.pnl - a.pnl);
  const bestWeekday =
    activeDays.length > 0
      ? {
          day: WEEKDAY_NAMES[activeDays[0].day],
          pnl: round1(activeDays[0].pnl),
          n: activeDays[0].n,
        }
      : null;
  const worstWeekday =
    activeDays.length > 1
      ? {
          day: WEEKDAY_NAMES[activeDays[activeDays.length - 1].day],
          pnl: round1(activeDays[activeDays.length - 1].pnl),
          n: activeDays[activeDays.length - 1].n,
        }
      : null;

  const activeSessions = Object.values(sessionTotals)
    .filter((s) => s.n > 0)
    .sort((a, b) => b.pnl - a.pnl);
  const bestSession =
    activeSessions.length > 0
      ? {
          s: activeSessions[0].s,
          pnl: round1(activeSessions[0].pnl),
          n: activeSessions[0].n,
        }
      : null;
  const worstSession =
    activeSessions.length > 1
      ? {
          s: activeSessions[activeSessions.length - 1].s,
          pnl: round1(activeSessions[activeSessions.length - 1].pnl),
          n: activeSessions[activeSessions.length - 1].n,
        }
      : null;

  // Best hold-time bucket by netPnL (must have trades > 0)
  const activeBuckets = edge.holdTimeBuckets
    .filter((b) => b.trades > 0)
    .sort((a, b) => b.netPnl - a.netPnl);
  const holdEdge =
    activeBuckets.length > 0
      ? {
          b: activeBuckets[0].bucket,
          wr: round1(activeBuckets[0].winRate),
          pnl: round1(activeBuckets[0].netPnl),
          n: activeBuckets[0].trades,
        }
      : null;

  const topFindings = [...insights]
    .sort((a, b) => severityRank(a.severity) - severityRank(b.severity))
    .slice(0, 3)
    .map((ins) => ({
      id: ins.id,
      sev: shortSeverity(ins.severity),
      msg: `${ins.titleEn} (${ins.metricBadge})`.slice(0, 68),
    }));

  const pf =
    analytics.profitFactor !== null && Number.isFinite(analytics.profitFactor)
      ? round2(analytics.profitFactor)
      : null;

  return trimSummaryToBudget({
    tradeCount: analytics.totalTrades,
    winRate: round1(analytics.winRate),
    profitFactor: pf,
    bestWeekday,
    worstWeekday,
    bestSession,
    worstSession,
    holdEdge,
    topFindings,
  });
}

export function buildEmptyJournalReply(locale: "ar" | "en"): string {
  if (locale === "ar") {
    return (
      "لا توجد صفقات مغلقة في سجل التداول حتى الآن.\n" +
      "ابدأ بتنفيذ صفقات ورقية (Paper Trading) أو أضف صفقة يدوياً من صفحة /journal، وسأقوم بتحليل نسبة النجاح وعامل الربح وأفضل الجلسات وأهم العادات السلوكية محلياً دون إرسال بيانات صفقاتك الخام."
    );
  }
  return (
    "Your trade journal has no closed trades yet.\n" +
    "Close a paper trade or log a manual entry on /journal, and I will compute your win rate, profit factor, best UTC session/weekday, hold-time edge, and top habit-coach findings locally without sending raw trade history."
  );
}
