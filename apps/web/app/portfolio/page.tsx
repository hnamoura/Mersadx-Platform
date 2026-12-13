"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Download, Upload, Plus, Trash2, CheckCircle2, LineChart } from "lucide-react";
import { formatAssetPrice, formatSignedPercent, stripSymbolWorkspaceTag } from "@mersadx/shared";
import { useChartStore, type PortfolioEntry } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { useBinanceTickers } from "@/lib/use-binance-tickers";
import { fetchUnifiedKlines, fetchUnifiedQuote } from "@/lib/market-data";
import {
  computePortfolioSummary,
  formatPortfolioCsv,
  parsePortfolioCsv,
  resolvePortfolioQuote,
  type PortfolioAllocationSlice,
  type SimpleQuote,
} from "@/lib/portfolio-utils";
import { MarketingNav } from "@/components/layout/MarketingNav";
import { MarketingFooter } from "@/components/layout/MarketingFooter";
import { MobileNav } from "@/components/layout/MobileNav";
import { AssetIcon } from "@/components/ui/AssetIcon";

const BENCHMARKS: Array<{ symbol: string; label: string; color: string }> = [
  { symbol: "BTCUSDT", label: "BTC", color: "#f59e0b" },
  { symbol: "SPY", label: "S&P 500 (SPY)", color: "#8b5cf6" },
  { symbol: "GC=F", label: "Gold", color: "#eab308" },
];

function fmtUsd(v: number): string {
  if (!Number.isFinite(v)) return "$0.00";
  const sign = v < 0 ? "-" : "";
  return `${sign}$${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function pnlCls(v: number): string {
  return v > 0 ? "text-success" : v < 0 ? "text-danger" : "text-muted";
}

function AllocationDonut({ slices, size = 168 }: { slices: PortfolioAllocationSlice[]; size?: number }) {
  const r = size / 2 - 14;
  const c = 2 * Math.PI * r;
  let offset = 0;
  if (slices.length === 0) {
    return (
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeOpacity={0.15} strokeWidth={20} />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden>
      {slices.map((s) => {
        const len = (s.sharePct / 100) * c;
        const el = (
          <circle
            key={s.label}
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={s.color}
            strokeWidth={20}
            strokeDasharray={`${len} ${c - len}`}
            strokeDashoffset={-offset}
          >
            <title>{`${s.label} ${s.sharePct.toFixed(1)}%`}</title>
          </circle>
        );
        offset += len;
        return el;
      })}
    </svg>
  );
}

interface BenchmarkSeries {
  label: string;
  color: string;
  points: number[];
}

function BenchmarkChart({ series, height = 220 }: { series: BenchmarkSeries[]; height?: number }) {
  const width = 640;
  const pad = 28;
  const all = series.flatMap((s) => s.points).filter((v) => Number.isFinite(v));
  if (all.length === 0) {
    return <div className="h-[220px] flex items-center justify-center text-xs text-muted">—</div>;
  }
  const min = Math.min(0, ...all);
  const max = Math.max(0, ...all);
  const span = max - min || 1;
  const maxLen = Math.max(...series.map((s) => s.points.length), 2);
  const x = (i: number) => pad + (i / (maxLen - 1)) * (width - pad * 2);
  const y = (v: number) => pad + (1 - (v - min) / span) * (height - pad * 2);

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto" role="img" aria-label="Benchmark comparison">
      <line x1={pad} x2={width - pad} y1={y(0)} y2={y(0)} stroke="currentColor" strokeOpacity={0.2} strokeDasharray="4 4" />
      <text x={4} y={y(max) + 4} className="fill-muted" fontSize={12}>{`${max.toFixed(1)}%`}</text>
      <text x={4} y={y(min) + 4} className="fill-muted" fontSize={12}>{`${min.toFixed(1)}%`}</text>
      {series.map((s) => {
        if (s.points.length < 2) return null;
        const d = s.points
          .map((v, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(v).toFixed(1)}`)
          .join(" ");
        return <path key={s.label} d={d} fill="none" stroke={s.color} strokeWidth={s.label === "Portfolio" ? 2.5 : 1.5} />;
      })}
    </svg>
  );
}

export default function PortfolioPage() {
  const router = useRouter();
  const { tx } = useLocale();
  const {
    portfolioEntries,
    addPortfolioEntry,
    closePortfolioEntry,
    importPortfolioEntries,
    removePortfolioEntry,
    setSymbol,
  } = useChartStore();
  const { allTickers } = useBinanceTickers();

  const [tab, setTab] = React.useState<"open" | "closed">("open");
  const [allocMode, setAllocMode] = React.useState<"asset" | "sector">("asset");
  const [form, setForm] = React.useState({ symbol: "", qty: "", buy: "", fee: "", date: "", note: "" });
  const [closeDraft, setCloseDraft] = React.useState<Record<string, string>>({});
  const [importMsg, setImportMsg] = React.useState<string | null>(null);
  const fileRef = React.useRef<HTMLInputElement | null>(null);

  const tickerMap = React.useMemo(() => {
    const m = new Map<string, { lastPrice: number; priceChangePercent: number }>();
    for (const t of allTickers) m.set(t.symbol, { lastPrice: t.lastPrice, priceChangePercent: t.priceChangePercent });
    return m;
  }, [allTickers]);

  const uniqueSymbols = React.useMemo(
    () => Array.from(new Set(portfolioEntries.map((p) => stripSymbolWorkspaceTag(p.symbol).toUpperCase()))).sort(),
    [portfolioEntries]
  );

  const missingSymbols = React.useMemo(
    () => uniqueSymbols.filter((s) => !resolvePortfolioQuote(s, tickerMap)),
    [uniqueSymbols, tickerMap]
  );

  // Delayed/keyless quotes for symbols not covered by live Binance tickers (stocks, FX, metals, other CEX)
  const { data: delayedQuotes = {} } = useQuery({
    queryKey: ["portfolio-delayed-quotes", missingSymbols.join(",")],
    enabled: missingSymbols.length > 0,
    refetchInterval: 60_000,
    staleTime: 30_000,
    queryFn: async () => {
      const out: Record<string, SimpleQuote> = {};
      await Promise.all(
        missingSymbols.slice(0, 24).map(async (sym) => {
          const q = await fetchUnifiedQuote(sym).catch(() => null);
          if (q) out[sym] = q;
        })
      );
      return out;
    },
  });

  const getQuote = React.useCallback(
    (sym: string) => resolvePortfolioQuote(sym, tickerMap, delayedQuotes),
    [tickerMap, delayedQuotes]
  );

  const summary = React.useMemo(() => computePortfolioSummary(portfolioEntries, getQuote), [portfolioEntries, getQuote]);

  const openSymbols = React.useMemo(
    () => Array.from(new Set(summary.openLots.map((p) => stripSymbolWorkspaceTag(p.symbol).toUpperCase()))).slice(0, 10),
    [summary.openLots]
  );

  const { data: benchmarkSeries = [], isFetching: benchLoading } = useQuery({
    queryKey: ["portfolio-benchmarks", openSymbols.join(","), summary.openLots.length],
    staleTime: 10 * 60_000,
    queryFn: async (): Promise<BenchmarkSeries[]> => {
      const closesBySymbol = new Map<string, number[]>();
      const targets = Array.from(new Set([...openSymbols, ...BENCHMARKS.map((b) => b.symbol)]));
      await Promise.all(
        targets.map(async (sym) => {
          try {
            const { klines } = await fetchUnifiedKlines(sym, "1d", 31);
            const closes = klines.slice(-31).map((k) => k.close).filter((v) => Number.isFinite(v) && v > 0);
            if (closes.length >= 2) closesBySymbol.set(sym, closes);
          } catch {
            // Skip unavailable series silently
          }
        })
      );

      const toPct = (arr: number[]) => arr.map((v) => ((v - arr[0]) / arr[0]) * 100);
      const out: BenchmarkSeries[] = [];

      // Portfolio curve: current open lot quantities replayed over last 30 daily closes
      const qtyBySym = new Map<string, number>();
      for (const lot of summary.openLots) {
        const k = stripSymbolWorkspaceTag(lot.symbol).toUpperCase();
        qtyBySym.set(k, (qtyBySym.get(k) ?? 0) + lot.qty);
      }
      const usable = openSymbols.filter((s) => closesBySymbol.has(s));
      if (usable.length > 0) {
        const len = Math.min(...usable.map((s) => (closesBySymbol.get(s) as number[]).length));
        const values: number[] = [];
        for (let i = 0; i < len; i++) {
          let v = 0;
          for (const s of usable) {
            const arr = closesBySymbol.get(s) as number[];
            v += (qtyBySym.get(s) ?? 0) * arr[arr.length - len + i];
          }
          values.push(v);
        }
        if (values[0] > 0) out.push({ label: "Portfolio", color: "#2962ff", points: toPct(values) });
      }

      for (const b of BENCHMARKS) {
        const arr = closesBySymbol.get(b.symbol);
        if (arr) out.push({ label: b.label, color: b.color, points: toPct(arr) });
      }
      return out;
    },
  });

  const submitLot = (e: React.FormEvent) => {
    e.preventDefault();
    const qty = Number(form.qty);
    const buyPrice = Number(form.buy);
    const fee = form.fee ? Number(form.fee) : undefined;
    if (!form.symbol.trim() || !(qty > 0) || !(buyPrice > 0)) return;
    addPortfolioEntry({
      symbol: form.symbol,
      qty,
      buyPrice,
      fee: fee !== undefined && Number.isFinite(fee) && fee >= 0 ? fee : undefined,
      boughtAt: form.date ? new Date(form.date).toISOString() : undefined,
      note: form.note || undefined,
    });
    setForm({ symbol: "", qty: "", buy: "", fee: "", date: "", note: "" });
  };

  const exportCsv = () => {
    const csv = formatPortfolioCsv(portfolioEntries, getQuote);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `mersadx-portfolio-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const onImportFile = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    const rows = parsePortfolioCsv(text);
    const n = importPortfolioEntries(rows);
    setImportMsg(n > 0 ? tx(`تم استيراد ${n} صفقة`, `Imported ${n} lots`) : tx("لم يتم العثور على صفوف صالحة", "No valid rows found"));
    if (fileRef.current) fileRef.current.value = "";
  };

  const openChart = (sym: string) => {
    setSymbol(stripSymbolWorkspaceTag(sym));
    router.push(`/chart?symbol=${encodeURIComponent(stripSymbolWorkspaceTag(sym))}`);
  };

  const rows: PortfolioEntry[] = tab === "open" ? summary.openLots : summary.closedLots;
  const slices = allocMode === "asset" ? summary.assetAllocation : summary.sectorAllocation;

  const statCards: Array<{ label: string; value: string; cls?: string; sub?: string }> = [
    { label: tx("القيمة الإجمالية", "Total Value"), value: fmtUsd(summary.totalValue) },
    {
      label: tx("أرباح غير محققة", "Unrealized PnL"),
      value: fmtUsd(summary.unrealizedPnl),
      cls: pnlCls(summary.unrealizedPnl),
      sub: formatSignedPercent(summary.unrealizedPnlPct),
    },
    { label: tx("أرباح محققة", "Realized PnL"), value: fmtUsd(summary.realizedPnl), cls: pnlCls(summary.realizedPnl) },
    { label: tx("أرباح اليوم", "Today's PnL"), value: fmtUsd(summary.todaysPnl), cls: pnlCls(summary.todaysPnl) },
    { label: tx("الرسوم المدفوعة", "Fees Paid"), value: fmtUsd(summary.totalFees) },
  ];

  return (
    <div className="flex min-h-dvh flex-col overflow-x-clip bg-bg text-text">
      <MarketingNav activePath="/portfolio" />
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 py-6 pb-24 md:pb-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold">{tx("المحفظة الاحترافية", "Portfolio Pro")}</h1>
            <p className="text-xs text-muted">
              {tx(
                "تتبع الصفقات المفتوحة والمغلقة مع أسعار حية ومقارنة بالمؤشرات المرجعية.",
                "Track open & closed lots with live quotes and benchmark comparison."
              )}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => void onImportFile(e.target.files?.[0])}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs hover:bg-surface"
            >
              <Upload size={14} /> {tx("استيراد CSV", "Import CSV")}
            </button>
            <button
              type="button"
              onClick={exportCsv}
              disabled={portfolioEntries.length === 0}
              className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs hover:bg-surface disabled:opacity-50"
            >
              <Download size={14} /> {tx("تصدير CSV", "Export CSV")}
            </button>
          </div>
        </div>
        {importMsg && <div className="text-xs text-muted">{importMsg}</div>}

        <section className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          {statCards.map((c) => (
            <div key={c.label} className="rounded-lg border border-border bg-surface/50 p-3">
              <div className="text-xs text-muted">{c.label}</div>
              <div dir="ltr" className={`mt-1 text-lg font-semibold font-mono ${c.cls ?? ""}`}>
                {c.value}
              </div>
              {c.sub && (
                <div dir="ltr" className={`text-xs font-mono ${c.cls ?? ""}`}>
                  {c.sub}
                </div>
              )}
            </div>
          ))}
        </section>

        <section className="grid gap-4 lg:grid-cols-3">
          <div className="rounded-lg border border-border bg-surface/50 p-4">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold">{tx("توزيع الأصول", "Allocation")}</h2>
              <div className="flex gap-1">
                {(["asset", "sector"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setAllocMode(m)}
                    className={`rounded px-2 py-0.5 text-xs ${allocMode === m ? "bg-primary text-white" : "text-muted hover:text-text"}`}
                  >
                    {m === "asset" ? tx("الأصل", "Asset") : tx("القطاع", "Sector")}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-col items-center gap-3">
              <AllocationDonut slices={slices} />
              <ul className="w-full space-y-1.5">
                {slices.slice(0, 8).map((s) => (
                  <li key={s.label} className="text-xs">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5">
                        <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} />
                        {s.label}
                      </span>
                      <span dir="ltr" className="font-mono">{s.sharePct.toFixed(1)}%</span>
                    </div>
                    <div className="mt-0.5 h-1 rounded bg-border/50">
                      <div className="h-1 rounded" style={{ width: `${Math.min(100, s.sharePct)}%`, background: s.color }} />
                    </div>
                  </li>
                ))}
                {slices.length === 0 && (
                  <li className="text-xs text-muted text-center">{tx("لا توجد مراكز مفتوحة", "No open positions")}</li>
                )}
              </ul>
            </div>
          </div>

          <div className="rounded-lg border border-border bg-surface/50 p-4 lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <h2 className="text-sm font-semibold flex items-center gap-1.5">
                <LineChart size={16} /> {tx("الأداء مقابل المؤشرات (30 يوم)", "Performance vs Benchmarks (30D)")}
              </h2>
              <div className="flex flex-wrap gap-3 text-xs">
                {benchmarkSeries.map((s) => {
                  const last = s.points[s.points.length - 1] ?? 0;
                  return (
                    <span key={s.label} className="flex items-center gap-1">
                      <span className="inline-block h-2 w-3 rounded-sm" style={{ background: s.color }} />
                      {s.label}
                      <span dir="ltr" className={`font-mono ${pnlCls(last)}`}>{formatSignedPercent(last)}</span>
                    </span>
                  );
                })}
              </div>
            </div>
            {benchLoading && benchmarkSeries.length === 0 ? (
              <div className="h-[220px] animate-pulse rounded bg-border/30" />
            ) : (
              <BenchmarkChart series={benchmarkSeries} />
            )}
            <p className="mt-1 text-xs text-muted">
              {tx(
                "منحنى المحفظة يعيد تشغيل الكميات المفتوحة الحالية على آخر 30 إغلاق يومي.",
                "Portfolio curve replays current open quantities over the last 30 daily closes."
              )}
            </p>
          </div>
        </section>

        <section className="rounded-lg border border-border bg-surface/50 p-4">
          <h2 className="text-sm font-semibold mb-3 flex items-center gap-1.5">
            <Plus size={16} /> {tx("إضافة صفقة", "Add Lot")}
          </h2>
          <form onSubmit={submitLot} className="grid grid-cols-2 md:grid-cols-7 gap-2 text-xs">
            <input
              value={form.symbol}
              onChange={(e) => setForm((f) => ({ ...f, symbol: e.target.value }))}
              placeholder={tx("الرمز (BTCUSDT)", "Symbol (BTCUSDT)")}
              className="rounded border border-border bg-bg px-2 py-1.5"
              dir="ltr"
              required
            />
            <input
              value={form.qty}
              onChange={(e) => setForm((f) => ({ ...f, qty: e.target.value }))}
              placeholder={tx("الكمية", "Qty")}
              type="number"
              step="any"
              min="0"
              className="rounded border border-border bg-bg px-2 py-1.5"
              dir="ltr"
              required
            />
            <input
              value={form.buy}
              onChange={(e) => setForm((f) => ({ ...f, buy: e.target.value }))}
              placeholder={tx("سعر الشراء", "Buy price")}
              type="number"
              step="any"
              min="0"
              className="rounded border border-border bg-bg px-2 py-1.5"
              dir="ltr"
              required
            />
            <input
              value={form.fee}
              onChange={(e) => setForm((f) => ({ ...f, fee: e.target.value }))}
              placeholder={tx("الرسوم ($)", "Fee ($)")}
              type="number"
              step="any"
              min="0"
              className="rounded border border-border bg-bg px-2 py-1.5"
              dir="ltr"
            />
            <input
              value={form.date}
              onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
              type="date"
              className="rounded border border-border bg-bg px-2 py-1.5"
              dir="ltr"
              aria-label={tx("تاريخ الشراء", "Buy date")}
            />
            <input
              value={form.note}
              onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))}
              placeholder={tx("ملاحظة", "Note")}
              maxLength={200}
              className="rounded border border-border bg-bg px-2 py-1.5"
            />
            <button type="submit" className="rounded bg-primary px-3 py-1.5 font-semibold text-white hover:opacity-90">
              {tx("إضافة", "Add")}
            </button>
          </form>
        </section>

        <section className="rounded-lg border border-border bg-surface/50">
          <div className="flex items-center gap-2 border-b border-border px-4 py-2">
            {(["open", "closed"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={`rounded px-3 py-1 text-xs font-semibold ${tab === t ? "bg-primary/15 text-primary" : "text-muted hover:text-text"}`}
              >
                {t === "open"
                  ? `${tx("مفتوحة", "Open")} (${summary.openLots.length})`
                  : `${tx("مغلقة", "Closed")} (${summary.closedLots.length})`}
              </button>
            ))}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="text-muted">
                <tr className="border-b border-border/60">
                  <th className="p-2 text-start">{tx("الرمز", "Symbol")}</th>
                  <th className="p-2 text-end">{tx("الكمية", "Qty")}</th>
                  <th className="p-2 text-end">{tx("الشراء", "Buy")}</th>
                  <th className="p-2 text-end">{tab === "open" ? tx("الحالي", "Current") : tx("البيع", "Sell")}</th>
                  <th className="p-2 text-end">{tx("الرسوم", "Fee")}</th>
                  <th className="p-2 text-end">{tx("الربح/الخسارة", "PnL")}</th>
                  <th className="p-2 text-start">{tx("التاريخ", "Date")}</th>
                  <th className="p-2 text-start">{tx("ملاحظة", "Note")}</th>
                  <th className="p-2 text-end">{tx("إجراءات", "Actions")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => {
                  const q = getQuote(p.symbol);
                  const fee = p.fee ?? 0;
                  const exit = tab === "open" ? q?.price ?? p.buyPrice : (p.sellPrice as number);
                  const pnl = (exit - p.buyPrice) * p.qty - fee;
                  const cost = p.buyPrice * p.qty + fee;
                  const pnlPct = cost > 0 ? (pnl / cost) * 100 : 0;
                  const dateStr = (tab === "open" ? p.boughtAt : p.closedAt)?.slice(0, 10) ?? "—";
                  return (
                    <tr key={p.id} className="border-b border-border/40 hover:bg-surface">
                      <td className="p-2">
                        <button type="button" onClick={() => openChart(p.symbol)} className="flex items-center gap-1.5 font-semibold hover:text-primary">
                          <AssetIcon symbol={stripSymbolWorkspaceTag(p.symbol)} size={18} />
                          <span dir="ltr">{stripSymbolWorkspaceTag(p.symbol)}</span>
                        </button>
                      </td>
                      <td dir="ltr" className="p-2 text-end font-mono">{p.qty}</td>
                      <td dir="ltr" className="p-2 text-end font-mono">{formatAssetPrice(p.buyPrice, p.symbol)}</td>
                      <td dir="ltr" className="p-2 text-end font-mono">
                        {tab === "open" && !q ? <span className="text-muted">—</span> : formatAssetPrice(exit, p.symbol)}
                      </td>
                      <td dir="ltr" className="p-2 text-end font-mono">{fee > 0 ? fmtUsd(fee) : "—"}</td>
                      <td dir="ltr" className={`p-2 text-end font-mono ${pnlCls(pnl)}`}>
                        {fmtUsd(pnl)} <span className="opacity-80">({formatSignedPercent(pnlPct)})</span>
                      </td>
                      <td dir="ltr" className="p-2 font-mono text-muted">{dateStr}</td>
                      <td className="p-2 max-w-[180px] truncate text-muted" title={p.note ?? ""}>{p.note ?? "—"}</td>
                      <td className="p-2">
                        <div className="flex items-center justify-end gap-1.5">
                          {tab === "open" && (
                            <>
                              <input
                                value={closeDraft[p.id] ?? ""}
                                onChange={(e) => setCloseDraft((d) => ({ ...d, [p.id]: e.target.value }))}
                                placeholder={q ? String(Number(q.price.toPrecision(8))) : tx("سعر البيع", "Sell price")}
                                type="number"
                                step="any"
                                min="0"
                                dir="ltr"
                                className="w-24 rounded border border-border bg-bg px-1.5 py-1"
                                aria-label={tx("سعر البيع", "Sell price")}
                              />
                              <button
                                type="button"
                                title={tx("إغلاق الصفقة", "Close Lot")}
                                onClick={() => {
                                  const raw = closeDraft[p.id];
                                  const px = raw ? Number(raw) : q?.price ?? NaN;
                                  if (Number.isFinite(px) && px > 0) {
                                    closePortfolioEntry(p.id, px);
                                    setCloseDraft((d) => {
                                      const next = { ...d };
                                      delete next[p.id];
                                      return next;
                                    });
                                  }
                                }}
                                className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 hover:bg-success/15 hover:text-success"
                              >
                                <CheckCircle2 size={14} /> {tx("إغلاق", "Close")}
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            title={tx("حذف", "Delete")}
                            onClick={() => removePortfolioEntry(p.id)}
                            className="rounded p-1 text-muted hover:bg-danger/15 hover:text-danger"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={9} className="p-6 text-center text-muted">
                      {tab === "open"
                        ? tx("لا توجد صفقات مفتوحة بعد. أضف صفقة أو استورد ملف CSV.", "No open lots yet. Add one or import a CSV.")
                        : tx("لا توجد صفقات مغلقة.", "No closed lots.")}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <p className="text-xs text-muted">
          {tx("تنسيق CSV المدعوم: ", "Supported CSV columns: ")}
          <code dir="ltr" className="font-mono">Symbol,Qty,BuyPrice,Fee,SellPrice,BoughtAt,ClosedAt,Note</code>{" "}
          <Link href="/chart" className="text-primary hover:underline">
            {tx("افتح الرسم البياني", "Open chart")}
          </Link>
        </p>
      </main>
      <MarketingFooter />
      <MobileNav />
    </div>
  );
}
