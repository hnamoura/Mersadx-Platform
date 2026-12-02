# UI & Feature Inventory — MersadX (مرصاد إكس)

## 1. Design System & RTL/LTR Rules
*   **Default Locale:** Arabic (`<html lang="ar" dir="rtl" data-theme="dark">`), with instant toggle to English (`lang="en" dir="ltr"`).
*   **Color Tokens:** Dark terminal surface (`--bg`, `--surface`, `--surface-2`, `--border`, `--text`, `--muted`, `--accent`).
*   **Logical Spacing:** Always use Tailwind logical classes (`border-s`, `border-e`, `ms-*`, `me-*`) so RTL/LTR mirroring is automatic.

---

## 2. Main Chart Workbench (`/chart`)
Full-viewport terminal shell (`flex h-dvh flex-col overflow-x-clip`):
1.  **Top Bar (`header.mx-top`, `h-12`):**
    *   MersadX logo, Symbol search trigger (`/`), Timeframe selector (`1m, 5m, 15m, 1h, 4h, 1D, 1W`), Chart type selector, **Indicators Modal trigger** (with active count badge), Split-layout selector (`1 / 2 / 4`), **AI Analysis button** (with daily quota badge e.g. `0/10`), Replay mode toggle, Alerts bell, Undo/Redo, Theme & Language switcher.
2.  **Drawing Rail (`aside.mx-rail`, `w-12`, desktop left/right):**
    *   Drawing tools: Crosshair, Trendline, Horizontal/Vertical Ray, Parallel Channel, Fibonacci Retracement, Elliott Wave, Brush, Text/Callout, Price Range, Long/Short Position tool, Magnet mode, Hide/Trash drawings.
3.  **Central Chart Area (`<main>`, `split-box`):**
    *   **KLineChart v10.x** canvas container (`dir="ltr"` internally for price axis).
    *   Floating bottom **Chart Navigation Toolbar** (`chart-nav`: zoom in/out, scroll left/right, reset).
    *   Top-right **Compare Bar** (`compare-bar`: overlay up to 3 comparison symbols).
    *   Top-left **Collapsible Indicator Chip** (`fold-chip`: toggle visibility of active indicator legends).
    *   Bottom-right **Chart Settings Gear** (`chart-gear`).
4.  **Collapsible Watchlist (`w-[300px]` desktop) + Side Panel Rail (`w-11`):**
    *   Drag-to-reorder watchlist with live price & 24h % change, keyboard arrow navigation (`↑`/`↓`), and tabs for Alerts / AI History.
5.  **Footer & Mobile Nav:**
    *   Desktop status bar (`h-7`, connection status, server time).
    *   Mobile bottom navigation (`h-14 md:hidden`) with touch-friendly controls.

---

## 3. Indicators Modal (3-Pane RTL Layout)
*   **Top Bar:** Search input (`/` shortcut, searches by name or abbreviation e.g. `RSI`, `EMA`, `Bollinger`) + Active Indicators chip bar (`على الشارت N` with eye visibility toggle and `×` remove).
*   **Right Sidebar (RTL) / Left Sidebar (LTR):**
    *   **Views:** All (`الكل`), On Chart (`على الشارت`), Favorites (`المفضلة`).
    *   **Sources:** Built-in (`المدمجة`), My Scripts (`سكربتاتي`), Store (`منتجاتي من المتجر`).
    *   **6 Categories (41 Built-in Indicators):**
        1. Trend (`الاتجاه` — 13): MA, EMA, SMA, WMA, BBI, SAR, Ichimoku, SuperTrend, etc.
        2. Momentum (`الزخم` — 13): RSI, MACD, KDJ, Stochastic, CCI, Williams %R, etc.
        3. Volatility (`التذبذب` — 4): Bollinger Bands, ATR, Keltner, Donchian.
        4. Volume (`الحجم` — 6): VOL, OBV, VWAP, MFI, CMF, PVT.
        5. Volume Profile & Order Flow (`ملف الحجم وتدفق الأوامر` — 3): VRVP, Session VP, Delta.
        6. Patterns & Misc (`أنماط ومتنوعة` — 2): Candlestick Patterns, Pivot Points.
*   **Center Pane:** Scrollable indicator list with favorite star, Arabic/English description, and quick `+` add button.
*   **Far Pane:** Live description, formula preview, and parameter inputs for the selected indicator.

---

## 4. Dual-Mode Script Editor Drawer/Modal (`محرر مرصاد`)
*   **Mode Toggle Pill:** `MersadScript (سهل)` vs `Pro JS (متقدم / WASM)`.
*   **AI Script Generator Bar:** Inline prompt input (`"اكتب فكرة المؤشر بالعربية أو الإنجليزية..."`) + **Generate (`توليد بالذكاء الاصطناعي`)** button that populates or modifies the editor code directly.
*   **Editor Toolbar:** New Script (`سكربت جديد`), Examples (`أمثلة`), My Scripts (`سكربتاتي`), Run (`تشغيل` / `Ctrl+Enter`), Save (`حفظ`), Add to Chart (`أضفه إلى الشارت`).
*   **Console & Diagnostics Pane:** Shows syntax errors with line numbers, execution time (ms), and alert logs.

---

## 5. Other Platform Routes
*   **`/intro` & `/`:** Hero section, interactive preview, feature highlights, waitlist/invite signup, and login CTA.
*   **`/ai`:** Dedicated AI Chart Analysis view with school selector (`SMC`, `ICT`, `S/R`, `Fibonacci`), region selection, and structured zone cards.
*   **`/markets` & `/market/[symbol]`:** Asset directory with category tabs, live 24h stats, sparklines, and quick-open in `/chart`.
*   **`/screener`:** Multi-filter table (Min Volume `$1M / $10M / $100M`, Top Gainers/Losers, High Liquidity, Near Daily High/Low) with **URL query param persistence** (`?minVol=10000000&sort=change_desc`).
*   **`/heatmap`:** Live Canvas/SVG Treemap updating every 5s (tile area = 24h Quote Volume, color scale = `-8%` red to `+8%` green), Top 50/100/200 toggle, and Up/Down/Flat breadth counter.
*   **`/features`, `/plans`, `/changelog`:** Static SEO-optimized Next.js pages.
