"use client";

import * as React from "react";
import { getApiBaseUrl } from "@/lib/api";

export interface SiteConfig {
  require_auth_for_app: boolean;
  allow_guest_demo: boolean;
  require_invite_code: boolean;
  approval_required_on_signup: boolean;
  maintenance_mode: boolean;
  maintenance_message_ar: string;
  maintenance_message_en: string;
  announcement_enabled: boolean;
  announcement_type: "info" | "warning" | "success" | "danger";
  announcement_ar: string;
  announcement_en: string;
  ai_limits_json: { free: number; pro: number; premium: number; [key: string]: number };
  feature_flags_json: {
    ai: boolean;
    store: boolean;
    challenges: boolean;
    pro_js: boolean;
    live: boolean;
    public_market_api: boolean;
    [key: string]: boolean;
  };
  supabase_configured?: boolean;
}

export const DEFAULT_SITE_CONFIG: SiteConfig = {
  require_auth_for_app: true,
  allow_guest_demo: false,
  require_invite_code: false,
  approval_required_on_signup: false,
  maintenance_mode: false,
  maintenance_message_ar: "الموقع تحت الصيانة مؤقتاً، سنعود قريباً.",
  maintenance_message_en: "MersadX is undergoing brief maintenance and will be back shortly.",
  announcement_enabled: false,
  announcement_type: "info",
  announcement_ar: "",
  announcement_en: "",
  ai_limits_json: { free: 10, pro: 50, premium: 500 },
  feature_flags_json: {
    ai: true,
    store: true,
    challenges: true,
    pro_js: true,
    live: true,
    public_market_api: false,
  },
};

interface SiteConfigContextValue {
  siteConfig: SiteConfig;
  siteConfigLoading: boolean;
  refreshSiteConfig: () => Promise<void>;
}

const SiteConfigContext = React.createContext<SiteConfigContextValue>({
  siteConfig: DEFAULT_SITE_CONFIG,
  siteConfigLoading: false,
  refreshSiteConfig: async () => {},
});

export function SiteConfigProvider({ children }: { children: React.ReactNode }) {
  const [siteConfig, setSiteConfig] = React.useState<SiteConfig>(DEFAULT_SITE_CONFIG);
  const [siteConfigLoading, setSiteConfigLoading] = React.useState(true);

  const refreshSiteConfig = React.useCallback(async () => {
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/v1/site-config`, {
        cache: "no-store",
      });
      if (res.ok) {
        const data = (await res.json()) as Partial<SiteConfig>;
        setSiteConfig({
          ...DEFAULT_SITE_CONFIG,
          ...data,
          ai_limits_json: {
            ...DEFAULT_SITE_CONFIG.ai_limits_json,
            ...(data.ai_limits_json ?? {}),
          },
          feature_flags_json: {
            ...DEFAULT_SITE_CONFIG.feature_flags_json,
            ...(data.feature_flags_json ?? {}),
          },
        });
      }
    } catch {
      // Retain fail-closed launch defaults on transient offline errors
    } finally {
      setSiteConfigLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void refreshSiteConfig();
  }, [refreshSiteConfig]);

  const value = React.useMemo(
    () => ({ siteConfig, siteConfigLoading, refreshSiteConfig }),
    [siteConfig, siteConfigLoading, refreshSiteConfig]
  );

  return <SiteConfigContext.Provider value={value}>{children}</SiteConfigContext.Provider>;
}

export function useSiteConfig() {
  return React.useContext(SiteConfigContext);
}
