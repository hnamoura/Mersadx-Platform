"""Shared authentication, active-user caching, site-config cache, and sliding-window rate limits."""

from __future__ import annotations

import logging
import re
import time
import uuid
from collections import deque
from datetime import datetime, timezone
from typing import Any, Awaitable, Callable, Deque, Dict, Optional, Set, Tuple

import httpx
from fastapi import HTTPException

logger = logging.getLogger("mersadx.auth")

SITE_CONFIG_TTL_SEC = 15.0
USER_STATUS_TTL_SEC = 30.0
_MAX_STATUS_CACHE = 10_000
_MAX_RATE_BUCKETS = 5_000

DEFAULT_SITE_CONFIG: Dict[str, Any] = {
    "require_auth_for_app": True,
    "allow_guest_demo": False,
    "require_invite_code": False,
    "approval_required_on_signup": False,
    "maintenance_mode": False,
    "maintenance_message_ar": "الموقع تحت الصيانة مؤقتاً، سنعود قريباً.",
    "maintenance_message_en": "MersadX is undergoing brief maintenance and will be back shortly.",
    "announcement_enabled": False,
    "announcement_type": "info",
    "announcement_ar": "",
    "announcement_en": "",
    "ai_limits_json": {"free": 10, "pro": 50, "premium": 500},
    "feature_flags_json": {
        "ai": True,
        "store": True,
        "challenges": True,
        "pro_js": True,
        "live": True,
        "public_market_api": False,
    },
}

_SITE_CONFIG_CACHE: Optional[Tuple[float, Dict[str, Any]]] = None
_USER_STATUS_CACHE: Dict[str, Tuple[float, Dict[str, Any]]] = {}

AI_RATE_BUCKETS: Dict[str, Deque[float]] = {}
PRIVATE_EXEC_RATE_BUCKETS: Dict[str, Deque[float]] = {}
MARKET_RATE_BUCKETS: Dict[str, Deque[float]] = {}
INTRO_PREVIEW_RATE_BUCKETS: Dict[str, Deque[float]] = {}
AUTH_RATE_BUCKETS: Dict[str, Deque[float]] = {}
CHALLENGE_RATE_BUCKETS: Dict[str, Deque[float]] = {}
WEBHOOK_RATE_BUCKETS: Dict[str, Deque[float]] = {}
SUPPORT_RATE_BUCKETS: Dict[str, Deque[float]] = {}


def parse_admin_emails(raw: str) -> Set[str]:
    return {e.strip().lower() for e in (raw or "").split(",") if e.strip()}


def is_valid_uuid(val: Any) -> bool:
    if not val:
        return False
    try:
        uuid.UUID(str(val).strip())
        return True
    except (ValueError, TypeError, AttributeError):
        return False


def _parse_iso_ts(raw: Any) -> Optional[datetime]:
    if not raw or not isinstance(raw, str):
        return None
    try:
        cleaned = raw.strip().replace("Z", "+00:00")
        dt = datetime.fromisoformat(cleaned)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except Exception:
        return None


def invalidate_site_config_cache() -> None:
    global _SITE_CONFIG_CACHE
    _SITE_CONFIG_CACHE = None


def invalidate_user_status_cache(user_id: Optional[str] = None) -> None:
    if user_id is None:
        _USER_STATUS_CACHE.clear()
    else:
        _USER_STATUS_CACHE.pop(str(user_id), None)


def check_sliding_window(
    buckets: Dict[str, Deque[float]],
    key: str,
    limit: int,
    window_sec: float,
    detail: str,
) -> None:
    now = time.monotonic()
    bucket = buckets.get(key)
    if bucket is not None:
        while bucket and (now - bucket[0]) > window_sec:
            bucket.popleft()
    if len(buckets) > 128:
        # Amortized stale-bucket eviction: inspect a small slice per call instead of O(N) scan
        checked = 0
        for k in list(buckets.keys()):
            if checked >= 32:
                break
            checked += 1
            if k == key:
                continue
            b = buckets.get(k)
            if not b or (now - b[-1]) > window_sec:
                buckets.pop(k, None)
    if key not in buckets and len(buckets) >= _MAX_RATE_BUCKETS:
        buckets.pop(next(iter(buckets)), None)
    bucket = buckets.setdefault(key, deque())
    if len(bucket) >= limit:
        raise HTTPException(status_code=429, detail=detail)
    bucket.append(now)


def extract_client_ip(headers: Any, client_host: Optional[str]) -> str:
    xff = (headers.get("x-forwarded-for") if headers else "") or ""
    if isinstance(xff, str) and xff.strip():
        return xff.split(",")[-1].strip()
    return client_host or "unknown"


def _merge_site_config(row: Optional[Dict[str, Any]], supabase_configured: bool) -> Dict[str, Any]:
    out = dict(DEFAULT_SITE_CONFIG)
    out["ai_limits_json"] = dict(DEFAULT_SITE_CONFIG["ai_limits_json"])
    out["feature_flags_json"] = dict(DEFAULT_SITE_CONFIG["feature_flags_json"])
    if isinstance(row, dict):
        for k in (
            "require_auth_for_app",
            "allow_guest_demo",
            "require_invite_code",
            "approval_required_on_signup",
            "maintenance_mode",
            "maintenance_message_ar",
            "maintenance_message_en",
            "announcement_enabled",
            "announcement_type",
            "announcement_ar",
            "announcement_en",
        ):
            if k in row and row[k] is not None:
                out[k] = row[k]
        if isinstance(row.get("ai_limits_json"), dict):
            out["ai_limits_json"].update(row["ai_limits_json"])
        if isinstance(row.get("feature_flags_json"), dict):
            out["feature_flags_json"].update(row["feature_flags_json"])
    out["supabase_configured"] = supabase_configured
    return out


async def get_site_config(
    supabase_url: str,
    service_role_key: str,
    anon_key: str,
) -> Dict[str, Any]:
    """Fetch public site_settings singleton with a 15-second bounded cache."""
    global _SITE_CONFIG_CACHE
    now = time.monotonic()
    if _SITE_CONFIG_CACHE is not None:
        exp, cached = _SITE_CONFIG_CACHE
        if now < exp:
            return cached

    configured = bool(supabase_url and (service_role_key or anon_key))
    if not configured:
        cfg = _merge_site_config(None, False)
        _SITE_CONFIG_CACHE = (now + SITE_CONFIG_TTL_SEC, cfg)
        return cfg

    api_key = service_role_key or anon_key
    row: Optional[Dict[str, Any]] = None
    ttl = SITE_CONFIG_TTL_SEC
    try:
        async with httpx.AsyncClient(timeout=6.0) as client:
            resp = await client.get(
                f"{supabase_url.rstrip('/')}/rest/v1/site_settings",
                headers={
                    "apikey": api_key,
                    "Authorization": f"Bearer {api_key}",
                },
                params={"id": "eq.1", "select": "*"},
            )
            if resp.status_code == 200:
                rows = resp.json() or []
                if rows and isinstance(rows[0], dict):
                    row = rows[0]
            else:
                ttl = 2.0
    except Exception:
        ttl = 2.0

    cfg = _merge_site_config(row, True)
    _SITE_CONFIG_CACHE = (now + ttl, cfg)
    return cfg


async def ensure_and_bootstrap_profile(
    user_id: str,
    token: Dict[str, Any],
    access_token: Optional[str],
    supabase_url: str,
    service_role_key: str,
    anon_key: str,
    fetch_profile_fn: Callable[[str, Optional[str]], Awaitable[Optional[Dict[str, Any]]]],
    admin_emails: Set[str],
) -> Optional[Dict[str, Any]]:
    """Fetch profile (cached or fresh) and run idempotent ADMIN_EMAILS promotion & expiry check."""
    profile = await fetch_profile_fn(user_id, access_token)
    token_email = str(token.get("email") or "").strip().lower()
    prof_email = str((profile or {}).get("email") or "").strip().lower()
    resolved_email = token_email or prof_email

    # Auto-reactivate expired temporary suspension
    if profile and profile.get("status") == "suspended":
        susp_dt = _parse_iso_ts(profile.get("suspended_until"))
        if susp_dt and susp_dt <= datetime.now(timezone.utc):
            if supabase_url and service_role_key:
                try:
                    async with httpx.AsyncClient(timeout=8.0) as client:
                        await client.patch(
                            f"{supabase_url.rstrip('/')}/rest/v1/profiles",
                            headers={
                                "apikey": service_role_key,
                                "Authorization": f"Bearer {service_role_key}",
                                "Content-Type": "application/json",
                            },
                            params={"id": f"eq.{user_id}"},
                            json={"status": "active", "suspended_until": None},
                        )
                except Exception as exc:
                    logger.warning("expired suspension clear failed for %s: %s", user_id, exc)
            profile = {**profile, "status": "active", "suspended_until": None}

    # Bootstrap admin promotion from ADMIN_EMAILS when verified token matches
    if resolved_email and resolved_email in admin_emails and supabase_url and service_role_key:
        if not profile:
            meta = token.get("user_metadata") if isinstance(token.get("user_metadata"), dict) else {}
            display_name = (
                meta.get("display_name")
                or meta.get("full_name")
                or meta.get("name")
                or resolved_email.split("@")[0]
            )
            try:
                async with httpx.AsyncClient(timeout=8.0) as client:
                    resp = await client.post(
                        f"{supabase_url.rstrip('/')}/rest/v1/profiles",
                        headers={
                            "apikey": service_role_key,
                            "Authorization": f"Bearer {service_role_key}",
                            "Content-Type": "application/json",
                            "Prefer": "resolution=merge-duplicates,return=representation",
                        },
                        json={
                            "id": user_id,
                            "email": resolved_email,
                            "display_name": str(display_name)[:80],
                            "role": "admin",
                            "status": "active",
                        },
                    )
                    if resp.status_code in (200, 201) and (resp.json() or []):
                        profile = resp.json()[0]
                        invalidate_user_status_cache(user_id)
            except Exception as exc:
                logger.warning("admin profile create failed for %s: %s", user_id, exc)
        elif profile.get("role") != "admin" or profile.get("status") != "active" or profile.get("email") != resolved_email:
            try:
                async with httpx.AsyncClient(timeout=8.0) as client:
                    resp = await client.patch(
                        f"{supabase_url.rstrip('/')}/rest/v1/profiles",
                        headers={
                            "apikey": service_role_key,
                            "Authorization": f"Bearer {service_role_key}",
                            "Content-Type": "application/json",
                            "Prefer": "return=representation",
                        },
                        params={"id": f"eq.{user_id}"},
                        json={
                            "role": "admin",
                            "status": "active",
                            "email": resolved_email,
                            "suspended_until": None,
                        },
                    )
                    if resp.status_code == 200 and (resp.json() or []):
                        profile = resp.json()[0]
                        invalidate_user_status_cache(user_id)
            except Exception as exc:
                logger.warning("admin promotion failed for %s: %s", user_id, exc)

    if profile is not None:
        now = time.monotonic()
        if len(_USER_STATUS_CACHE) >= _MAX_STATUS_CACHE:
            _USER_STATUS_CACHE.pop(next(iter(_USER_STATUS_CACHE)), None)
        _USER_STATUS_CACHE[str(user_id)] = (now + USER_STATUS_TTL_SEC, dict(profile))
    return profile


def check_token_not_force_logged_out(profile: Optional[Dict[str, Any]], token: Dict[str, Any]) -> None:
    if not profile:
        return
    force_dt = _parse_iso_ts(profile.get("force_logout_at"))
    if force_dt is None:
        return
    iat = token.get("iat")
    try:
        iat_sec = float(iat) if iat is not None else 0.0
    except (TypeError, ValueError):
        iat_sec = 0.0
    if iat_sec < force_dt.timestamp():
        raise HTTPException(
            status_code=401,
            detail="Session was signed out by an administrator; please sign in again",
        )


def assert_profile_active(profile: Dict[str, Any], token: Dict[str, Any]) -> None:
    check_token_not_force_logged_out(profile, token)
    status = str(profile.get("status") or "active").lower()
    if status == "banned":
        reason = profile.get("ban_reason") or "Account has been banned"
        raise HTTPException(status_code=403, detail=f"Account banned: {reason}")
    if status == "suspended":
        until_dt = _parse_iso_ts(profile.get("suspended_until"))
        if until_dt is None or until_dt > datetime.now(timezone.utc):
            reason = profile.get("ban_reason") or "Account is temporarily suspended"
            raise HTTPException(status_code=403, detail=f"Account suspended: {reason}")
    if status == "pending_invite":
        raise HTTPException(status_code=403, detail="Invite code redemption required")
    if status == "pending":
        raise HTTPException(status_code=403, detail="Account pending admin approval")
    if status != "active":
        raise HTTPException(status_code=403, detail="Account is not active")


async def enforce_active_user(
    token: Dict[str, Any],
    authorization: Optional[str],
    *,
    supabase_url: str,
    service_role_key: str,
    anon_key: str,
    fetch_profile_fn: Callable[[str, Optional[str]], Awaitable[Optional[Dict[str, Any]]]],
    admin_emails: Set[str],
) -> Dict[str, Any]:
    """Verify user status using 30s cache, enforcing active status, suspension, ban, and force logout."""
    user_id = str(token.get("sub") or "").strip()
    if not user_id:
        raise HTTPException(status_code=401, detail="Invalid token subject")

    access_token = (
        authorization[7:]
        if authorization and authorization.startswith("Bearer ")
        else None
    )

    now = time.monotonic()
    cached_entry = _USER_STATUS_CACHE.get(user_id)
    profile: Optional[Dict[str, Any]] = None
    if cached_entry and now < cached_entry[0]:
        profile = cached_entry[1]
    else:
        profile = await ensure_and_bootstrap_profile(
            user_id,
            token,
            access_token,
            supabase_url,
            service_role_key,
            anon_key,
            fetch_profile_fn,
            admin_emails,
        )

    if not profile:
        if supabase_url and (service_role_key or anon_key):
            raise HTTPException(status_code=403, detail="User profile not found")
        return token

    assert_profile_active(profile, token)
    enriched = dict(token)
    enriched["_profile"] = profile
    return enriched


async def enforce_platform_access(
    supabase_url: str,
    service_role_key: str,
    anon_key: str,
    *,
    feature_key: Optional[str] = None,
    user: Optional[Dict[str, Any]] = None,
) -> None:
    """Enforce admin-configured maintenance_mode and feature_flags_json for non-admin callers."""
    profile = (user or {}).get("_profile") if isinstance(user, dict) else None
    role = str((profile or {}).get("role") or "user").lower()
    if role == "admin":
        return
    cfg = await get_site_config(supabase_url, service_role_key, anon_key)
    if cfg.get("maintenance_mode"):
        msg = cfg.get("maintenance_message_en") or "MersadX is temporarily under maintenance"
        raise HTTPException(status_code=503, detail=str(msg))
    if feature_key:
        flags = cfg.get("feature_flags_json") or {}
        if flags.get(feature_key) is False:
            raise HTTPException(
                status_code=403,
                detail=f"Feature '{feature_key}' is currently disabled by administrator",
            )
