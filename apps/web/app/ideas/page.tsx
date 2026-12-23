"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw, TrendingUp, TrendingDown, PlusCircle, LineChart, Award } from "lucide-react";
import { formatAssetPrice, stripSymbolWorkspaceTag } from "@mersadx/shared";
import { useChartStore, type Timeframe } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { getSupabaseClient } from "@/lib/supabase";
import { getApiBaseUrl } from "@/lib/api";
import { fetchUnifiedQuote } from "@/lib/market-data";
import { useToast } from "@/lib/toast";
import {
  computeAnalystStats,
  computePlannedRR,
  computeRealizedR,
  type AnalystPrediction,
} from "@/lib/ideas-utils";
import { MarketingNav } from "@/components/layout/MarketingNav";
import { MarketingFooter } from "@/components/layout/MarketingFooter";
import { MobileNav } from "@/components/layout/MobileNav";
import { AssetIcon } from "@/components/ui/AssetIcon";

const TIMEFRAME_OPTIONS = ["15m", "1h", "4h", "1d", "1w"];

export default function TradeIdeasPage() {
  const router = useRouter();
  const { tx } = useLocale();
  const { profile, symbol: activeSymbol, timeframe: activeTf, setSymbol, setTimeframe } = useChartStore();
  const { add: addToast } = useToast();
  const queryClient = useQueryClient();

  const ideasQuery = useQuery<AnalystPrediction[]>({
    queryKey: ["analyst-predictions"],
    queryFn: async () => {
      const sb = getSupabaseClient();
      if (!sb) return [];
      const { data, error } = await sb
        .from("analyst_predictions")
        .select("id,user_id,author_name,symbol,timeframe,direction,entry_price,stop_price,target_price,status,pnl_pct,notes,created_at")
        .order("created_at", { ascending: false })
        .limit(80);
      if (error) throw new Error(error.message);
      return Array.isArray(data) ? (data as AnalystPrediction[]) : [];
    },
    staleTime: 60_000,
  });
  const ideas = React.useMemo(() => ideasQuery.data ?? [], [ideasQuery.data]);
  const loading = ideasQuery.isLoading;
  const [verifyingId, setVerifyingId] = React.useState<string | null>(null);

  const [filterDir, setFilterDir] = React.useState<"all" | "long" | "short">("all");
  const [filterStatus, setFilterStatus] = React.useState<"all" | "open" | "resolved">("all");
  const [search, setSearch] = React.useState("");

  const [symInput, setSymInput] = React.useState("BTCUSDT");
  const [tfInput, setTfInput] = React.useState("4h");
  const [dirInput, setDirInput] = React.useState<"long" | "short">("long");
  const [entryInput, setEntryInput] = React.useState("");
  const [stopInput, setStopInput] = React.useState("");
  const [targetInput, setTargetInput] = React.useState("");
  const [thesisInput, setThesisInput] = React.useState("");
  const [attachChart, setAttachChart] = React.useState(true);
  const [submitting, setSubmitting] = React.useState(false);
  const [quoteError, setQuoteError] = React.useState<string | null>(null);

  const pullActiveChartSetup = async () => {
    const clean = stripSymbolWorkspaceTag(activeSymbol).toUpperCase();
    setSymInput(clean);
    setTfInput(activeTf);
    setAttachChart(true);
    setQuoteError(null);
    try {
      const q = await fetchUnifiedQuote(clean);
      if (q && q.price > 0) {
        const p = q.price;
        setEntryInput(String(Number(p.toPrecision(6))));
        const stopMult = dirInput === "long" ? 0.97 : 1.03;
        const tpMult = dirInput === "long" ? 1.06 : 0.94;
        setStopInput(String(Number((p * stopMult).toPrecision(6))));
        setTargetInput(String(Number((p * tpMult).toPrecision(6))));
      } else {
        setQuoteError(
          tx(
            `تعذر جلب السعر الحالي للرمز ${clean}. أدخل الأسعار يدوياً أو أعد المحاولة.`,
            `Unable to fetch live quote for ${clean}. Enter levels manually or retry.`
          )
        );
      }
    } catch {
      setQuoteError(
        tx(
          `فشل الاتصال بمصدر الأسعار للرمز ${clean}. يرجى إعادة المحاولة.`,
          `Quote request failed for ${clean}. Please retry.`
        )
      );
    }
  };

  const publishIdea = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) {
      addToast({ title: tx("سجّل دخولك أولاً", "Sign in to publish ideas"), type: "warning" });
      return;
    }
    const cleanSym = stripSymbolWorkspaceTag(symInput).trim().toUpperCase();
    const entryP = Number(entryInput);
    const stopP = Number(stopInput);
    const targetP = Number(targetInput);
    if (!cleanSym || !(entryP > 0) || !(stopP > 0) || !(targetP > 0)) {
      addToast({
        title: tx("بيانات غير صالحة", "Invalid setup parameters"),
        description: tx("أدخل رمزاً وأسعار دخول ووقف وهدف صالحة.", "Enter symbol and positive entry, stop, and target."),
        type: "warning",
      });
      return;
    }

    setSubmitting(true);
    try {
      const thesisClean = thesisInput.trim().slice(0, 600);
      const notesPayload = attachChart
        ? `${thesisClean ? `${thesisClean}\n` : ""}[[chart:${cleanSym}|${tfInput}]]`
        : thesisClean || null;

      const row: AnalystPrediction = {
        id: typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `idea-${Date.now()}`,
        user_id: profile.id,
        author_name: profile.display_name || profile.username || "Analyst",
        symbol: cleanSym,
        timeframe: tfInput,
        direction: dirInput,
        entry_price: entryP,
        stop_price: stopP,
        target_price: targetP,
        status: "open",
        notes: notesPayload,
        created_at: new Date().toISOString(),
      };
      const sb = getSupabaseClient();
      if (sb) {
        const { error } = await sb.from("analyst_predictions").insert({
          id: row.id,
          user_id: row.user_id,
          author_name: row.author_name,
          symbol: row.symbol,
          timeframe: row.timeframe,
          direction: row.direction,
          entry_price: row.entry_price,
          stop_price: row.stop_price,
          target_price: row.target_price,
          status: row.status,
          notes: row.notes,
        });
        if (error) throw new Error(error.message);
      }
      queryClient.setQueryData<AnalystPrediction[]>(["analyst-predictions"], (prev = []) => [row, ...prev]);
      setThesisInput("");
      addToast({ title: tx("تم نشر الفكرة بنجاح", "Trade idea published"), type: "success" });
    } catch (err: any) {
      addToast({ title: tx("فشل النشر", "Publish failed"), description: err?.message, type: "error" });
    } finally {
      setSubmitting(false);
    }
  };

  const verifyOnServer = async (id: string, action: "auto" | "close") => {
    const sb = getSupabaseClient();
    const token = sb ? (await sb.auth.getSession()).data.session?.access_token : null;
    if (!token) {
      addToast({ title: tx("سجّل دخولك للتحقق", "Sign in required"), type: "warning" });
      return;
    }
    setVerifyingId(id);
    try {
      const resp = await fetch(`${getApiBaseUrl()}/api/v1/predictions/${encodeURIComponent(id)}/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action }),
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(json.detail || `Error ${resp.status}`);
      if (json.resolved && json.prediction) {
        queryClient.setQueryData<AnalystPrediction[]>(["analyst-predictions"], (prev = []) =>
          prev.map((row) => (row.id === id ? { ...row, ...json.prediction } : row))
        );
        addToast({
          title: tx("تم التحقق الموثق من الخادم", "Server Verification Complete"),
          description: `${json.prediction.status} (${json.prediction.pnl_pct}%)`,
          type: "success",
        });
      } else {
        addToast({
          title: tx("الفكرة ما زالت مفتوحة", "Setup Still Active"),
          description: `${tx("آخر سعر:", "Last price:")} ${json.last_price} (${json.unrealized_pnl_pct >= 0 ? "+" : ""}${json.unrealized_pnl_pct}%)`,
          type: "info",
        });
      }
    } catch (err: any) {
      addToast({ title: tx("فشل التحقق", "Verification Failed"), description: err?.message, type: "error" });
    } finally {
      setVerifyingId(null);
    }
  };

  const leaderboard = React.useMemo(() => computeAnalystStats(ideas).slice(0, 6), [ideas]);

  const filteredIdeas = React.useMemo(() => {
    const q = search.trim().toUpperCase();
    return ideas.filter((p) => {
      if (filterDir !== "all" && p.direction !== filterDir) return false;
      if (filterStatus === "open" && p.status !== "open") return false;
      if (filterStatus === "resolved" && p.status === "open") return false;
      if (q && !p.symbol.toUpperCase().includes(q) && !p.author_name.toUpperCase().includes(q)) return false;
      return true;
    });
  }, [ideas, filterDir, filterStatus, search]);

  const openSetupOnChart = (sym: string, tf: string) => {
    setSymbol(sym);
    setTimeframe(tf as Timeframe);
    router.push(`/chart?symbol=${encodeURIComponent(sym)}&interval=${encodeURIComponent(tf)}`);
  };

  return (
    <div className="flex min-h-dvh flex-col overflow-x-clip glass-app-bg text-text tabular-nums">
      <MarketingNav activePath="/ideas" />
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 py-6 pb-24 md:pb-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold">{tx("أفكار التداول الموثقة", "Verified Trade Ideas")}</h1>
            <p className="text-xs text-muted">
              {tx(
                "تحليلات سعرية شفافة مع مستويات الدخول والوقف والهدف والتحقق بالشموع الحية.",
                "Transparent community setups with locked entry, stop, target levels and live-candle verification."
              )}
            </p>
          </div>
          <Link
            href="/challenges"
            className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs hover:bg-surface"
          >
            <Award size={14} className="text-amber-400" />
            <span>{tx("تصنيف المحللين", "Analyst Rankings")}</span>
          </Link>
        </div>

        <div className="grid lg:grid-cols-3 gap-5">
          <section className="lg:col-span-2 rounded-xl glass-surface p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold flex items-center gap-1.5">
                <PlusCircle size={16} className="text-accent" />
                <span>{tx("نشر فكرة تداول جديدة", "Publish Trade Setup")}</span>
              </h2>
              <button
                type="button"
                onClick={() => void pullActiveChartSetup()}
                className="inline-flex items-center gap-1 rounded border border-border bg-bg px-2.5 py-1 text-xs text-accent hover:border-accent"
              >
                <LineChart size={14} />
                <span>{tx(`سحب إعداد ${stripSymbolWorkspaceTag(activeSymbol)}`, `Load ${stripSymbolWorkspaceTag(activeSymbol)}`)}</span>
              </button>
            </div>
            <form onSubmit={publishIdea} className="space-y-2.5 text-xs">
              {quoteError && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-down/30 bg-down/10 px-2.5 py-1.5 text-down">
                  <span>{quoteError}</span>
                  <button
                    type="button"
                    onClick={() => void pullActiveChartSetup()}
                    className="inline-flex items-center gap-1 rounded border border-down/40 bg-surface px-2 py-0.5 font-medium text-text hover:border-accent"
                  >
                    <RefreshCw size={12} />
                    <span>{tx("إعادة المحاولة", "Retry")}</span>
                  </button>
                </div>
              )}
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                <input
                  value={symInput}
                  onChange={(e) => setSymInput(e.target.value)}
                  placeholder="BTCUSDT"
                  dir="ltr"
                  className="rounded-md glass-input px-2 py-1.5 font-mono"
                  required
                />
                <select
                  value={tfInput}
                  onChange={(e) => setTfInput(e.target.value)}
                  dir="ltr"
                  className="rounded-md glass-input px-2 py-1.5 font-mono"
                >
                  {TIMEFRAME_OPTIONS.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
                <select
                  value={dirInput}
                  onChange={(e) => setDirInput(e.target.value as "long" | "short")}
                  className="rounded-md glass-input px-2 py-1.5 font-semibold"
                >
                  <option value="long">{tx("شراء LONG", "LONG")}</option>
                  <option value="short">{tx("بيع SHORT", "SHORT")}</option>
                </select>
                <input
                  type="number"
                  step="any"
                  value={entryInput}
                  onChange={(e) => setEntryInput(e.target.value)}
                  placeholder={tx("سعر الدخول", "Entry")}
                  dir="ltr"
                  className="rounded-md glass-input px-2 py-1.5 font-mono"
                  required
                />
                <input
                  type="number"
                  step="any"
                  value={stopInput}
                  onChange={(e) => setStopInput(e.target.value)}
                  placeholder={tx("وقف الخسارة", "Stop")}
                  dir="ltr"
                  className="rounded-md glass-input px-2 py-1.5 font-mono"
                  required
                />
                <input
                  type="number"
                  step="any"
                  value={targetInput}
                  onChange={(e) => setTargetInput(e.target.value)}
                  placeholder={tx("الهدف", "Target")}
                  dir="ltr"
                  className="rounded-md glass-input px-2 py-1.5 font-mono"
                  required
                />
              </div>
              <textarea
                value={thesisInput}
                onChange={(e) => setThesisInput(e.target.value)}
                rows={2}
                maxLength={600}
                placeholder={tx("اشرح سبب الدخول، هيكل السوق، ومستويات السيولة…", "Outline market structure thesis, key liquidity levels, and invalidation…")}
                className="w-full rounded-md glass-input px-2.5 py-1.5 outline-none"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-1.5 text-muted cursor-pointer">
                  <input
                    type="checkbox"
                    checked={attachChart}
                    onChange={(e) => setAttachChart(e.target.checked)}
                    className="accent-accent"
                  />
                  <span>{tx("إرفاق رابط إعداد الشارت المباشر", "Attach interactive chart snapshot link")}</span>
                </label>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-accent px-4 py-1.5 font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
                >
                  {submitting ? tx("جاري النشر…", "Publishing…") : tx("نشر الفكرة الموثقة", "Publish Idea")}
                </button>
              </div>
            </form>
          </section>

          <aside className="rounded-xl glass-surface p-4 space-y-2.5">
            <h2 className="text-sm font-semibold flex items-center gap-1.5">
              <Award size={16} className="text-amber-400" />
              <span>{tx("أفضل المحللين الموثقين", "Top Verified Analysts")}</span>
            </h2>
            <div className="space-y-1.5 text-xs">
              {leaderboard.map((a, idx) => (
                <Link
                  key={a.key}
                  href={`/developers/${encodeURIComponent(a.key)}`}
                  className="flex items-center justify-between rounded-lg border border-border/60 bg-bg/60 px-2.5 py-1.5 hover:border-accent"
                >
                  <div className="min-w-0">
                    <span className="font-mono text-amber-400 me-1.5">#{idx + 1}</span>
                    <span className="font-medium text-text truncate">{a.authorName}</span>
                  </div>
                  <div dir="ltr" className="font-mono flex items-center gap-2 shrink-0">
                    <span className="text-muted">{a.winRatePct}%</span>
                    <span className="text-accent font-semibold">{a.eloScore}</span>
                  </div>
                </Link>
              ))}
              {leaderboard.length === 0 && (
                <div className="text-xs text-muted py-4 text-center">{tx("لا توجد إحصائيات بعد.", "No ranked analysts yet.")}</div>
              )}
            </div>
          </aside>
        </div>

        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              {([
                ["all", tx("الكل", "All")],
                ["long", tx("شراء", "Long")],
                ["short", tx("بيع", "Short")],
              ] as const).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setFilterDir(k)}
                  className={`px-3 py-1 rounded-md text-xs transition-colors ${filterDir === k ? "glass-chip-active font-semibold" : "glass-chip"}`}
                >
                  {lbl}
                </button>
              ))}
              {([
                ["all", tx("كل الحالات", "All Statuses")],
                ["open", tx("مفتوحة", "Open")],
                ["resolved", tx("مغلقة", "Resolved")],
              ] as const).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setFilterStatus(k)}
                  className={`px-3 py-1 rounded-md text-xs transition-colors ${filterStatus === k ? "glass-chip-active font-semibold" : "glass-chip"}`}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={tx("بحث بالرمز أو المحلل…", "Filter by symbol or author…")}
              className="rounded-md glass-input px-3 py-1.5 w-full sm:w-56"
            />
          </div>

          {loading ? (
            <div className="py-10 text-center text-xs text-muted">{tx("جاري تحميل الأفكار…", "Loading trade ideas…")}</div>
          ) : filteredIdeas.length === 0 ? (
            <div className="py-10 text-center text-xs text-muted rounded-xl glass-surface">
              {tx("لا توجد أفكار مطابقة للتصفية الحالية.", "No trade ideas match your filters.")}
            </div>
          ) : (
            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredIdeas.map((p) => {
                const rr = computePlannedRR(p);
                const rVal = computeRealizedR(p);
                const isAuthor = Boolean(profile && p.user_id === profile.id);
                const rawNotes = p.notes || "";
                const hasSnapTag = /\[\[chart:([^\]]+)\]\]/.test(rawNotes);
                const cleanThesis = rawNotes.replace(/\[\[chart:[^\]]+\]\]/g, "").trim();
                const statusBadge =
                  p.status === "hit_target" || p.status === "hit_tp"
                    ? { txt: tx("تحقق الهدف", "HIT TARGET"), cls: "bg-up/15 text-up" }
                    : p.status === "stopped" || p.status === "hit_sl"
                      ? { txt: tx("ضرب الوقف", "STOPPED"), cls: "bg-down/15 text-down" }
                      : p.status === "closed"
                        ? { txt: tx("مغلق", "CLOSED"), cls: "bg-surface-2 text-muted" }
                        : { txt: tx("مفتوح", "OPEN"), cls: "bg-accent/15 text-accent" };

                return (
                  <article key={p.id} className="rounded-xl glass-surface glass-surface-hover p-4 flex flex-col justify-between gap-3 text-xs">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => openSetupOnChart(p.symbol, p.timeframe)}
                          className="flex items-center gap-2 font-bold text-sm hover:text-accent"
                        >
                          <AssetIcon symbol={p.symbol} size={20} />
                          <span dir="ltr">{p.symbol}</span>
                          <span dir="ltr" className="text-xs font-mono text-muted">{p.timeframe}</span>
                        </button>
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-semibold ${p.direction === "long" ? "bg-up/15 text-up" : "bg-down/15 text-down"}`}>
                          {p.direction === "long" ? <TrendingUp size={13} /> : <TrendingDown size={13} />}
                          <span>{p.direction.toUpperCase()}</span>
                          <span dir="ltr">({rr.toFixed(1)}R)</span>
                        </span>
                      </div>

                      <div dir="ltr" className="grid grid-cols-3 gap-1.5 rounded-lg glass-surface-elevated p-2 font-mono tabular-nums">
                        <div>
                          <div className="text-muted">Entry</div>
                          <div className="text-text font-semibold">{formatAssetPrice(p.entry_price, p.symbol)}</div>
                        </div>
                        <div>
                          <div className="text-muted">Stop</div>
                          <div className="text-down font-semibold">{formatAssetPrice(p.stop_price, p.symbol)}</div>
                        </div>
                        <div>
                          <div className="text-muted">Target</div>
                          <div className="text-up font-semibold">{formatAssetPrice(p.target_price, p.symbol)}</div>
                        </div>
                      </div>

                      {cleanThesis && <p className="text-text/90 leading-relaxed whitespace-pre-line">{cleanThesis}</p>}

                      {hasSnapTag && (
                        <button
                          type="button"
                          onClick={() => openSetupOnChart(p.symbol, p.timeframe)}
                          className="w-full inline-flex items-center justify-center gap-1.5 rounded border border-border/80 bg-bg/70 py-1.5 text-accent hover:border-accent"
                        >
                          <LineChart size={14} />
                          <span>{tx("فتح إعداد الشارت المرفق", "Open Attached Chart Setup")}</span>
                        </button>
                      )}
                    </div>

                    <div className="space-y-2 pt-2 border-t border-border/50">
                      <div className="flex items-center justify-between gap-2">
                        <Link
                          href={`/developers/${encodeURIComponent(String(p.user_id || p.author_name))}`}
                          className="font-medium text-muted hover:text-text truncate"
                        >
                          {p.author_name}
                        </Link>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {p.status !== "open" && (
                            <span dir="ltr" className={`font-mono font-bold ${rVal >= 0 ? "text-up" : "text-down"}`}>
                              {rVal >= 0 ? `+${rVal}R` : `${rVal}R`}
                            </span>
                          )}
                          <span className={`px-2 py-0.5 rounded font-semibold ${statusBadge.cls}`}>{statusBadge.txt}</span>
                        </div>
                      </div>

                      {(isAuthor || profile?.role === "admin") && p.status === "open" && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={verifyingId === p.id}
                            onClick={() => void verifyOnServer(p.id, "auto")}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-accent/15 text-accent hover:bg-accent/25 disabled:opacity-50"
                          >
                            <RefreshCw className={`w-3 h-3 ${verifyingId === p.id ? "animate-spin" : ""}`} />
                            <span>{tx("تحقق حي", "Verify Live")}</span>
                          </button>
                          <button
                            type="button"
                            disabled={verifyingId === p.id}
                            onClick={() => void verifyOnServer(p.id, "close")}
                            className="px-2 py-1 rounded border border-border bg-bg text-muted hover:text-text ms-auto disabled:opacity-50"
                          >
                            {tx("إغلاق بالسوق", "Close Now")}
                          </button>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </main>
      <MarketingFooter />
      <MobileNav />
    </div>
  );
}
