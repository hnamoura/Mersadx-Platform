"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";
import { getApiBaseUrl } from "@/lib/api";
import { fetchKlines, CRYPTO_ASSETS } from "@mersadx/shared";
import { AuthModal } from "@/components/auth/AuthModal";
import { MobileNav } from "@/components/layout/MobileNav";
import {
  Sparkles,
  Monitor,
  BarChart3,
  ArrowRight,
  Lock,
  LogOut,
  Sun,
  Moon,
} from "lucide-react";
import { useToast } from "@/lib/toast";

interface ZoneCardProps {
  zone: {
    type: string;
    label: string;
    price_high: number;
    price_low: number;
    time_start: number;
    time_end: number;
    color: string;
  };
}

function ZoneCard({ zone }: ZoneCardProps) {
  return (
    <div className="p-3 rounded border border-border bg-surface-2 hover:border-accent/40 transition-colors">
      <div className="flex items-center justify-between mb-1">
        <span className="text-xs font-mono text-muted">{zone.type}</span>
        <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: zone.color }} />
      </div>
      <div className="flex items-center justify-between text-sm gap-2">
        <span className="font-medium text-text truncate">{zone.label}</span>
        <span className="text-xs text-muted font-mono shrink-0">
          {zone.price_low.toLocaleString()} – {zone.price_high.toLocaleString()}
        </span>
      </div>
      <div className="text-[10px] text-muted mt-1 font-mono">
        {new Date(zone.time_start).toLocaleDateString()} –{" "}
        {new Date(zone.time_end).toLocaleDateString()}
      </div>
      <MobileNav />
    </div>
  );
}

export default function AIPage() {
  const router = useRouter();
  const {
    aiZones,
    aiBias,
    aiSummaryAr,
    aiSummaryEn,
    setAIAnalysis,
    setAIAnalysisLoading,
    setSymbol: setStoreSymbol,
    profile,
    setProfile,
    signOut,
    authModalOpen,
    setAuthModalOpen,
    theme,
    setTheme,
    aiHistory,
    refreshAIHistory,
    refreshProfile,
  } = useChartStore();
  const { locale, setLocale, tx } = useLocale();
  const { add } = useToast();

  const supabase = getSupabaseClient();
  const configured = isSupabaseConfigured();

  const [symbol, setSymbol] = React.useState("BTCUSDT");
  const [timeframe, setTimeframe] = React.useState("4h");
  const [school, setSchool] = React.useState("smc");
  const [loading, setLoading] = React.useState(false);
  const [quotaRemaining, setQuotaRemaining] = React.useState<number | null>(null);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const biasColors: Record<string, string> = {
    bullish: "#22c55e",
    bearish: "#ef4444",
    neutral: "#f59e0b",
  };
  const biasColor = biasColors[aiBias] ?? "#f59e0b";

  const runAnalysis = React.useCallback(async () => {
    setErrorMsg(null);
    if (!configured || !supabase) {
      setErrorMsg(
        tx(
          "مصادقة Supabase غير مضبوطة في متغيرات البيئة.",
          "Supabase authentication is not configured."
        )
      );
      return;
    }

    const { data: session } = await supabase.auth.getSession();
    const token = session?.session?.access_token;
    if (!token) {
      setAuthModalOpen(true);
      add({
        title: tx("تسجيل الدخول مطلوب", "Sign-in required"),
        description: tx(
          "سجّل الدخول لتشغيل تحليل الذكاء الاصطناعي المباشر.",
          "Please sign in to run live AI chart analysis."
        ),
        type: "warning",
      });
      return;
    }

    setLoading(true);
    setAIAnalysisLoading(true);
    try {
      const rawKlines = await fetchKlines(symbol, timeframe, 120);
      const candles = rawKlines.map((k) => ({
        timestamp: k.openTime,
        open: k.open,
        high: k.high,
        low: k.low,
        close: k.close,
        volume: k.volume,
      }));

      const apiResp = await fetch(`${getApiBaseUrl()}/api/v1/ai/chart-analyze`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          symbol,
          timeframe,
          school,
          locale,
          candles,
        }),
      });

      if (!apiResp.ok) {
        const errData = await apiResp.json().catch(() => ({}));
        throw new Error(errData.detail || `API error (${apiResp.status})`);
      }

      const data = await apiResp.json();
      setQuotaRemaining(data.quota_remaining ?? null);
      setAIAnalysis(
        (data.zones ?? []).map((z: any) => ({
          type: z.type,
          label: z.label,
          price_high: z.price_high,
          price_low: z.price_low,
          time_start: z.time_start,
          time_end: z.time_end,
          color: z.color,
        })),
        data.bias,
        data.summary_ar,
        data.summary_en
      );
      add({
        title: tx("اكتمل التحليل", "Analysis Complete"),
        description: `${symbol} · ${data.bias}`,
        type: "success",
        duration: 3000,
      });
      void refreshProfile();
      void refreshAIHistory();
    } catch (err: any) {
      const msg = err?.message || tx("فشل تحليل الذكاء الاصطناعي", "AI analysis failed");
      setErrorMsg(msg);
      add({
        title: tx("فشل التحليل", "Analysis Failed"),
        description: msg,
        type: "error",
        duration: 5000,
      });
    } finally {
      setLoading(false);
      setAIAnalysisLoading(false);
    }
  }, [
    symbol,
    timeframe,
    school,
    locale,
    tx,
    configured,
    supabase,
    setAIAnalysis,
    setAIAnalysisLoading,
    setAuthModalOpen,
    add,
    refreshProfile,
    refreshAIHistory,
  ]);

  const summary = locale === "ar" ? aiSummaryAr || aiSummaryEn : aiSummaryEn || aiSummaryAr;

  return (
    <div className="flex h-dvh flex-col overflow-x-clip bg-surface text-text">
      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={(p) => {
          setProfile(p);
          setAuthModalOpen(false);
        }}
      />

      <header className="h-12 border-b border-border bg-surface flex items-center justify-between px-4 shrink-0">
        <div className="flex items-center gap-3">
          <Link
            href="/chart"
            className="flex items-center gap-1.5 text-xs text-muted hover:text-text border border-border bg-surface-2 px-2.5 py-1 rounded"
          >
            <ArrowRight className="w-3.5 h-3.5 rtl:rotate-0 ltr:rotate-180" />
            <span>{locale === "ar" ? "الرسم البياني" : "Chart"}</span>
          </Link>
          <div className="flex items-center gap-2 font-bold tracking-tight text-accent">
            <Sparkles className="w-5 h-5" />
            <span className="text-sm font-medium">
              {locale === "ar" ? "تحليل الذكاء الاصطناعي" : "AI Chart Analysis"}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            className="rounded border border-border bg-surface-2 p-1.5 text-muted hover:text-text transition-colors"
            aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            title={theme === "dark" ? tx("الوضع الفاتح", "Light mode") : tx("الوضع الداكن", "Dark mode")}
          >
            {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            onClick={() => setLocale(locale === "ar" ? "en" : "ar")}
            className="rounded border border-border bg-surface-2 px-2 py-1 text-xs font-medium text-muted hover:text-text transition-colors"
            aria-label={locale === "ar" ? "Switch to English" : "Switch to Arabic"}
            title={locale === "ar" ? "English" : "العربية"}
          >
            {locale === "ar" ? "EN" : "AR"}
          </button>
          {profile ? (
            <button
              onClick={() => void signOut()}
              className="flex items-center gap-1 rounded border border-border bg-surface-2 px-2 py-1 text-xs text-muted hover:text-down"
              aria-label={tx("تسجيل الخروج", "Sign Out")}
            >
              <span>{profile.display_name || tx("الحساب", "Account")}</span>
              <LogOut className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              onClick={() => setAuthModalOpen(true)}
              className="flex items-center gap-1 rounded border border-accent/50 bg-accent/10 px-2.5 py-1 text-xs text-accent"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>{tx("تسجيل الدخول", "Sign In")}</span>
            </button>
          )}
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-4 max-w-6xl w-full mx-auto space-y-4">
        {!profile && (
          <div className="p-4 rounded-xl border border-accent/40 bg-accent/10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="text-sm">
              <p className="font-semibold text-text">
                {tx(
                  "تسجيل الدخول مطلوب لتحليل الشارت بالذكاء الاصطناعي",
                  "Sign in required for live AI Chart Analysis"
                )}
              </p>
              <p className="text-xs text-muted">
                {tx(
                  "يتم إرسال الشموع الحية من باينانس فيجن إلى خادم التحليل باستخدام حسابك.",
                  "Live Binance Vision candles are analyzed via the MersadX API with your authenticated session."
                )}
              </p>
            </div>
            <button
              onClick={() => setAuthModalOpen(true)}
              className="px-4 py-2 rounded-lg bg-accent text-white text-xs font-medium shrink-0 hover:bg-accent-hover transition-colors"
            >
              {tx("تسجيل الدخول الآن", "Sign In")}
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div>
            <label className="text-xs text-muted block mb-1">{tx("الرمز", "Symbol")}</label>
            <select
              className="w-full py-2 px-2.5 rounded border border-border bg-surface-2 text-sm text-text outline-none focus:border-accent"
              value={symbol}
              onChange={(e) => setSymbol(e.target.value)}
            >
              {CRYPTO_ASSETS.map((a) => (
                <option key={a.symbol} value={a.symbol}>
                  {a.symbol}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs text-muted block mb-1">
              {tx("الإطار الزمني", "Timeframe")}
            </label>
            <select
              className="w-full py-2 px-2.5 rounded border border-border bg-surface-2 text-sm text-text outline-none focus:border-accent"
              value={timeframe}
              onChange={(e) => setTimeframe(e.target.value)}
            >
              {["15m", "1h", "4h", "1d", "1w"].map((tf) => (
                <option key={tf} value={tf}>
                  {tf}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs text-muted block mb-1">{tx("المدرسة", "School")}</label>
            <select
              className="w-full py-2 px-2.5 rounded border border-border bg-surface-2 text-sm text-text outline-none focus:border-accent"
              value={school}
              onChange={(e) => setSchool(e.target.value)}
            >
              <option value="smc">SMC</option>
              <option value="ict">ICT</option>
              <option value="sr">{tx("الدعم والمقاومة", "Support / Resistance")}</option>
              <option value="fibonacci">{tx("فيبوناتشي", "Fibonacci")}</option>
            </select>
          </div>
          <div className="flex items-end gap-2">
            <button
              onClick={() => void runAnalysis()}
              disabled={loading}
              className="flex-1 py-2 px-4 rounded bg-accent text-white text-sm font-medium disabled:opacity-50 hover:bg-accent-hover transition-colors"
            >
              {loading ? tx("جاري التحليل…", "Analyzing…") : tx("تحليل", "Analyze")}
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="p-3 rounded border border-down/30 bg-down/10 text-xs text-down">
            {errorMsg}
          </div>
        )}

        <div className="bg-surface-2/60 border border-border rounded-xl p-4 space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <Monitor className="w-4 h-4 text-muted" />
              <span className="font-semibold text-text">{tx("النتيجة", "Result")}</span>
              {quotaRemaining !== null && (
                <span className="text-xs text-muted font-mono">
                  ({tx("المتبقي:", "Quota left:")} {quotaRemaining})
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <span
                className="text-xs font-mono font-medium px-2.5 py-0.5 rounded uppercase"
                style={{
                  backgroundColor: `${biasColor}22`,
                  color: biasColor,
                }}
              >
                {aiBias === "bullish"
                  ? tx("صاعد", "Bullish")
                  : aiBias === "bearish"
                    ? tx("هابط", "Bearish")
                    : tx("محايد", "Neutral")}
              </span>
              {aiZones.length > 0 && (
                <button
                  onClick={() => {
                    setStoreSymbol(symbol);
                    router.push(`/chart?symbol=${encodeURIComponent(symbol)}`);
                  }}
                  className="text-xs px-2.5 py-1 rounded border border-accent text-accent hover:bg-accent/10"
                >
                  {tx("عرض على الشارت", "Open on Chart")}
                </button>
              )}
            </div>
          </div>

          {summary && (
            <p className="text-sm text-text leading-relaxed p-3 rounded bg-surface border border-border">
              {summary}
            </p>
          )}

          {aiZones.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-muted text-center">
              <BarChart3 className="w-8 h-8 text-border mb-2" />
              <span>
                {tx(
                  "اضغط تحليل لتوليد مناطق السعر الحية",
                  "Click Analyze to generate live AI price zones"
                )}
              </span>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {aiZones.map((zone, i) => (
                <ZoneCard key={i} zone={zone} />
              ))}
            </div>
          )}
        </div>

        {aiHistory.length > 0 && (
          <div className="bg-surface-2/40 border border-border rounded-xl p-4 space-y-3">
            <h3 className="text-sm font-semibold text-text">
              {tx("سجل التحليلات السابقة", "Recent Analyses")}
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {aiHistory.slice(0, 6).map((item) => (
                <button
                  key={item.id}
                  onClick={() => {
                    setSymbol(item.symbol);
                    setAIAnalysis(
                      Array.isArray(item.zones_json) ? item.zones_json : [],
                      "neutral",
                      item.summary_ar ?? "",
                      item.summary_en ?? ""
                    );
                  }}
                  className="text-start p-3 rounded border border-border bg-surface hover:border-accent/50 transition-colors"
                >
                  <div className="flex items-center justify-between text-xs font-mono mb-1">
                    <span className="font-bold text-text">
                      {item.symbol} · {item.timeframe}
                    </span>
                    <span className="text-accent uppercase">{item.school}</span>
                  </div>
                  <p className="text-xs text-muted line-clamp-2">
                    {locale === "ar"
                      ? item.summary_ar || item.summary_en
                      : item.summary_en || item.summary_ar}
                  </p>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      <MobileNav />
    </div>
  );
}
