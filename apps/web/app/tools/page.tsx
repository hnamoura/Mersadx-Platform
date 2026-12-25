"use client";

import * as React from "react";
import {
  Calculator,
  Scale,
  Crosshair,
  TrendingUp,
  Coins,
  TrendingDown,
  ShieldAlert,
  Percent,
  DollarSign,
  Copy,
  Check,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { MarketingNav } from "@/components/layout/MarketingNav";
import { MobileNav } from "@/components/layout/MobileNav";
import { GlobalSessionsClock } from "@/components/tools/GlobalSessionsClock";
import { useLocale } from "@/lib/locale";
import {
  calculatePositionSize,
  calculateRiskReward,
  calculatePivotPoints,
  calculateCompoundGrowth,
  calculatePipValue,
  calculateDrawdownRecovery,
  calculateRiskOfRuin,
  calculateStandaloneMargin,
  calculateStandalonePnl,
  type SupportedPivotMethod,
  type PipPairType,
} from "@/lib/tools-calculators";

type ToolTabId =
  | "position"
  | "rr"
  | "pivots"
  | "compound"
  | "pip"
  | "drawdown"
  | "ruin"
  | "margin"
  | "pnl";

function fmtNum(val: number, maxDecimals = 2): string {
  if (!Number.isFinite(val)) return "—";
  return val.toLocaleString("en-US", {
    minimumFractionDigits: Math.min(2, maxDecimals),
    maximumFractionDigits: maxDecimals,
  });
}

function fmtCurrency(val: number): string {
  if (!Number.isFinite(val)) return "—";
  return `$${val.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function ToolsHubPage() {
  const { tx, dir } = useLocale();
  const [activeTab, setActiveTab] = React.useState<ToolTabId>("position");

  // Position Size state
  const [psSide, setPsSide] = React.useState<"buy" | "sell">("buy");
  const [psBalance, setPsBalance] = React.useState("10000");
  const [psRiskPct, setPsRiskPct] = React.useState("1");
  const [psEntry, setPsEntry] = React.useState("100");
  const [psSl, setPsSl] = React.useState("95");
  const [psTp, setPsTp] = React.useState("115");
  const [psLeverage, setPsLeverage] = React.useState("1");

  // Risk-to-Reward state
  const [rrSide, setRrSide] = React.useState<"long" | "short">("long");
  const [rrEntry, setRrEntry] = React.useState("100");
  const [rrSl, setRrSl] = React.useState("95");
  const [rrTp, setRrTp] = React.useState("110");
  const [rrWinRate, setRrWinRate] = React.useState("45");

  // Pivot Points state
  const [pvMethod, setPvMethod] = React.useState<SupportedPivotMethod>("classic");
  const [pvHigh, setPvHigh] = React.useState("105");
  const [pvLow, setPvLow] = React.useState("95");
  const [pvClose, setPvClose] = React.useState("101");
  const [pvCopied, setPvCopied] = React.useState(false);

  // Compound Growth state
  const [cgStart, setCgStart] = React.useState("5000");
  const [cgRate, setCgRate] = React.useState("2");
  const [cgPeriods, setCgPeriods] = React.useState("30");
  const [cgUnit, setCgUnit] = React.useState<"trades" | "days" | "weeks" | "months">("trades");
  const [cgContrib, setCgContrib] = React.useState("0");
  const [cgShowSchedule, setCgShowSchedule] = React.useState(false);

  // Pip Value state
  const [pipPairType, setPipPairType] = React.useState<PipPairType>("fx_major");
  const [pipLotSize, setPipLotSize] = React.useState("1");
  const [pipContractSize, setPipContractSize] = React.useState("");
  const [pipSizeInput, setPipSizeInput] = React.useState("");
  const [pipPrice, setPipPrice] = React.useState("1.0850");
  const [pipQuoteRate, setPipQuoteRate] = React.useState("");

  // Drawdown Recovery state
  const [ddPct, setDdPct] = React.useState("20");
  const [ddBalance, setDdBalance] = React.useState("10000");
  const [ddMonthlyReturn, setDdMonthlyReturn] = React.useState("5");

  // Risk of Ruin state
  const [rorWinRate, setRorWinRate] = React.useState("50");
  const [rorAvgWin, setRorAvgWin] = React.useState("2");
  const [rorAvgLoss, setRorAvgLoss] = React.useState("1");
  const [rorRiskPct, setRorRiskPct] = React.useState("2");
  const [rorThreshold, setRorThreshold] = React.useState("50");

  // Standalone Margin state
  const [mgPrice, setMgPrice] = React.useState("95000");
  const [mgQty, setMgQty] = React.useState("0.5");
  const [mgLeverage, setMgLeverage] = React.useState("10");
  const [mgMultiplier, setMgMultiplier] = React.useState("1");
  const [mgBalance, setMgBalance] = React.useState("10000");

  // Standalone PnL state
  const [pnlSide, setPnlSide] = React.useState<"long" | "short">("long");
  const [pnlEntry, setPnlEntry] = React.useState("95000");
  const [pnlExit, setPnlExit] = React.useState("98500");
  const [pnlQty, setPnlQty] = React.useState("0.2");
  const [pnlFeePct, setPnlFeePct] = React.useState("0.05");
  const [pnlLeverage, setPnlLeverage] = React.useState("5");

  const psResult = React.useMemo(
    () =>
      calculatePositionSize({
        balance: Number(psBalance),
        riskPct: Number(psRiskPct),
        entryPrice: Number(psEntry),
        stopLoss: Number(psSl),
        takeProfit: psTp.trim() ? Number(psTp) : undefined,
        side: psSide,
        leverage: Number(psLeverage) || 1,
      }),
    [psBalance, psRiskPct, psEntry, psSl, psTp, psSide, psLeverage]
  );

  const rrResult = React.useMemo(
    () =>
      calculateRiskReward({
        side: rrSide,
        entry: Number(rrEntry),
        stopLoss: Number(rrSl),
        takeProfit: Number(rrTp),
        winRatePct: rrWinRate.trim() ? Number(rrWinRate) : undefined,
      }),
    [rrSide, rrEntry, rrSl, rrTp, rrWinRate]
  );

  const pvResult = React.useMemo(
    () =>
      calculatePivotPoints({
        high: Number(pvHigh),
        low: Number(pvLow),
        close: Number(pvClose),
        method: pvMethod,
      }),
    [pvHigh, pvLow, pvClose, pvMethod]
  );

  const cgResult = React.useMemo(
    () =>
      calculateCompoundGrowth({
        startingCapital: Number(cgStart),
        ratePerPeriodPct: Number(cgRate),
        periods: Number(cgPeriods),
        contributionPerPeriod: cgContrib.trim() ? Number(cgContrib) : 0,
      }),
    [cgStart, cgRate, cgPeriods, cgContrib]
  );

  const pipResult = React.useMemo(
    () =>
      calculatePipValue({
        pairType: pipPairType,
        lotSize: Number(pipLotSize),
        contractSize: pipContractSize.trim() ? Number(pipContractSize) : undefined,
        pipSize: pipSizeInput.trim() ? Number(pipSizeInput) : undefined,
        price: Number(pipPrice),
        quoteToAccountRate: pipQuoteRate.trim() ? Number(pipQuoteRate) : undefined,
      }),
    [pipPairType, pipLotSize, pipContractSize, pipSizeInput, pipPrice, pipQuoteRate]
  );

  const ddResult = React.useMemo(
    () =>
      calculateDrawdownRecovery({
        drawdownPct: Number(ddPct),
        balance: ddBalance.trim() ? Number(ddBalance) : 0,
        avgMonthlyReturnPct: ddMonthlyReturn.trim() ? Number(ddMonthlyReturn) : undefined,
      }),
    [ddPct, ddBalance, ddMonthlyReturn]
  );

  const rorResult = React.useMemo(
    () =>
      calculateRiskOfRuin({
        winRatePct: Number(rorWinRate),
        avgWinR: Number(rorAvgWin),
        avgLossR: Number(rorAvgLoss),
        riskPerTradePct: Number(rorRiskPct),
        drawdownThresholdPct: rorThreshold.trim() ? Number(rorThreshold) : 50,
      }),
    [rorWinRate, rorAvgWin, rorAvgLoss, rorRiskPct, rorThreshold]
  );

  const mgResult = React.useMemo(
    () =>
      calculateStandaloneMargin({
        price: Number(mgPrice),
        qty: Number(mgQty),
        leverage: Number(mgLeverage),
        contractMultiplier: mgMultiplier.trim() ? Number(mgMultiplier) : 1,
        availableBalance: mgBalance.trim() ? Number(mgBalance) : undefined,
      }),
    [mgPrice, mgQty, mgLeverage, mgMultiplier, mgBalance]
  );

  const pnlResult = React.useMemo(
    () =>
      calculateStandalonePnl({
        side: pnlSide,
        entryPrice: Number(pnlEntry),
        exitPrice: Number(pnlExit),
        qty: Number(pnlQty),
        feePct: pnlFeePct.trim() ? Number(pnlFeePct) : 0,
        leverage: pnlLeverage.trim() ? Number(pnlLeverage) : 1,
      }),
    [pnlSide, pnlEntry, pnlExit, pnlQty, pnlFeePct, pnlLeverage]
  );

  const handleCopyPivots = async () => {
    if (!pvResult.valid) return;
    const text = pvResult.rows
      .map((r) => `${r.label}: ${fmtNum(r.price, 4)}`)
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setPvCopied(true);
      window.setTimeout(() => setPvCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const TABS: Array<{ id: ToolTabId; icon: React.ElementType; ar: string; en: string }> = [
    { id: "position", icon: Calculator, ar: "حجم المركز", en: "Position Size" },
    { id: "rr", icon: Scale, ar: "العائد للمخاطرة", en: "Risk / Reward" },
    { id: "pivots", icon: Crosshair, ar: "نقاط البيفوت", en: "Pivot Points" },
    { id: "compound", icon: TrendingUp, ar: "النمو المركب", en: "Compound Growth" },
    { id: "pip", icon: Coins, ar: "قيمة النقطة", en: "Pip Value" },
    { id: "drawdown", icon: TrendingDown, ar: "تعويض التراجع", en: "Drawdown Recovery" },
    { id: "ruin", icon: ShieldAlert, ar: "خطر الإفلاس", en: "Risk of Ruin" },
    { id: "margin", icon: Percent, ar: "الهامش", en: "Margin" },
    { id: "pnl", icon: DollarSign, ar: "الربح والخسارة", en: "Profit / Loss" },
  ];

  // SVG path for compound growth curve
  const cgPathData = React.useMemo(() => {
    const pts = [Number(cgStart) || 0, ...cgResult.rows.map((r) => r.endBalance)];
    if (pts.length < 2) return "";
    const min = Math.min(...pts);
    const max = Math.max(...pts);
    const span = Math.max(1e-6, max - min);
    const w = 520;
    const h = 110;
    return pts
      .map((v, i) => {
        const x = (i / (pts.length - 1)) * w;
        const y = h - ((v - min) / span) * (h - 12) - 6;
        return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
  }, [cgStart, cgResult.rows]);

  const inputCls = "w-full rounded-lg glass-input px-3 py-2 text-sm font-mono tabular-nums outline-none";

  return (
    <div dir={dir} className="min-h-screen glass-app-bg text-text flex flex-col selection:bg-accent/30">
      <MarketingNav activePath="/tools" />

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8 pb-20 space-y-6 flex-1 w-full">
        {/* Hero header */}
        <header className="rounded-2xl glass-panel p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full glass-chip-active text-[11px] font-medium">
              <Calculator className="w-3.5 h-3.5" />
              <span>{tx("أدوات تداول مجانية · 100% داخل المتصفح", "Free Trader Utilities · 100% Client-Side")}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text">
              {tx("مركز حاسبات التداول وساعة الجلسات", "Trading Calculators Hub & Sessions Clock")}
            </h1>
            <p className="text-xs sm:text-sm text-muted max-w-2xl">
              {tx(
                "مجموعة كاملة من 9 حاسبات تداول (حجم الصفقة، العائد للمخاطرة، البيفوت، النمو المركب، قيمة النقطة، تعويض التراجع، خطر الإفلاس، الهامش، والربح والخسارة) مع ساعة الجلسات العالمية الحية.",
                "Complete 10/10 suite of 9 client-side trading calculators plus a live 24-hour global sessions clock."
              )}
            </p>
          </div>
        </header>

        {/* Live Global Sessions Clock */}
        <GlobalSessionsClock />

        {/* Calculator Tabs */}
        <section className="space-y-4">
          <div
            role="tablist"
            aria-label={tx("حاسبات التداول", "Trading Calculators")}
            className="flex flex-wrap gap-2"
          >
            {TABS.map((t) => {
              const Icon = t.icon;
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(t.id)}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium transition-colors ${
                    active ? "glass-chip-active" : "glass-chip hover:text-text"
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{tx(t.ar, t.en)}</span>
                </button>
              );
            })}
          </div>

          {/* Position Size Calculator */}
          {activeTab === "position" && (
            <div data-testid="calc-position-panel" className="rounded-2xl glass-panel p-5 grid grid-cols-1 lg:grid-cols-[1.1fr_0.9fr] gap-5">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-bold">{tx("حاسبة حجم المركز والمخاطرة", "Position Size Calculator")}</h2>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => setPsSide("buy")}
                      className={`px-3 py-1 rounded-md text-xs font-semibold ${
                        psSide === "buy" ? "bg-up/20 border border-up/40 text-up" : "glass-chip"
                      }`}
                    >
                      {tx("شراء (Long)", "Long")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPsSide("sell")}
                      className={`px-3 py-1 rounded-md text-xs font-semibold ${
                        psSide === "sell" ? "bg-down/20 border border-down/40 text-down" : "glass-chip"
                      }`}
                    >
                      {tx("بيع (Short)", "Short")}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <label className="space-y-1">
                    <span className="text-muted block">{tx("رصيد الحساب ($)", "Account Balance ($)")}</span>
                    <input dir="ltr" type="number" min="0" step="any" value={psBalance} onChange={(e) => setPsBalance(e.target.value)} className={inputCls} />
                  </label>
                  <label className="space-y-1">
                    <span className="text-muted block">{tx("نسبة المخاطرة (%)", "Risk (%)")}</span>
                    <input dir="ltr" type="number" min="0.05" max="25" step="0.1" value={psRiskPct} onChange={(e) => setPsRiskPct(e.target.value)} className={inputCls} />
                  </label>
                  <label className="space-y-1">
                    <span className="text-muted block">{tx("سعر الدخول", "Entry Price")}</span>
                    <input dir="ltr" type="number" min="0" step="any" value={psEntry} onChange={(e) => setPsEntry(e.target.value)} className={inputCls} />
                  </label>
                  <label className="space-y-1">
                    <span className="text-muted block">{tx("وقف الخسارة (SL)", "Stop Loss (SL)")}</span>
                    <input dir="ltr" type="number" min="0" step="any" value={psSl} onChange={(e) => setPsSl(e.target.value)} className={inputCls} />
                  </label>
                  <label className="space-y-1">
                    <span className="text-muted block">{tx("جني الأرباح (اختياري)", "Take Profit (Optional)")}</span>
                    <input dir="ltr" type="number" min="0" step="any" value={psTp} onChange={(e) => setPsTp(e.target.value)} className={inputCls} />
                  </label>
                  <label className="space-y-1">
                    <span className="text-muted block">{tx("الرافعة المالية (1–20x)", "Leverage (1–20x)")}</span>
                    <input dir="ltr" type="number" min="1" max="20" step="1" value={psLeverage} onChange={(e) => setPsLeverage(e.target.value)} className={inputCls} />
                  </label>
                </div>
              </div>

              <div className="rounded-xl glass-surface p-4 space-y-3 flex flex-col justify-center">
                {!psResult.valid ? (
                  <p className="text-xs text-down text-center py-6">
                    {tx(
                      "تحقق من القيم: يجب أن يكون وقف الخسارة أقل من الدخول للشراء وأعلى منه للبيع.",
                      "Invalid setup: Stop loss must be below entry for Long and above entry for Short."
                    )}
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    <MetricCard label={tx("حجم المركز (وحدات)", "Position Size (Units)")} value={fmtNum(psResult.qty, 4)} highlight />
                    <MetricCard label={tx("قيمة الصفقة", "Notional Value")} value={fmtCurrency(psResult.orderValue)} />
                    <MetricCard label={tx("مبلغ المخاطرة", "Dollar Risk")} value={fmtCurrency(psResult.riskDollars)} tone="down" />
                    <MetricCard label={tx("المخاطرة الفعلية", "Effective Risk %")} value={`${fmtNum(psResult.riskPct, 2)}%`} />
                    <MetricCard label={tx("الهامش المطلوب", "Required Margin")} value={fmtCurrency(psResult.requiredMargin)} />
                    <MetricCard
                      label={tx("الربح المتوقع / R:R", "Expected Profit / R:R")}
                      value={psResult.rr > 0 ? `${fmtCurrency(psResult.expectedProfit)} (1 : ${fmtNum(psResult.rr, 2)})` : "—"}
                      tone="up"
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Risk-to-Reward Calculator */}
          {activeTab === "rr" && (
            <div data-testid="calc-rr-panel" className="rounded-2xl glass-panel p-5 grid grid-cols-1 lg:grid-cols-[1.1fr_0.9fr] gap-5">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-bold">{tx("حاسبة العائد إلى المخاطرة", "Risk-to-Reward Calculator")}</h2>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => setRrSide("long")}
                      className={`px-3 py-1 rounded-md text-xs font-semibold ${
                        rrSide === "long" ? "bg-up/20 border border-up/40 text-up" : "glass-chip"
                      }`}
                    >
                      {tx("شراء (Long)", "Long")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setRrSide("short")}
                      className={`px-3 py-1 rounded-md text-xs font-semibold ${
                        rrSide === "short" ? "bg-down/20 border border-down/40 text-down" : "glass-chip"
                      }`}
                    >
                      {tx("بيع (Short)", "Short")}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <label className="space-y-1">
                    <span className="text-muted block">{tx("سعر الدخول", "Entry Price")}</span>
                    <input dir="ltr" type="number" min="0" step="any" value={rrEntry} onChange={(e) => setRrEntry(e.target.value)} className={inputCls} />
                  </label>
                  <label className="space-y-1">
                    <span className="text-muted block">{tx("وقف الخسارة (SL)", "Stop Loss (SL)")}</span>
                    <input dir="ltr" type="number" min="0" step="any" value={rrSl} onChange={(e) => setRrSl(e.target.value)} className={inputCls} />
                  </label>
                  <label className="space-y-1">
                    <span className="text-muted block">{tx("الهدف (TP)", "Take Profit (TP)")}</span>
                    <input dir="ltr" type="number" min="0" step="any" value={rrTp} onChange={(e) => setRrTp(e.target.value)} className={inputCls} />
                  </label>
                  <label className="space-y-1">
                    <span className="text-muted block">{tx("نسبة الفوز المتوقعة (%)", "Expected Win Rate (%)")}</span>
                    <input dir="ltr" type="number" min="0" max="100" step="1" value={rrWinRate} onChange={(e) => setRrWinRate(e.target.value)} className={inputCls} />
                  </label>
                </div>
              </div>

              <div className="rounded-xl glass-surface p-4 flex flex-col justify-center">
                {!rrResult.valid ? (
                  <p className="text-xs text-down text-center py-6">
                    {tx(
                      "تحقق من ترتيب أسعار الدخول والوقف والهدف حسب اتجاه الصفقة.",
                      "Check that Stop Loss and Take Profit sit on valid sides of Entry."
                    )}
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    <MetricCard label={tx("نسبة العائد للمخاطرة", "R:R Ratio")} value={`1 : ${fmtNum(rrResult.rr, 2)}`} highlight />
                    <MetricCard label={tx("نسبة التعادل المطلوبة", "Break-even Win Rate")} value={`${fmtNum(rrResult.breakevenWinRatePct, 2)}%`} />
                    <MetricCard label={tx("مسافة المخاطرة", "Risk Distance")} value={`${fmtNum(rrResult.riskAmount, 4)} (${fmtNum(rrResult.riskPct, 2)}%)`} tone="down" />
                    <MetricCard label={tx("مسافة الهدف", "Reward Distance")} value={`${fmtNum(rrResult.rewardAmount, 4)} (${fmtNum(rrResult.rewardPct, 2)}%)`} tone="up" />
                    <div className="col-span-2">
                      <MetricCard
                        label={tx("القيمة المتوقعة لكل صفقة (Expectancy)", "Expected Value per Trade (EV)")}
                        value={rrResult.expectancyR !== null ? `${rrResult.expectancyR >= 0 ? "+" : ""}${fmtNum(rrResult.expectancyR, 2)} R` : "—"}
                        tone={rrResult.expectancyR !== null ? (rrResult.expectancyR >= 0 ? "up" : "down") : undefined}
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Pivot Points Calculator */}
          {activeTab === "pivots" && (
            <div data-testid="calc-pivots-panel" className="rounded-2xl glass-panel p-5 grid grid-cols-1 lg:grid-cols-[0.9fr_1.1fr] gap-5">
              <div className="space-y-4">
                <h2 className="text-base font-bold">{tx("حاسبة نقاط البيفوت", "Pivot Points Calculator")}</h2>

                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { id: "classic", ar: "قياسي", en: "Standard" },
                      { id: "fibonacci", ar: "فيبوناتشي", en: "Fibonacci" },
                      { id: "camarilla", ar: "كاماريلا", en: "Camarilla" },
                      { id: "woodie", ar: "وودي", en: "Woodie" },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setPvMethod(m.id)}
                      className={`px-3 py-1 rounded-md text-xs font-medium ${
                        pvMethod === m.id ? "glass-chip-active" : "glass-chip"
                      }`}
                    >
                      {tx(m.ar, m.en)}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <label className="space-y-1">
                    <span className="text-muted block">{tx("أعلى سعر سابق (H)", "Prev High (H)")}</span>
                    <input dir="ltr" type="number" min="0" step="any" value={pvHigh} onChange={(e) => setPvHigh(e.target.value)} className={inputCls} />
                  </label>
                  <label className="space-y-1">
                    <span className="text-muted block">{tx("أدنى سعر سابق (L)", "Prev Low (L)")}</span>
                    <input dir="ltr" type="number" min="0" step="any" value={pvLow} onChange={(e) => setPvLow(e.target.value)} className={inputCls} />
                  </label>
                  <label className="space-y-1">
                    <span className="text-muted block">{tx("الإغلاق السابق (C)", "Prev Close (C)")}</span>
                    <input dir="ltr" type="number" min="0" step="any" value={pvClose} onChange={(e) => setPvClose(e.target.value)} className={inputCls} />
                  </label>
                </div>

                <button
                  type="button"
                  onClick={() => void handleCopyPivots()}
                  disabled={!pvResult.valid}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg glass-chip hover:text-text text-xs font-medium disabled:opacity-40"
                >
                  {pvCopied ? <Check className="w-3.5 h-3.5 text-up" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{pvCopied ? tx("تم النسخ", "Copied!") : tx("نسخ جميع المستويات", "Copy All Levels")}</span>
                </button>
              </div>

              <div className="rounded-xl glass-surface overflow-hidden">
                {!pvResult.valid ? (
                  <p className="text-xs text-down text-center p-6">
                    {tx("تأكد من أن أعلى سعر أكبر من أو يساوي أدنى سعر.", "Ensure High >= Low and all prices are positive.")}
                  </p>
                ) : (
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-border/60 text-muted">
                        <th className="py-2 px-3 text-start font-medium">{tx("المستوى", "Level")}</th>
                        <th className="py-2 px-3 text-start font-medium">{tx("النوع", "Type")}</th>
                        <th className="py-2 px-3 text-end font-medium">{tx("السعر", "Price")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/40">
                      {pvResult.rows.map((r) => (
                        <tr key={r.label} className={r.kind === "pivot" ? "bg-accent/10" : ""}>
                          <td className="py-1.5 px-3 font-mono font-bold text-text">{r.label}</td>
                          <td className="py-1.5 px-3">
                            <span
                              className={
                                r.kind === "resistance"
                                  ? "text-down"
                                  : r.kind === "support"
                                    ? "text-up"
                                    : "text-accent font-semibold"
                              }
                            >
                              {r.kind === "resistance"
                                ? tx("مقاومة", "Resistance")
                                : r.kind === "support"
                                  ? tx("دعم", "Support")
                                  : tx("ارتكاز محوري", "Pivot")}
                            </span>
                          </td>
                          <td dir="ltr" className="py-1.5 px-3 text-end font-mono font-semibold tabular-nums text-text">
                            {fmtNum(r.price, 4)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}

          {/* Compound Growth Calculator */}
          {activeTab === "compound" && (
            <div data-testid="calc-compound-panel" className="rounded-2xl glass-panel p-5 space-y-5">
              <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.1fr] gap-5">
                <div className="space-y-4">
                  <h2 className="text-base font-bold">{tx("حاسبة النمو المركب", "Compound Growth Calculator")}</h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <label className="space-y-1">
                      <span className="text-muted block">{tx("رأس المال الابتدائي ($)", "Starting Capital ($)")}</span>
                      <input dir="ltr" type="number" min="0" step="any" value={cgStart} onChange={(e) => setCgStart(e.target.value)} className={inputCls} />
                    </label>
                    <label className="space-y-1">
                      <span className="text-muted block">{tx("العائد لكل فترة (%)", "Return per Period (%)")}</span>
                      <input dir="ltr" type="number" step="0.1" value={cgRate} onChange={(e) => setCgRate(e.target.value)} className={inputCls} />
                    </label>
                    <label className="space-y-1">
                      <span className="text-muted block">{tx("عدد الفترات (1–500)", "Periods (1–500)")}</span>
                      <input dir="ltr" type="number" min="1" max="500" step="1" value={cgPeriods} onChange={(e) => setCgPeriods(e.target.value)} className={inputCls} />
                    </label>
                    <label className="space-y-1">
                      <span className="text-muted block">{tx("وحدة الفترة", "Period Unit")}</span>
                      <select
                        value={cgUnit}
                        onChange={(e) => setCgUnit(e.target.value as typeof cgUnit)}
                        className="w-full rounded-lg glass-input px-3 py-2 text-sm outline-none"
                      >
                        <option value="trades">{tx("صفقات", "Trades")}</option>
                        <option value="days">{tx("أيام", "Days")}</option>
                        <option value="weeks">{tx("أسابيع", "Weeks")}</option>
                        <option value="months">{tx("أشهر", "Months")}</option>
                      </select>
                    </label>
                    <label className="space-y-1 sm:col-span-2">
                      <span className="text-muted block">{tx("إضافة دورية اختيارية ($)", "Optional Contribution per Period ($)")}</span>
                      <input dir="ltr" type="number" step="any" value={cgContrib} onChange={(e) => setCgContrib(e.target.value)} className={inputCls} />
                    </label>
                  </div>
                </div>

                <div className="rounded-xl glass-surface p-4 space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <MetricCard label={tx("الرصيد النهائي", "Final Equity")} value={fmtCurrency(cgResult.finalBalance)} highlight />
                    <MetricCard label={tx("صافي الربح", "Total Profit")} value={fmtCurrency(cgResult.totalProfit)} tone={cgResult.totalProfit >= 0 ? "up" : "down"} />
                    <MetricCard label={tx("إجمالي العائد", "Total Return %")} value={`${fmtNum(cgResult.totalReturnPct, 2)}%`} />
                    <MetricCard label={tx("المضاعف", "Multiplier")} value={`${fmtNum(cgResult.multiplier, 2)}x`} />
                  </div>

                  {cgPathData && (
                    <div dir="ltr" className="rounded-lg border border-border/50 p-2 bg-surface/30">
                      <svg viewBox="0 0 520 110" className="w-full h-28" role="img" aria-label="Compound growth curve">
                        <path d={cgPathData} fill="none" stroke="currentColor" strokeWidth="2.5" className="text-accent" />
                      </svg>
                    </div>
                  )}
                </div>
              </div>

              <div>
                <button
                  type="button"
                  onClick={() => setCgShowSchedule((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-accent hover:underline"
                >
                  {cgShowSchedule ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  <span>
                    {cgShowSchedule
                      ? tx("إخفاء جدول الفترات", "Hide Period Schedule")
                      : tx(`عرض جدول الفترات (${cgResult.rows.length})`, `Show Period Schedule (${cgResult.rows.length})`)}
                  </span>
                </button>
                {cgShowSchedule && (
                  <div className="mt-2 rounded-xl glass-surface overflow-x-auto max-h-72 overflow-y-auto">
                    <table className="w-full text-xs">
                      <thead className="sticky top-0 glass-bar border-b border-border/60 text-muted">
                        <tr>
                          <th className="py-2 px-3 text-start">#</th>
                          <th className="py-2 px-3 text-end">{tx("البداية", "Start")}</th>
                          <th className="py-2 px-3 text-end">{tx("الربح", "Profit")}</th>
                          <th className="py-2 px-3 text-end">{tx("النهاية", "End")}</th>
                          <th className="py-2 px-3 text-end">{tx("العائد %", "Return %")}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/40 font-mono tabular-nums">
                        {cgResult.rows.map((row) => (
                          <tr key={row.period}>
                            <td className="py-1.5 px-3 text-start text-muted">{row.period}</td>
                            <td dir="ltr" className="py-1.5 px-3 text-end">{fmtCurrency(row.startBalance)}</td>
                            <td dir="ltr" className={`py-1.5 px-3 text-end ${row.profit >= 0 ? "text-up" : "text-down"}`}>
                              {row.profit >= 0 ? "+" : ""}{fmtCurrency(row.profit)}
                            </td>
                            <td dir="ltr" className="py-1.5 px-3 text-end font-semibold text-text">{fmtCurrency(row.endBalance)}</td>
                            <td dir="ltr" className="py-1.5 px-3 text-end text-muted">{fmtNum(row.cumulativeReturnPct, 2)}%</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Pip Value Calculator */}
          {activeTab === "pip" && (
            <div data-testid="calc-pip-panel" className="rounded-2xl glass-panel p-5 grid grid-cols-1 lg:grid-cols-[1.1fr_0.9fr] gap-5">
              <div className="space-y-4">
                <h2 className="text-base font-bold">{tx("حاسبة قيمة النقطة (Pip / Tick)", "Pip Value Calculator")}</h2>

                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { id: "fx_major", ar: "فوركس رئيسي", en: "FX Major", defaultPrice: "1.0850" },
                      { id: "fx_jpy", ar: "أزواج الين", en: "FX JPY", defaultPrice: "150.00" },
                      { id: "gold", ar: "الذهب", en: "Gold (XAU)", defaultPrice: "2650" },
                      { id: "crypto", ar: "كريبتو", en: "Crypto", defaultPrice: "95000" },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setPipPairType(p.id);
                        setPipPrice(p.defaultPrice);
                      }}
                      className={`px-3 py-1 rounded-md text-xs font-medium ${
                        pipPairType === p.id ? "glass-chip-active" : "glass-chip"
                      }`}
                    >
                      {tx(p.ar, p.en)}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <label className="space-y-1">
                    <span className="text-muted block">{tx("حجم اللوت / العقود", "Lot Size")}</span>
                    <input dir="ltr" type="number" min="0" step="any" value={pipLotSize} onChange={(e) => setPipLotSize(e.target.value)} className={inputCls} />
                  </label>
                  <label className="space-y-1">
                    <span className="text-muted block">{tx("السعر الحالي", "Current Price")}</span>
                    <input dir="ltr" type="number" min="0" step="any" value={pipPrice} onChange={(e) => setPipPrice(e.target.value)} className={inputCls} />
                  </label>
                  <label className="space-y-1">
                    <span className="text-muted block">{tx("حجم العقد (اختياري)", "Contract Size (Optional)")}</span>
                    <input dir="ltr" type="number" min="0" step="any" placeholder={pipPairType === "gold" ? "100" : pipPairType === "crypto" ? "1" : "100000"} value={pipContractSize} onChange={(e) => setPipContractSize(e.target.value)} className={inputCls} />
                  </label>
                  <label className="space-y-1">
                    <span className="text-muted block">{tx("حجم النقطة (اختياري)", "Pip Size (Optional)")}</span>
                    <input dir="ltr" type="number" min="0" step="any" placeholder={pipPairType === "fx_major" ? "0.0001" : pipPairType === "crypto" ? "1" : "0.01"} value={pipSizeInput} onChange={(e) => setPipSizeInput(e.target.value)} className={inputCls} />
                  </label>
                  <label className="space-y-1 sm:col-span-2">
                    <span className="text-muted block">{tx("معامل تحويل عملة التسعير للحساب (اختياري)", "Quote-to-Account FX Rate (Optional)")}</span>
                    <input dir="ltr" type="number" min="0" step="any" placeholder={pipPairType === "fx_jpy" ? "Auto: 1 / price" : "1.0"} value={pipQuoteRate} onChange={(e) => setPipQuoteRate(e.target.value)} className={inputCls} />
                  </label>
                </div>
              </div>

              <div className="rounded-xl glass-surface p-4 flex flex-col justify-center">
                {!pipResult.valid ? (
                  <p className="text-xs text-down text-center py-6">
                    {tx("يرجى إدخال قيم موجبة صالحة للوت والسعر وحجم العقد.", "Enter valid positive values for lot size, price, and contract size.")}
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    <MetricCard label={tx("قيمة النقطة لصفقتك", "Position Pip Value")} value={fmtCurrency(pipResult.positionPipValue)} highlight />
                    <MetricCard label={tx("قيمة النقطة لكل لوت قياسي", "Pip Value / 1 Lot")} value={fmtCurrency(pipResult.pipValuePerLot)} />
                    <MetricCard label={tx("قيمة 10 نقاط", "Value per 10 Pips")} value={fmtCurrency(pipResult.valuePer10Pips)} tone="up" />
                    <MetricCard label={tx("حجم النقطة المستخدم", "Pip Size")} value={String(pipResult.pipSize)} />
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Drawdown Recovery Calculator */}
          {activeTab === "drawdown" && (
            <div data-testid="calc-drawdown-panel" className="rounded-2xl glass-panel p-5 grid grid-cols-1 lg:grid-cols-[1.1fr_0.9fr] gap-5">
              <div className="space-y-4">
                <h2 className="text-base font-bold">{tx("حاسبة تعويض التراجع (Drawdown)", "Drawdown Recovery Calculator")}</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <label className="space-y-1">
                    <span className="text-muted block">{tx("نسبة التراجع (%)", "Drawdown (%)")}</span>
                    <input dir="ltr" type="number" min="0.1" max="99.9" step="0.5" value={ddPct} onChange={(e) => setDdPct(e.target.value)} className={inputCls} />
                  </label>
                  <label className="space-y-1">
                    <span className="text-muted block">{tx("الرصيد قبل التراجع ($)", "Starting Balance ($)")}</span>
                    <input dir="ltr" type="number" min="0" step="any" value={ddBalance} onChange={(e) => setDdBalance(e.target.value)} className={inputCls} />
                  </label>
                  <label className="space-y-1 sm:col-span-2">
                    <span className="text-muted block">{tx("متوسط العائد الشهري المتوقع % (اختياري)", "Avg Monthly Return % (Optional)")}</span>
                    <input dir="ltr" type="number" min="0.1" step="0.5" value={ddMonthlyReturn} onChange={(e) => setDdMonthlyReturn(e.target.value)} className={inputCls} />
                  </label>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[10, 20, 30, 50, 75].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => setDdPct(String(pct))}
                      dir="ltr"
                      className={`px-2.5 py-1 rounded-md text-xs font-mono tabular-nums ${
                        Number(ddPct) === pct ? "glass-chip-active" : "glass-chip"
                      }`}
                    >
                      -{pct}%
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-xl glass-surface p-4 flex flex-col justify-center">
                {!ddResult.valid ? (
                  <p className="text-xs text-down text-center py-6">
                    {tx("يجب أن تكون نسبة التراجع أكبر من 0% وأقل من 100%.", "Drawdown must be strictly between 0% and 100%.")}
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    <MetricCard label={tx("الربح المطلوب للتعويض", "Gain Needed to Recover")} value={`+${fmtNum(ddResult.gainNeededPct, 2)}%`} highlight tone="up" />
                    <MetricCard label={tx("المدة التقريبية للتعويض", "Months to Recover")} value={ddResult.monthsToRecover !== null ? `${fmtNum(ddResult.monthsToRecover, 1)} mo` : "—"} />
                    <MetricCard label={tx("مبلغ الخسارة", "Loss Amount")} value={`-${fmtCurrency(ddResult.lossAmount)}`} tone="down" />
                    <MetricCard label={tx("رأس المال المتبقي", "Remaining Capital")} value={fmtCurrency(ddResult.remainingCapital)} />
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Risk of Ruin Calculator */}
          {activeTab === "ruin" && (
            <div data-testid="calc-ruin-panel" className="rounded-2xl glass-panel p-5 grid grid-cols-1 lg:grid-cols-[1.1fr_0.9fr] gap-5">
              <div className="space-y-4">
                <h2 className="text-base font-bold">{tx("حاسبة خطر الإفلاس ومعيار كيلي", "Risk of Ruin & Kelly Calculator")}</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <label className="space-y-1">
                    <span className="text-muted block">{tx("نسبة الفوز (%)", "Win Rate (%)")}</span>
                    <input dir="ltr" type="number" min="1" max="99" step="1" value={rorWinRate} onChange={(e) => setRorWinRate(e.target.value)} className={inputCls} />
                  </label>
                  <label className="space-y-1">
                    <span className="text-muted block">{tx("المخاطرة لكل صفقة (%)", "Risk per Trade (%)")}</span>
                    <input dir="ltr" type="number" min="0.1" max="50" step="0.25" value={rorRiskPct} onChange={(e) => setRorRiskPct(e.target.value)} className={inputCls} />
                  </label>
                  <label className="space-y-1">
                    <span className="text-muted block">{tx("متوسط الربح (R)", "Average Win (R)")}</span>
                    <input dir="ltr" type="number" min="0.1" step="0.1" value={rorAvgWin} onChange={(e) => setRorAvgWin(e.target.value)} className={inputCls} />
                  </label>
                  <label className="space-y-1">
                    <span className="text-muted block">{tx("متوسط الخسارة (R)", "Average Loss (R)")}</span>
                    <input dir="ltr" type="number" min="0.1" step="0.1" value={rorAvgLoss} onChange={(e) => setRorAvgLoss(e.target.value)} className={inputCls} />
                  </label>
                  <label className="space-y-1 sm:col-span-2">
                    <span className="text-muted block">{tx("حد التراجع الحرج (%)", "Ruin Drawdown Threshold (%)")}</span>
                    <input dir="ltr" type="number" min="5" max="100" step="5" value={rorThreshold} onChange={(e) => setRorThreshold(e.target.value)} className={inputCls} />
                  </label>
                </div>
              </div>

              <div className="rounded-xl glass-surface p-4 flex flex-col justify-center">
                {!rorResult.valid ? (
                  <p className="text-xs text-down text-center py-6">
                    {tx(
                      "تحقق من المدخلات: نسبة الفوز بين 0 و 100 وباقي القيم موجبة.",
                      "Check inputs: Win Rate must be inside (0, 100) and all R / risk values must be positive."
                    )}
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    <MetricCard
                      label={tx("احتمال الإفلاس / التراجع", "Risk of Ruin %")}
                      value={`${fmtNum(rorResult.riskOfRuinPct, 2)}%`}
                      highlight
                      tone={rorResult.riskOfRuinPct < 5 ? "up" : rorResult.riskOfRuinPct > 25 ? "down" : undefined}
                    />
                    <MetricCard
                      label={tx("الميزة لكل صفقة (Edge)", "Edge per Trade")}
                      value={`${rorResult.edgePerTradeR >= 0 ? "+" : ""}${fmtNum(rorResult.edgePerTradeR, 2)} R`}
                      tone={rorResult.edgePerTradeR >= 0 ? "up" : "down"}
                    />
                    <MetricCard
                      label={tx("خسائر متتالية للوصول للحد", "Losses to Threshold")}
                      value={`${rorResult.consecutiveLossesToThreshold}`}
                    />
                    <MetricCard
                      label={tx("نسبة كيلي المثلى", "Full Kelly %")}
                      value={`${rorResult.kellyPct >= 0 ? "+" : ""}${fmtNum(rorResult.kellyPct, 2)}%`}
                      tone={rorResult.kellyPct >= 0 ? "up" : "down"}
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Standalone Margin Calculator */}
          {activeTab === "margin" && (
            <div data-testid="calc-margin-panel" className="rounded-2xl glass-panel p-5 grid grid-cols-1 lg:grid-cols-[1.1fr_0.9fr] gap-5">
              <div className="space-y-4">
                <h2 className="text-base font-bold">{tx("حاسبة الهامش المطلوب", "Margin Calculator")}</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <label className="space-y-1">
                    <span className="text-muted block">{tx("سعر الأصل", "Asset Price")}</span>
                    <input dir="ltr" type="number" min="0" step="any" value={mgPrice} onChange={(e) => setMgPrice(e.target.value)} className={inputCls} />
                  </label>
                  <label className="space-y-1">
                    <span className="text-muted block">{tx("الكمية / العقود", "Quantity")}</span>
                    <input dir="ltr" type="number" min="0" step="any" value={mgQty} onChange={(e) => setMgQty(e.target.value)} className={inputCls} />
                  </label>
                  <label className="space-y-1">
                    <span className="text-muted block">{tx("الرافعة المالية (x)", "Leverage (x)")}</span>
                    <input dir="ltr" type="number" min="1" step="1" value={mgLeverage} onChange={(e) => setMgLeverage(e.target.value)} className={inputCls} />
                  </label>
                  <label className="space-y-1">
                    <span className="text-muted block">{tx("مضاعف العقد", "Contract Multiplier")}</span>
                    <input dir="ltr" type="number" min="0" step="any" value={mgMultiplier} onChange={(e) => setMgMultiplier(e.target.value)} className={inputCls} />
                  </label>
                  <label className="space-y-1 sm:col-span-2">
                    <span className="text-muted block">{tx("الرصيد المتاح (اختياري $)", "Available Balance ($ Optional)")}</span>
                    <input dir="ltr" type="number" min="0" step="any" value={mgBalance} onChange={(e) => setMgBalance(e.target.value)} className={inputCls} />
                  </label>
                </div>
              </div>

              <div className="rounded-xl glass-surface p-4 flex flex-col justify-center">
                {!mgResult.valid ? (
                  <p className="text-xs text-down text-center py-6">
                    {tx("يرجى إدخال سعر وكمية ورافعة مالية موجبة صالحة.", "Enter valid positive price, quantity, leverage, and multiplier values.")}
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    <MetricCard label={tx("الهامش المطلوب", "Required Margin")} value={fmtCurrency(mgResult.requiredMargin)} highlight />
                    <MetricCard label={tx("القيمة الاسمية للصفقة", "Notional Value")} value={fmtCurrency(mgResult.notionalValue)} />
                    <MetricCard label={tx("نسبة الهامش", "Margin %")} value={`${fmtNum(mgResult.marginPct, 2)}%`} />
                    <MetricCard
                      label={tx("الهامش الحر المتبقي", "Free Margin After")}
                      value={mgResult.freeMarginAfter !== undefined ? fmtCurrency(mgResult.freeMarginAfter) : "—"}
                      tone={
                        mgResult.freeMarginAfter !== undefined
                          ? mgResult.freeMarginAfter >= 0
                            ? "up"
                            : "down"
                          : undefined
                      }
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Standalone Profit / Loss Calculator */}
          {activeTab === "pnl" && (
            <div data-testid="calc-pnl-panel" className="rounded-2xl glass-panel p-5 grid grid-cols-1 lg:grid-cols-[1.1fr_0.9fr] gap-5">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-bold">{tx("حاسبة الربح والخسارة الصافية", "Profit / Loss Calculator")}</h2>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => setPnlSide("long")}
                      className={`px-3 py-1 rounded-md text-xs font-semibold ${
                        pnlSide === "long" ? "bg-up/20 border border-up/40 text-up" : "glass-chip"
                      }`}
                    >
                      {tx("شراء (Long)", "Long")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPnlSide("short")}
                      className={`px-3 py-1 rounded-md text-xs font-semibold ${
                        pnlSide === "short" ? "bg-down/20 border border-down/40 text-down" : "glass-chip"
                      }`}
                    >
                      {tx("بيع (Short)", "Short")}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <label className="space-y-1">
                    <span className="text-muted block">{tx("سعر الدخول", "Entry Price")}</span>
                    <input dir="ltr" type="number" min="0" step="any" value={pnlEntry} onChange={(e) => setPnlEntry(e.target.value)} className={inputCls} />
                  </label>
                  <label className="space-y-1">
                    <span className="text-muted block">{tx("سعر الخروج", "Exit Price")}</span>
                    <input dir="ltr" type="number" min="0" step="any" value={pnlExit} onChange={(e) => setPnlExit(e.target.value)} className={inputCls} />
                  </label>
                  <label className="space-y-1">
                    <span className="text-muted block">{tx("الكمية", "Quantity")}</span>
                    <input dir="ltr" type="number" min="0" step="any" value={pnlQty} onChange={(e) => setPnlQty(e.target.value)} className={inputCls} />
                  </label>
                  <label className="space-y-1">
                    <span className="text-muted block">{tx("نسبة العمولة لكل جانب (%)", "Fee % per Side")}</span>
                    <input dir="ltr" type="number" min="0" step="0.01" value={pnlFeePct} onChange={(e) => setPnlFeePct(e.target.value)} className={inputCls} />
                  </label>
                  <label className="space-y-1 sm:col-span-2">
                    <span className="text-muted block">{tx("الرافعة المالية لحساب ROE (x)", "Leverage for ROE (x)")}</span>
                    <input dir="ltr" type="number" min="1" step="1" value={pnlLeverage} onChange={(e) => setPnlLeverage(e.target.value)} className={inputCls} />
                  </label>
                </div>
              </div>

              <div className="rounded-xl glass-surface p-4 flex flex-col justify-center">
                {!pnlResult.valid ? (
                  <p className="text-xs text-down text-center py-6">
                    {tx("يرجى إدخال أسعار وكمية موجبة صالحة.", "Enter valid positive entry price, exit price, and quantity.")}
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    <MetricCard
                      label={tx("صافي الربح / الخسارة", "Net PnL")}
                      value={`${pnlResult.netPnl >= 0 ? "+" : "-"}${fmtCurrency(Math.abs(pnlResult.netPnl))}`}
                      highlight
                      tone={pnlResult.netPnl >= 0 ? "up" : "down"}
                    />
                    <MetricCard
                      label={tx("العائد على الهامش (ROE)", "ROE %")}
                      value={`${pnlResult.roePct >= 0 ? "+" : ""}${fmtNum(pnlResult.roePct, 2)}%`}
                      tone={pnlResult.roePct >= 0 ? "up" : "down"}
                    />
                    <MetricCard
                      label={tx("الربح الإجمالي", "Gross PnL")}
                      value={`${pnlResult.grossPnl >= 0 ? "+" : "-"}${fmtCurrency(Math.abs(pnlResult.grossPnl))}`}
                      tone={pnlResult.grossPnl >= 0 ? "up" : "down"}
                    />
                    <MetricCard label={tx("إجمالي العمولات", "Total Fees")} value={fmtCurrency(pnlResult.totalFees)} tone="down" />
                    <div className="col-span-2">
                      <MetricCard
                        label={tx("نسبة العائد الصافي (بدون رافعة)", "Unlevered Net Return %")}
                        value={`${pnlResult.returnPct >= 0 ? "+" : ""}${fmtNum(pnlResult.returnPct, 2)}%`}
                        tone={pnlResult.returnPct >= 0 ? "up" : "down"}
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      </main>

      <MobileNav />
    </div>
  );
}

function MetricCard({
  label,
  value,
  highlight = false,
  tone,
}: {
  label: string;
  value: string;
  highlight?: boolean;
  tone?: "up" | "down";
}) {
  return (
    <div
      className={`rounded-xl p-3 border ${
        highlight
          ? "bg-accent/10 border-accent/35"
          : "bg-surface/40 border-border/60"
      }`}
    >
      <div className="text-[11px] text-muted mb-1 truncate">{label}</div>
      <div
        dir="ltr"
        className={`font-mono font-bold tabular-nums text-sm sm:text-base text-start truncate ${
          tone === "up"
            ? "text-up"
            : tone === "down"
              ? "text-down"
              : highlight
                ? "text-accent"
                : "text-text"
        }`}
      >
        {value}
      </div>
    </div>
  );
}
