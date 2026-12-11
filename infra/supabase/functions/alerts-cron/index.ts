// Supabase Edge Function scheduled externally (e.g. every 1 minute using Supabase Cron / pg_cron)
// Triggers the always-on FastAPI alert evaluation cycle cleanly so alerts never depend on browser tabs.

import { serve } from "https://deno.land/std@0.224.0/http/server.ts";

serve(async (req: Request) => {
  if (req.method !== "POST" && req.method !== "GET") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { "Content-Type": "application/json" },
    });
  }

  const apiBase = (Deno.env.get("MERSADX_API_URL") ?? "").replace(/\/+$/, "");
  const cronSecret = (Deno.env.get("CRON_SECRET") ?? "").trim();
  if (!apiBase || !cronSecret) {
    return new Response(
      JSON.stringify({ ok: false, error: "MERSADX_API_URL or CRON_SECRET not configured" }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }

  const xCron = (req.headers.get("x-cron-secret") ?? "").trim();
  const bearer = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (xCron !== cronSecret && bearer !== cronSecret) {
    return new Response(JSON.stringify({ ok: false, error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const upstream = await fetch(`${apiBase}/api/v1/alerts/evaluate-due`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Cron-Secret": cronSecret,
    },
    body: JSON.stringify({ trigger: "supabase-edge-cron" }),
  });

  const bodyText = await upstream.text();
  return new Response(bodyText, {
    status: upstream.status,
    headers: { "Content-Type": "application/json" },
  });
});
