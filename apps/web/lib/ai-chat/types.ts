import type * as React from "react";
import type { Timeframe } from "@/lib/stores/market-store";

export type ExecutionMode = "guided" | "instant";

export type ChatActionType =
  | "navigate"
  | "set_symbol"
  | "set_timeframe"
  | "set_theme"
  | "set_locale"
  | "set_ai_schools"
  | "toggle_indicator"
  | "remove_indicator"
  | "clear_indicators"
  | "toggle_orderflow"
  | "toggle_drawings_visibility"
  | "clear_drawings"
  | "clear_ai_drawings"
  | "undo_drawings"
  | "set_chart_type"
  | "set_layout"
  | "watchlist_add"
  | "watchlist_remove"
  | "chart_view_action"
  | "open_panel"
  | "auto_draw_analysis"
  | "open_script_editor"
  | "apply_screener_filter"
  | "start_tour"
  | "create_alert"
  | "place_paper_order"
  | "draft_alert"
  | "draft_paper_order"
  | "request_clear_drawings"
  | "reset_paper_account";

export interface ChatAction {
  type: ChatActionType;
  target_anchor?: string | null;
  label_ar?: string;
  label_en?: string;
  params: Record<string, unknown>;
}

export interface ChatCitation {
  title: string;
  source: string;
  published_at: string;
  url?: string | null;
  kind: "news" | "macro";
}

export interface ScriptPayload {
  title: string;
  language: "mersadscript" | "js_wasm";
  code: string;
  overlay: boolean;
  auto_run: boolean;
  auto_add_to_chart: boolean;
}

export interface ConfirmationPayload {
  kind: "create_alert" | "place_paper_order" | "destructive";
  title_ar: string;
  title_en: string;
  summary_ar: string;
  summary_en: string;
  action: ChatAction;
}

export interface SchoolFindingStructure {
  name: string;
  direction?: string;
  prices?: number[];
  note?: string;
}

export interface SchoolFinding {
  school: string;
  status: "detected" | "no_pattern";
  bias: string;
  confidence: number;
  structures: SchoolFindingStructure[];
}

export interface CompactChartSnapshot {
  symbol: string;
  timeframe: string;
  lastPrice: number;
  changePct24h?: number;
  bias: "bullish" | "bearish" | "neutral" | "mixed";
  confidence: number;
  trend: "bullish" | "bearish";
  requestedSchools: string[];
  schoolFindings: SchoolFinding[];
  topLevels: Array<{
    kind: string;
    price: number;
    high?: number;
    low?: number;
    label: string;
  }>;
  liquidity: Array<{ kind: string; price: number }>;
  consensusSummary: {
    bullVotes: number;
    bearVotes: number;
    neutralVotes: number;
  };
  bullCase: { trigger: number; target: number; invalidation: number } | null;
  bearCase: { trigger: number; target: number; invalidation: number } | null;
  activeIndicators: string[];
}

export interface ActiveScriptContext {
  title?: string;
  language: "mersadscript" | "js_wasm";
  code: string;
}

export interface ChatHistoryTurn {
  role: "user" | "assistant";
  content: string;
}

export interface QuantContextDerivatives {
  open_interest_usd?: number;
  oi_change_1h_pct?: number;
  oi_change_4h_pct?: number;
  oi_change_24h_pct?: number;
  oi_to_mcap_pct?: number;
  funding_rate?: number;
  funding_annualized_pct?: number;
  basis_pct?: number;
  spot_perp_vol_ratio?: number;
  global_ls_ratio?: number;
  top_accounts_ls_ratio?: number;
  top_positions_ls_ratio?: number;
  whale_retail_divergence?: number;
  taker_buy_sell_ratio?: number;
  exchange_source?: string;
}

export interface QuantContextDriver {
  feature: string;
  label_ar?: string;
  label_en?: string;
  z_score?: number;
  market_rank?: number;
  contribution_atr?: number;
}

export interface QuantContextPayload {
  symbol: string;
  timeframe: string;
  direction: "long" | "short" | "neutral";
  is_actionable: boolean;
  expected_value_atr?: number;
  ev_lcb?: number;
  win_prob_long?: number;
  win_prob_short?: number;
  expected_mfe_atr?: number;
  expected_mae_atr?: number;
  effective_neighbors?: number;
  dominant_regime?: string;
  regime_probs?: Record<string, number>;
  top_drivers?: QuantContextDriver[];
  derivatives?: QuantContextDerivatives;
}

export interface AIChatRequest {
  message: string;
  locale: "ar" | "en";
  route: string;
  symbol?: string | null;
  timeframe?: Timeframe | string | null;
  history: ChatHistoryTurn[];
  chart_snapshot?: CompactChartSnapshot | null;
  quant_context?: QuantContextPayload | null;
  journal_summary?: Record<string, unknown> | null;
  active_script?: ActiveScriptContext | null;
  mode?: "chat" | "script_repair" | "chart_followup";
  repair_attempt?: number;
}

export interface AIChatResponse {
  reply: string;
  disclaimer?: string | null;
  actions: ChatAction[];
  citations: ChatCitation[];
  script_payload?: ScriptPayload | null;
  confirmation_required?: ConfirmationPayload | null;
  quota_remaining: number;
  provider?: string | null;
}

export type ChatMessageTier = "tier1" | "tier2" | "system";
export type ConfirmationStatus = "pending" | "confirmed" | "cancelled";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: number;
  tier?: ChatMessageTier;
  disclaimer?: string | null;
  actions?: ChatAction[];
  citations?: ChatCitation[];
  scriptPayload?: ScriptPayload | null;
  confirmationRequired?: ConfirmationPayload | null;
  confirmationStatus?: ConfirmationStatus;
  quotaRemaining?: number;
  provider?: string | null;
  isError?: boolean;
}

export interface GhostCursorState {
  visible: boolean;
  x: number;
  y: number;
  label: string;
  clicking: boolean;
  targetAnchor: string | null;
  instant: boolean;
}

export interface ActionExecutionContext {
  currentRoute: string;
  locale: "ar" | "en";
  navigate: (path: string) => void;
  setTheme: (theme: "dark" | "light") => void;
  setLocale: (locale: "ar" | "en") => void;
  tx: (ar: string, en: string) => string;
}

export type Tier2TransportFn = (
  prompt: string,
  context: ActionExecutionContext,
  history: ChatHistoryTurn[]
) => Promise<AIChatResponse>;

export type ActionExecutorResult = {
  ok: boolean;
  messageAr?: string;
  messageEn?: string;
  gated?: boolean;
};

export type ActionExecutorFn = (
  action: ChatAction,
  context: ActionExecutionContext
) => Promise<ActionExecutorResult | void> | ActionExecutorResult | void;

export type ChatSlotName =
  | "news_citation"
  | "confirmation_card"
  | "voice_input"
  | "walkthrough_tour";

export interface ChatSlotProps {
  news_citation: { citations: ChatCitation[]; locale: "ar" | "en" };
  confirmation_card: {
    messageId: string;
    payload: ConfirmationPayload;
    status: ConfirmationStatus;
    locale: "ar" | "en";
    onConfirm: () => void;
    onCancel: () => void;
  };
  voice_input: {
    locale: "ar" | "en";
    disabled?: boolean;
    value?: string;
    stopSignal?: number;
    onTranscript: (text: string) => void;
    onAutoSubmit?: (text: string) => void;
    onListeningChange?: (listening: boolean) => void;
  };
  walkthrough_tour: {
    locale: "ar" | "en";
  };
}

export type ChatSlotRenderer<K extends ChatSlotName = ChatSlotName> = (
  props: ChatSlotProps[K]
) => React.ReactNode;

export interface Tier1ParseResult {
  intent:
    | "symbol_timeframe"
    | "navigate"
    | "theme"
    | "locale"
    | "school_switch"
    | "indicator"
    | "clear_indicators"
    | "orderflow"
    | "chart_type"
    | "layout"
    | "watchlist"
    | "chart_view"
    | "drawings_visibility"
    | "clear_drawings"
    | "clear_ai_drawings"
    | "undo_drawings"
    | "open_panel"
    | "screener_filter";
  actions: ChatAction[];
  replyAr: string;
  replyEn: string;
}
