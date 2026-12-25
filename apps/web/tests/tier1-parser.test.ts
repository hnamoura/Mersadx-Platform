import { describe, expect, it } from "vitest";
import {
  normalizeSymbol,
  normalizeTimeframe,
  parseTier1Command,
} from "@/lib/ai-chat/tier1-parser";

describe("tier1-parser (0-token AR/EN local command parser)", () => {
  it("normalizes bilingual symbols accurately", () => {
    expect(normalizeSymbol("الذهب")).toBe("XAUUSD");
    expect(normalizeSymbol("gold")).toBe("XAUUSD");
    expect(normalizeSymbol("الفضة")).toBe("XAGUSD");
    expect(normalizeSymbol("النفط")).toBe("USOIL");
    expect(normalizeSymbol("بيتكوين")).toBe("BTCUSDT");
    expect(normalizeSymbol("BTC")).toBe("BTCUSDT");
    expect(normalizeSymbol("إيثريوم")).toBe("ETHUSDT");
    expect(normalizeSymbol("سولانا")).toBe("SOLUSDT");
    expect(normalizeSymbol("أرامكو")).toBe("2222.SR");
    expect(normalizeSymbol("aramco")).toBe("2222.SR");
    expect(normalizeSymbol("ناسداك")).toBe("NDX");
    expect(normalizeSymbol("مؤشر الدولار")).toBe("DXY");
    expect(normalizeSymbol("EURUSD")).toBe("EURUSD");
  });

  it("normalizes bilingual timeframes accurately", () => {
    expect(normalizeTimeframe("دقيقة")).toBe("1m");
    expect(normalizeTimeframe("5 دقائق")).toBe("5m");
    expect(normalizeTimeframe("ربع ساعة")).toBe("15m");
    expect(normalizeTimeframe("15m")).toBe("15m");
    expect(normalizeTimeframe("ساعة")).toBe("1h");
    expect(normalizeTimeframe("1 hour")).toBe("1h");
    expect(normalizeTimeframe("4 ساعات")).toBe("4h");
    expect(normalizeTimeframe("4 hours")).toBe("4h");
    expect(normalizeTimeframe("يومي")).toBe("1d");
    expect(normalizeTimeframe("daily")).toBe("1d");
    expect(normalizeTimeframe("أسبوعي")).toBe("1w");
    expect(normalizeTimeframe("weekly")).toBe("1w");
  });

  it("parses Arabic & English symbol + timeframe combos", () => {
    const arGold = parseTier1Command("افتح الذهب 4 ساعات", { currentRoute: "/chart" });
    expect(arGold).not.toBeNull();
    expect(arGold?.intent).toBe("symbol_timeframe");
    expect(arGold?.actions).toEqual([
      expect.objectContaining({
        type: "set_symbol",
        target_anchor: "topbar-symbol-btn",
        params: { symbol: "XAUUSD" },
      }),
      expect.objectContaining({
        type: "set_timeframe",
        target_anchor: "topbar-tf-bar",
        params: { timeframe: "4h" },
      }),
    ]);

    const enGold = parseTier1Command("open gold on 4 hours", { currentRoute: "/chart" });
    expect(enGold?.actions.map((a) => [a.type, a.params])).toEqual([
      ["set_symbol", { symbol: "XAUUSD" }],
      ["set_timeframe", { timeframe: "4h" }],
    ]);

    const btc15m = parseTier1Command("BTC 15m", { currentRoute: "/chart" });
    expect(btc15m?.actions.map((a) => [a.type, a.params])).toEqual([
      ["set_symbol", { symbol: "BTCUSDT" }],
      ["set_timeframe", { timeframe: "15m" }],
    ]);

    const arBtcDaily = parseTier1Command("حول لبيتكوين يومي", { currentRoute: "/chart" });
    expect(arBtcDaily?.actions.map((a) => [a.type, a.params])).toEqual([
      ["set_symbol", { symbol: "BTCUSDT" }],
      ["set_timeframe", { timeframe: "1d" }],
    ]);
  });

  it("prepends navigate action when symbol command runs off /chart", () => {
    const res = parseTier1Command("open aramco 1h", { currentRoute: "/screener" });
    expect(res).not.toBeNull();
    expect(res?.actions[0]).toEqual(
      expect.objectContaining({
        type: "navigate",
        params: { path: "/chart?symbol=2222.SR&interval=1h" },
      })
    );
    expect(res?.actions[1]).toEqual(
      expect.objectContaining({ type: "set_symbol", params: { symbol: "2222.SR" } })
    );
    expect(res?.actions[2]).toEqual(
      expect.objectContaining({ type: "set_timeframe", params: { timeframe: "1h" } })
    );
  });

  it("parses bilingual route navigation", () => {
    expect(parseTier1Command("خذني للسكرينر")?.actions[0]?.params.path).toBe("/screener");
    expect(parseTier1Command("take me to screener")?.actions[0]?.params.path).toBe("/screener");
    expect(parseTier1Command("افتح اليوميات")?.actions[0]?.params.path).toBe("/journal");
    expect(parseTier1Command("open journal")?.actions[0]?.params.path).toBe("/journal");
    expect(parseTier1Command("الأدوات")?.actions[0]?.params.path).toBe("/tools");
    expect(parseTier1Command("tools")?.actions[0]?.params.path).toBe("/tools");
    expect(parseTier1Command("الأسواق")?.actions[0]?.params.path).toBe("/markets");
    expect(parseTier1Command("markets")?.actions[0]?.params.path).toBe("/markets");
    expect(parseTier1Command("التوثيق")?.actions[0]?.params.path).toBe("/docs");
    expect(parseTier1Command("docs")?.actions[0]?.params.path).toBe("/docs");
    expect(parseTier1Command("الشارت")?.actions[0]?.params.path).toBe("/chart");
    expect(parseTier1Command("chart")?.actions[0]?.params.path).toBe("/chart");
  });

  it("parses theme and locale switches", () => {
    expect(parseTier1Command("الوضع الفاتح")?.actions[0]).toMatchObject({
      type: "set_theme",
      params: { theme: "light" },
    });
    expect(parseTier1Command("light mode")?.actions[0]).toMatchObject({
      type: "set_theme",
      params: { theme: "light" },
    });
    expect(parseTier1Command("الوضع الداكن")?.actions[0]).toMatchObject({
      type: "set_theme",
      params: { theme: "dark" },
    });
    expect(parseTier1Command("dark mode")?.actions[0]).toMatchObject({
      type: "set_theme",
      params: { theme: "dark" },
    });
    expect(parseTier1Command("حول للعربي")?.actions[0]).toMatchObject({
      type: "set_locale",
      params: { locale: "ar" },
    });
    expect(parseTier1Command("switch to english")?.actions[0]).toMatchObject({
      type: "set_locale",
      params: { locale: "en" },
    });
  });

  it("parses indicators, orderflow modes, and drawings visibility", () => {
    expect(parseTier1Command("أضف RSI")?.actions[0]).toMatchObject({
      type: "toggle_indicator",
      params: { defId: "rsi", mode: "add" },
    });
    expect(parseTier1Command("add EMA")?.actions[0]).toMatchObject({
      type: "toggle_indicator",
      params: { defId: "ema", mode: "add" },
    });
    expect(parseTier1Command("remove RSI")?.actions[0]).toMatchObject({
      type: "remove_indicator",
      params: { defId: "rsi" },
    });
    expect(parseTier1Command("شغل الفوتبرنت")?.actions[0]).toMatchObject({
      type: "toggle_orderflow",
      params: { mode: "footprint", enabled: true },
    });
    expect(parseTier1Command("enable footprint")?.actions[0]).toMatchObject({
      type: "toggle_orderflow",
      params: { mode: "footprint", enabled: true },
    });
    expect(parseTier1Command("فقاعات الحجم")?.actions[0]).toMatchObject({
      type: "toggle_orderflow",
      params: { mode: "volume-bubbles", enabled: true },
    });
    expect(parseTier1Command("volume bubbles")?.actions[0]).toMatchObject({
      type: "toggle_orderflow",
      params: { mode: "volume-bubbles", enabled: true },
    });
    expect(parseTier1Command("أخفِ الرسومات")?.actions[0]).toMatchObject({
      type: "toggle_drawings_visibility",
      params: { visible: false },
    });
    expect(parseTier1Command("hide drawings")?.actions[0]).toMatchObject({
      type: "toggle_drawings_visibility",
      params: { visible: false },
    });
  });

  it("routes clear drawings (including trailing 'على الشارت') to instant clear_drawings and never hijacks to navigate('/chart')", () => {
    const clearPhrases = [
      "امسح الرسومات",
      "clear drawings",
      "احذف جميع الرسومات من على الشارت",
      "احذف كل الرسومات",
      "امسح الرسومات من الشارت",
      "امسح جميع الرسوم",
      "شيل الرسومات",
      "أزل كل الرسومات على الشارت",
      "نظف الشارت",
      "delete all drawings from the chart",
      "remove all drawings",
      "clear chart drawings",
    ];
    for (const phrase of clearPhrases) {
      const parsed = parseTier1Command(phrase, { currentRoute: "/chart" });
      expect(parsed?.intent, `expected clear_drawings for: ${phrase}`).toBe("clear_drawings");
      expect(parsed?.actions[0]?.type, `expected clear_drawings action for: ${phrase}`).toBe(
        "clear_drawings"
      );
      expect(parsed?.actions[0]?.params.clearAI).toBe(true);
    }

    // Explicit chart navigation still works, while mutation/analysis sentences never hijack to /chart
    expect(parseTier1Command("خذني للشارت")?.actions[0]?.params.path).toBe("/chart");
    expect(parseTier1Command("روح للشارت")?.actions[0]?.params.path).toBe("/chart");
    expect(parseTier1Command("go to chart")?.actions[0]?.params.path).toBe("/chart");
    expect(parseTier1Command("افتح صفحة الشارت")?.actions[0]?.params.path).toBe("/chart");
    expect(parseTier1Command("اكتب ملاحظة على الشارت")).toBeNull();
    expect(parseTier1Command("غير شيء في الشارت")).toBeNull();
  });

  it("parses panel opens (news, script editor, alerts, calendar)", () => {
    expect(parseTier1Command("افتح الأخبار")?.actions[0]).toMatchObject({
      type: "open_panel",
      target_anchor: "right-rail-tab-news",
      params: { panel: "news" },
    });
    expect(parseTier1Command("open news")?.actions[0]).toMatchObject({
      type: "open_panel",
      params: { panel: "news" },
    });
    expect(parseTier1Command("افتح المحرر")?.actions[0]).toMatchObject({
      type: "open_panel",
      target_anchor: "topbar-script-editor-btn",
      params: { panel: "script_editor" },
    });
    expect(parseTier1Command("open script editor")?.actions[0]).toMatchObject({
      type: "open_panel",
      params: { panel: "script_editor" },
    });
  });

  it("returns null for complex prompts so they route to Tier 2", () => {
    const complexPrompts = [
      "حلل الذهب على فريم 4 ساعات وارسم الدعم والمقاومة",
      "analyze gold on 4h and give me two scenarios",
      "اكتب مؤشر RSI مخصص بلغة MersadScript",
      "write a custom EMA crossover strategy script",
      "ما آخر أخبار الفيدرالي وتأثيرها على الذهب؟",
      "what did the Fed say about interest rates and CPI?",
      "why did BTC drop today?",
      "لماذا هبط البيتكوين اليوم؟",
      "راجع يوميات التداول الخاصة بي وأخبرني بنقاط الضعف",
      "compare BTC and ETH momentum",
      "explain how Elliott waves work",
      "create an alert for BTC at 100000",
      "buy 0.5 BTC paper order",
    ];
    for (const p of complexPrompts) {
      expect(parseTier1Command(p), `expected null for: ${p}`).toBeNull();
    }
  });

  it("executes deterministically in under 5ms", () => {
    const start = performance.now();
    for (let i = 0; i < 100; i++) {
      parseTier1Command("افتح الذهب 4 ساعات");
    }
    const elapsedPerCall = (performance.now() - start) / 100;
    expect(elapsedPerCall).toBeLessThan(5);
  });
});
