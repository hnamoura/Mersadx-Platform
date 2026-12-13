"""MersadX Admin API — Full 8-Tab Platform Control Center ($0 Architecture).

All routes require an authenticated Supabase JWT whose profile role is 'admin'
and status is 'active' (enforced by ``require_admin`` -> 403 for non-admins,
supporting ADMIN_EMAILS auto-promotion). Service role requests bypass RLS on
the server and are never exposed to the browser.
"""

from __future__ import annotations

import asyncio
import html
import logging
import os
import re
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

import httpx
from fastapi import APIRouter, Depends, Header, HTTPException, Query
from pydantic import BaseModel, Field

import main as _main_mod
from alerts_worker import run_due_alerts_cycle
from auth_core import (
    DEFAULT_SITE_CONFIG,
    check_token_not_force_logged_out,
    ensure_and_bootstrap_profile,
    invalidate_site_config_cache,
    invalidate_user_status_cache,
    is_valid_uuid,
)

# Re-export symbols expected by unit tests and callers
SUPABASE_URL = _main_mod.SUPABASE_URL
SUPABASE_SERVICE_ROLE_KEY = _main_mod.SUPABASE_SERVICE_ROLE_KEY
verify_supabase_jwt = _main_mod.verify_supabase_jwt
fetch_profile = _main_mod.fetch_profile

logger = logging.getLogger("mersadx.admin")

router = APIRouter(prefix="/api/v1/admin", tags=["admin"])

VALID_PLAN_TIERS = ("free", "pro", "premium")
VALID_ROLES = ("user", "admin")
VALID_USER_STATUSES = ("active", "pending", "pending_invite", "suspended", "banned")
VALID_TICKET_STATUSES = ("open", "in_progress", "resolved", "closed")
VALID_SCRIPT_MOD_STATUSES = ("pending", "approved", "rejected")
VALID_PREDICTION_STATUSES = ("open", "hit_target", "stopped", "closed")
VALID_ANNOUNCEMENT_TYPES = ("info", "warning", "success", "danger")
_SAFE_CODE_RE = re.compile(r"^[A-Za-z0-9_-]{2,64}$")


def _sb_url() -> str:
    return (_main_mod.SUPABASE_URL or SUPABASE_URL or "").rstrip("/")


def _sb_srv_key() -> str:
    return _main_mod.SUPABASE_SERVICE_ROLE_KEY or SUPABASE_SERVICE_ROLE_KEY or ""


def _validate_uuid(value: str, label: str = "id") -> str:
    clean = (value or "").strip()
    try:
        return str(uuid.UUID(clean))
    except (ValueError, AttributeError, TypeError):
        raise HTTPException(status_code=400, detail=f"Invalid {label}")


def _validate_invite_code_path(value: str) -> str:
    clean = (value or "").strip().upper()
    if not _SAFE_CODE_RE.match(clean):
        raise HTTPException(status_code=400, detail="Invalid invite code")
    return clean


# ── Dependency: require authenticated active admin ──────────────────────────
async def require_admin(authorization: Optional[str] = Header(None)) -> Dict[str, Any]:
    token = await asyncio.to_thread(verify_supabase_jwt, authorization)
    user_id = str(token.get("sub") or "").strip()
    if not user_id:
        raise HTTPException(status_code=401, detail="Invalid token")

    access_token = (
        authorization[7:]
        if authorization and authorization.startswith("Bearer ")
        else None
    )

    supa_url = _sb_url()
    srv_key = _sb_srv_key()
    if fetch_profile is not _main_mod.fetch_profile:
        profile = await fetch_profile(user_id, access_token)
    else:
        profile = await ensure_and_bootstrap_profile(
            user_id,
            token,
            access_token,
            supa_url,
            srv_key,
            _main_mod.SUPABASE_ANON_KEY,
            fetch_profile,
            _main_mod.get_admin_emails(),
        )

    if profile:
        check_token_not_force_logged_out(profile, token)
    role = (profile or {}).get("role", "user")
    status = (profile or {}).get("status", "active")
    if role != "admin" or status != "active":
        raise HTTPException(status_code=403, detail="Admin access required")
    enriched = dict(token)
    enriched["_profile"] = profile
    return enriched


# ── Supabase service-role helpers ───────────────────────────────────────────
def _admin_headers(prefer: Optional[str] = None) -> Dict[str, str]:
    supa_url = _sb_url()
    srv_key = _sb_srv_key()
    if not supa_url or not srv_key:
        raise HTTPException(status_code=500, detail="Admin API not configured")
    headers = {
        "apikey": srv_key,
        "Authorization": f"Bearer {srv_key}",
        "Content-Type": "application/json",
    }
    if prefer:
        headers["Prefer"] = prefer
    return headers


def _parse_total(resp: httpx.Response) -> Optional[int]:
    content_range = resp.headers.get("Content-Range")
    if content_range and "/" in content_range:
        try:
            tail = content_range.split("/")[1]
            return None if tail == "*" else int(tail)
        except (ValueError, IndexError):
            return None
    return None


async def _admin_get(
    path: str, params: Optional[Dict[str, Any]] = None, prefer: Optional[str] = None
):
    base = _sb_url()
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.get(
            f"{base}/rest/v1/{path}", params=params, headers=_admin_headers(prefer)
        )
    if resp.status_code != 200:
        raise HTTPException(status_code=502, detail=f"Supabase error ({resp.status_code})")
    try:
        rows = resp.json()
    except Exception:
        rows = []
    return rows, _parse_total(resp)


async def _admin_post(path: str, payload: Any, prefer: str = "return=representation"):
    base = _sb_url()
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post(
            f"{base}/rest/v1/{path}",
            json=payload,
            headers=_admin_headers(prefer),
        )
    if resp.status_code not in (200, 201):
        raise HTTPException(status_code=502, detail=f"Supabase error ({resp.status_code})")
    try:
        return resp.json()
    except Exception:
        return []


async def _admin_patch(path: str, payload: Dict[str, Any]):
    base = _sb_url()
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.patch(
            f"{base}/rest/v1/{path}",
            json=payload,
            headers=_admin_headers("return=representation"),
        )
    if resp.status_code not in (200, 204):
        raise HTTPException(status_code=502, detail=f"Supabase error ({resp.status_code})")
    if resp.status_code == 200:
        rows = resp.json() or []
        if isinstance(rows, list) and len(rows) == 0:
            raise HTTPException(status_code=404, detail="Target record not found")
        return rows
    return None


async def _admin_delete(path: str):
    base = _sb_url()
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.delete(
            f"{base}/rest/v1/{path}", headers=_admin_headers("return=representation")
        )
    if resp.status_code not in (200, 204):
        raise HTTPException(status_code=502, detail=f"Supabase error ({resp.status_code})")
    if resp.status_code == 200:
        rows = resp.json() or []
        if isinstance(rows, list) and len(rows) == 0:
            raise HTTPException(status_code=404, detail="Target record not found")
        return rows
    return None


async def _safe_exact_count(table: str, extra_params: Optional[Dict[str, str]] = None) -> int:
    params: Dict[str, Any] = {"select": "id", "limit": "1"}
    if extra_params:
        params.update(extra_params)
    try:
        rows, total = await _admin_get(table, params, prefer="count=exact")
        return int(total) if total is not None else len(rows or [])
    except HTTPException:
        return 0


async def _write_audit_log(
    token: Dict[str, Any],
    action: str,
    target_type: str,
    target_id: Optional[str] = None,
    details: Optional[Dict[str, Any]] = None,
) -> None:
    actor = str(token.get("sub") or "").strip()
    actor_uuid = actor if is_valid_uuid(actor) else None
    try:
        await _admin_post(
            "admin_audit_logs",
            {
                "actor_id": actor_uuid,
                "action": action,
                "target_type": target_type,
                "target_id": target_id,
                "details_json": details or {},
            },
            prefer="return=minimal",
        )
    except Exception as exc:
        logger.warning("admin_audit_logs insert skipped (%s): %s", action, exc)


def _ensure_rows_mutated(result: Any, label: str = "Record") -> None:
    if isinstance(result, list) and len(result) == 0:
        raise HTTPException(status_code=404, detail=f"{label} not found")


# ── Pydantic Schemas ────────────────────────────────────────────────────────
class AdminUserUpdate(BaseModel):
    plan_tier: Optional[str] = None
    role: Optional[str] = None
    status: Optional[str] = None
    ban_reason: Optional[str] = Field(None, max_length=500)
    suspended_hours: Optional[int] = Field(None, ge=1, le=24 * 365)
    suspended_until: Optional[str] = None
    is_verified_creator: Optional[bool] = None
    ai_daily_limit_override: Optional[int] = Field(None, ge=0, le=100000)
    clear_ai_override: bool = False
    reset_ai_quota: bool = False
    invite_quota: Optional[int] = Field(None, ge=0, le=10000)


class SiteSettingsUpdate(BaseModel):
    require_auth_for_app: Optional[bool] = None
    allow_guest_demo: Optional[bool] = None
    require_invite_code: Optional[bool] = None
    approval_required_on_signup: Optional[bool] = None
    maintenance_mode: Optional[bool] = None
    maintenance_message_ar: Optional[str] = Field(None, max_length=1000)
    maintenance_message_en: Optional[str] = Field(None, max_length=1000)
    announcement_enabled: Optional[bool] = None
    announcement_type: Optional[str] = None
    announcement_ar: Optional[str] = Field(None, max_length=500)
    announcement_en: Optional[str] = Field(None, max_length=500)
    ai_limits_json: Optional[Dict[str, int]] = None
    feature_flags_json: Optional[Dict[str, bool]] = None


class CreateInvitesRequest(BaseModel):
    count: int = Field(default=1, ge=1, le=50)
    prefix: str = Field(default="MX", min_length=1, max_length=12)
    max_uses: int = Field(default=1, ge=1, le=1000)
    expires_days: Optional[int] = Field(None, ge=1, le=3650)
    note: Optional[str] = Field(None, max_length=200)


class UpdateInviteRequest(BaseModel):
    is_active: Optional[bool] = None
    max_uses: Optional[int] = Field(None, ge=1, le=10000)
    note: Optional[str] = Field(None, max_length=200)


class AdminScriptUpdate(BaseModel):
    title: Optional[str] = Field(None, min_length=1, max_length=120)
    description: Optional[str] = Field(None, max_length=2000)
    is_public: Optional[bool] = None
    moderation_status: Optional[str] = None
    moderation_reason: Optional[str] = Field(None, max_length=500)
    is_featured: Optional[bool] = None


class AdminPredictionUpdate(BaseModel):
    status: Optional[str] = None
    pnl_pct: Optional[float] = None
    notes: Optional[str] = Field(None, max_length=1000)


class AdminChallengeUpdate(BaseModel):
    reset_stats: bool = False
    rating: Optional[int] = Field(None, ge=100, le=5000)
    wins: Optional[int] = Field(None, ge=0)
    losses: Optional[int] = Field(None, ge=0)
    streak: Optional[int] = Field(None, ge=0)


class AdminAlertUpdate(BaseModel):
    status: str = Field(..., pattern="^(active|paused|triggered)$")


class AdminTicketUpdate(BaseModel):
    status: Optional[str] = None
    grant_plan_tier: Optional[str] = None
    admin_reply: Optional[str] = Field(None, max_length=4000)


class AdminTicketReplyRequest(BaseModel):
    reply: str = Field(..., min_length=1, max_length=4000)
    status: Optional[str] = "resolved"
    grant_plan_tier: Optional[str] = None
    send_email: bool = True


# ── Tab 1: Overview & Telemetry ─────────────────────────────────────────────
@router.get("/stats")
async def admin_stats(token: Dict[str, Any] = Depends(require_admin)):
    today = datetime.now(timezone.utc).replace(
        hour=0, minute=0, second=0, microsecond=0
    ).isoformat()
    yesterday = (datetime.now(timezone.utc) - timedelta(hours=24)).isoformat()

    (
        total_users,
        active_users,
        pending_users,
        banned_users,
        free_cnt,
        pro_cnt,
        prem_cnt,
        ai_today,
        total_scripts,
        pending_scripts,
        open_tickets,
        active_alerts,
        failed_alerts_24h,
        active_live_rooms,
    ) = await asyncio.gather(
        _safe_exact_count("profiles"),
        _safe_exact_count("profiles", {"status": "eq.active"}),
        _safe_exact_count("profiles", {"status": "in.(pending,pending_invite)"}),
        _safe_exact_count("profiles", {"status": "in.(banned,suspended)"}),
        _safe_exact_count("profiles", {"plan_tier": "eq.free"}),
        _safe_exact_count("profiles", {"plan_tier": "eq.pro"}),
        _safe_exact_count("profiles", {"plan_tier": "eq.premium"}),
        _safe_exact_count("ai_analyses", {"created_at": f"gte.{today}"}),
        _safe_exact_count("scripts"),
        _safe_exact_count("scripts", {"moderation_status": "eq.pending"}),
        _safe_exact_count("support_tickets", {"status": "in.(open,in_progress)"}),
        _safe_exact_count("alerts", {"status": "eq.active"}),
        _safe_exact_count(
            "alert_logs",
            {"delivery_status": "eq.failed", "triggered_at": f"gte.{yesterday}"},
        ),
        _safe_exact_count("live_rooms", {"is_active": "eq.true"}),
    )

    return {
        "total_users": total_users,
        "active_users": active_users,
        "pending_users": pending_users,
        "banned_users": banned_users,
        "plan_breakdown": {"free": free_cnt, "pro": pro_cnt, "premium": prem_cnt},
        "ai_analyses_today": ai_today,
        "total_scripts": total_scripts,
        "pending_scripts": pending_scripts,
        "open_tickets": open_tickets,
        "active_alerts": active_alerts,
        "failed_alerts_24h": failed_alerts_24h,
        "active_live_rooms": active_live_rooms,
    }


@router.get("/health")
async def admin_health(token: Dict[str, Any] = Depends(require_admin)):
    import time
    from crypto_providers import _binance_vision_in_cooldown
    from market import _cache_get
    from migrator import get_migration_status

    runs: List[Dict[str, Any]] = []
    try:
        rows, _ = await _admin_get(
            "worker_runs",
            {"select": "*", "order": "ran_at.desc", "limit": "5"},
        )
        runs = rows or []
    except Exception:
        runs = []

    metrics = _main_mod._METRICS
    return {
        "status": "ok",
        "uptime_sec": round(time.monotonic() - _main_mod._BOOT_MONO, 1),
        "requests_total": metrics["requests_total"],
        "errors_5xx": metrics["errors_5xx"],
        "last_latency_ms": metrics["last_latency_ms"],
        "binance_vision_cooldown": _binance_vision_in_cooldown(_cache_get),
        "migrations": get_migration_status(),
        "recent_worker_runs": runs,
        "top_routes": dict(sorted(metrics["routes"].items(), key=lambda kv: -kv[1])[:10]),
    }


# ── Tab 2: Site Access & Global Controls ────────────────────────────────────
@router.get("/site-settings")
async def admin_get_site_settings(token: Dict[str, Any] = Depends(require_admin)):
    rows, _ = await _admin_get("site_settings", {"select": "*", "id": "eq.1"})
    row = rows[0] if rows else {}
    merged = {
        **DEFAULT_SITE_CONFIG,
        **row,
        "ai_limits_json": {
            **DEFAULT_SITE_CONFIG["ai_limits_json"],
            **(row.get("ai_limits_json") or {}),
        },
        "feature_flags_json": {
            **DEFAULT_SITE_CONFIG["feature_flags_json"],
            **(row.get("feature_flags_json") or {}),
        },
    }
    return {"settings": merged}


@router.patch("/site-settings")
async def admin_update_site_settings(
    req: SiteSettingsUpdate,
    token: Dict[str, Any] = Depends(require_admin),
):
    patch: Dict[str, Any] = {}
    for field in (
        "require_auth_for_app",
        "allow_guest_demo",
        "require_invite_code",
        "approval_required_on_signup",
        "maintenance_mode",
        "maintenance_message_ar",
        "maintenance_message_en",
        "announcement_enabled",
        "announcement_ar",
        "announcement_en",
    ):
        val = getattr(req, field)
        if val is not None:
            patch[field] = val

    if req.announcement_type is not None:
        clean_t = req.announcement_type.strip().lower()
        if clean_t not in VALID_ANNOUNCEMENT_TYPES:
            raise HTTPException(status_code=400, detail="Invalid announcement_type")
        patch["announcement_type"] = clean_t

    existing_rows, _ = await _admin_get("site_settings", {"select": "*", "id": "eq.1"})
    existing = existing_rows[0] if existing_rows else {}

    if req.ai_limits_json is not None:
        clean_limits = {
            **DEFAULT_SITE_CONFIG["ai_limits_json"],
            **(existing.get("ai_limits_json") or {}),
        }
        for tier, cap in req.ai_limits_json.items():
            if tier not in VALID_PLAN_TIERS:
                raise HTTPException(status_code=400, detail=f"Invalid plan tier in ai_limits_json: {tier}")
            if int(cap) < 0 or int(cap) > 1_000_000:
                raise HTTPException(status_code=400, detail="AI limit must be between 0 and 1000000")
            clean_limits[tier] = int(cap)
        patch["ai_limits_json"] = clean_limits

    if req.feature_flags_json is not None:
        clean_flags = {
            **DEFAULT_SITE_CONFIG["feature_flags_json"],
            **(existing.get("feature_flags_json") or {}),
        }
        for fk, fv in req.feature_flags_json.items():
            if fk in ("ai", "store", "challenges", "pro_js", "live", "public_market_api"):
                clean_flags[fk] = bool(fv)
        patch["feature_flags_json"] = clean_flags

    if not patch:
        raise HTTPException(status_code=400, detail="No settings fields provided")

    patch["updated_at"] = datetime.now(timezone.utc).isoformat()
    actor = str(token.get("sub") or "")
    if is_valid_uuid(actor):
        patch["updated_by"] = actor

    if existing:
        rows = await _admin_patch("site_settings?id=eq.1", patch)
    else:
        rows = await _admin_post("site_settings", {"id": 1, **patch})

    invalidate_site_config_cache()
    await _write_audit_log(token, "site_settings.update", "site_settings", "1", patch)
    updated_row = rows[0] if isinstance(rows, list) and rows else patch
    return {"ok": True, "settings": updated_row}


# ── Tab 3: Users & Access Management ────────────────────────────────────────
@router.get("/users")
async def admin_users(
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    search: Optional[str] = Query(None),
    status: Optional[str] = Query(None),
    plan_tier: Optional[str] = Query(None),
    token: Dict[str, Any] = Depends(require_admin),
):
    params: Dict[str, Any] = {
        "select": (
            "id,email,display_name,username,plan_tier,role,status,ban_reason,"
            "suspended_until,force_logout_at,is_verified_creator,ai_daily_limit_override,"
            "ai_daily_used,invite_quota,invite_code_used,created_at"
        ),
        "limit": str(limit),
        "offset": str(offset),
        "order": "created_at.desc",
    }
    if status:
        clean_st = status.strip().lower()
        if clean_st not in VALID_USER_STATUSES:
            raise HTTPException(status_code=400, detail="Invalid user status")
        params["status"] = f"eq.{clean_st}"
    if plan_tier:
        clean_pt = plan_tier.strip().lower()
        if clean_pt not in VALID_PLAN_TIERS:
            raise HTTPException(status_code=400, detail="Invalid plan_tier")
        params["plan_tier"] = f"eq.{clean_pt}"
    if search:
        safe = (
            search.replace(",", " ")
            .replace("(", " ")
            .replace(")", " ")
            .replace("*", "")
            .strip()
        )
        if safe:
            if is_valid_uuid(safe):
                params["or"] = f"(display_name.ilike.*{safe}*,username.ilike.*{safe}*,email.ilike.*{safe}*,id.eq.{safe})"
            else:
                params["or"] = f"(display_name.ilike.*{safe}*,username.ilike.*{safe}*,email.ilike.*{safe}*)"

    rows, total = await _admin_get("profiles", params, prefer="count=exact")
    return {
        "users": rows or [],
        "total": total if total is not None else len(rows or []),
        "limit": limit,
        "offset": offset,
    }


async def _guard_last_admin_or_self(actor_id: str, target_uid: str, action: str) -> None:
    if actor_id == target_uid:
        raise HTTPException(status_code=400, detail=f"Cannot {action} your own admin account")
    rows, _ = await _admin_get("profiles", {"select": "id,role,status", "id": f"eq.{target_uid}"})
    if not rows:
        raise HTTPException(status_code=404, detail="User not found")
    if rows[0].get("role") == "admin":
        admin_cnt = await _safe_exact_count("profiles", {"role": "eq.admin", "status": "eq.active"})
        if admin_cnt <= 1:
            raise HTTPException(status_code=400, detail="Cannot remove or restrict the last active admin")


@router.patch("/users/{user_id}")
async def admin_update_user(
    user_id: str,
    req: AdminUserUpdate,
    token: Dict[str, Any] = Depends(require_admin),
):
    safe_uid = _validate_uuid(user_id, "user_id")
    actor_id = str(token.get("sub") or "")
    patch: Dict[str, Any] = {}

    if req.plan_tier is not None:
        if req.plan_tier not in VALID_PLAN_TIERS:
            raise HTTPException(status_code=400, detail="Invalid plan_tier")
        patch["plan_tier"] = req.plan_tier
    if req.role is not None:
        if req.role not in VALID_ROLES:
            raise HTTPException(status_code=400, detail="Invalid role")
        if req.role == "user":
            await _guard_last_admin_or_self(actor_id, safe_uid, "demote")
        patch["role"] = req.role
    if req.status is not None:
        clean_st = req.status.strip().lower()
        if clean_st not in VALID_USER_STATUSES:
            raise HTTPException(status_code=400, detail="Invalid status")
        if clean_st in ("banned", "suspended"):
            await _guard_last_admin_or_self(actor_id, safe_uid, clean_st)
        patch["status"] = clean_st
        if clean_st == "active":
            patch["suspended_until"] = None
            if req.ban_reason is None:
                patch["ban_reason"] = None
    if req.ban_reason is not None:
        patch["ban_reason"] = req.ban_reason.strip() or None
    if req.suspended_hours is not None:
        patch["suspended_until"] = (
            datetime.now(timezone.utc) + timedelta(hours=int(req.suspended_hours))
        ).isoformat()
        if "status" not in patch:
            await _guard_last_admin_or_self(actor_id, safe_uid, "suspend")
            patch["status"] = "suspended"
    elif req.suspended_until is not None:
        patch["suspended_until"] = req.suspended_until or None
    if req.is_verified_creator is not None:
        patch["is_verified_creator"] = req.is_verified_creator
    if req.clear_ai_override:
        patch["ai_daily_limit_override"] = None
    elif req.ai_daily_limit_override is not None:
        patch["ai_daily_limit_override"] = int(req.ai_daily_limit_override)
    if req.reset_ai_quota:
        patch["ai_daily_used"] = 0
    if req.invite_quota is not None:
        patch["invite_quota"] = int(req.invite_quota)

    if not patch:
        raise HTTPException(status_code=400, detail="No fields to update")

    patch["updated_at"] = datetime.now(timezone.utc).isoformat()
    res = await _admin_patch(f"profiles?id=eq.{safe_uid}", patch)
    _ensure_rows_mutated(res, "User")
    invalidate_user_status_cache(safe_uid)
    await _write_audit_log(token, "user.update", "profile", safe_uid, patch)
    return {"ok": True, "user_id": safe_uid, "updated": patch}


@router.post("/users/{user_id}/force-logout")
async def admin_force_logout_user(
    user_id: str,
    token: Dict[str, Any] = Depends(require_admin),
):
    safe_uid = _validate_uuid(user_id, "user_id")
    now_iso = datetime.now(timezone.utc).isoformat()
    res = await _admin_patch(
        f"profiles?id=eq.{safe_uid}",
        {"force_logout_at": now_iso, "updated_at": now_iso},
    )
    _ensure_rows_mutated(res, "User")
    invalidate_user_status_cache(safe_uid)
    await _write_audit_log(token, "user.force_logout", "profile", safe_uid, {"at": now_iso})
    return {"ok": True, "user_id": safe_uid, "force_logout_at": now_iso}


@router.delete("/users/{user_id}")
async def admin_delete_user(
    user_id: str,
    token: Dict[str, Any] = Depends(require_admin),
):
    safe_uid = _validate_uuid(user_id, "user_id")
    actor_id = str(token.get("sub") or "")
    await _guard_last_admin_or_self(actor_id, safe_uid, "delete")

    # Delete Auth user using Supabase Auth Admin API (cascades to profiles), falling back to profile delete
    deleted_auth = False
    base = _sb_url()
    if base and _sb_srv_key():
        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                r = await client.delete(
                    f"{base}/auth/v1/admin/users/{safe_uid}",
                    headers=_admin_headers(),
                )
                if r.status_code in (200, 204):
                    deleted_auth = True
        except Exception as exc:
            logger.warning("Auth admin user delete failed for %s: %s", safe_uid, exc)

    if not deleted_auth:
        res = await _admin_delete(f"profiles?id=eq.{safe_uid}")
        _ensure_rows_mutated(res, "User")

    invalidate_user_status_cache(safe_uid)
    await _write_audit_log(token, "user.delete", "profile", safe_uid, {"deleted_auth": deleted_auth})
    return {"ok": True, "user_id": safe_uid}


# ── Tab 4: Invite Codes Manager ─────────────────────────────────────────────
@router.get("/invites")
async def admin_list_invites(
    limit: int = Query(100, ge=1, le=200),
    offset: int = Query(0, ge=0),
    is_active: Optional[bool] = Query(None),
    token: Dict[str, Any] = Depends(require_admin),
):
    params: Dict[str, Any] = {
        "select": "code,creator_id,max_uses,used_count,expires_at,is_active,revoked_at,note,created_at",
        "order": "created_at.desc",
        "limit": str(limit),
        "offset": str(offset),
    }
    if is_active is not None:
        params["is_active"] = "eq.true" if is_active else "eq.false"
    rows, total = await _admin_get("invite_codes", params, prefer="count=exact")
    return {"invites": rows or [], "total": total if total is not None else len(rows or [])}


@router.post("/invites")
async def admin_create_invites(
    req: CreateInvitesRequest,
    token: Dict[str, Any] = Depends(require_admin),
):
    clean_prefix = re.sub(r"[^A-Za-z0-9_-]", "", req.prefix.upper()) or "MX"
    actor = str(token.get("sub") or "").strip()
    creator_uuid = actor if is_valid_uuid(actor) else None
    expires_iso = (
        (datetime.now(timezone.utc) + timedelta(days=int(req.expires_days))).isoformat()
        if req.expires_days
        else None
    )
    rows_to_insert = []
    for _ in range(req.count):
        suffix = uuid.uuid4().hex[:8].upper()
        rows_to_insert.append(
            {
                "code": f"{clean_prefix}-{suffix}",
                "creator_id": creator_uuid,
                "max_uses": int(req.max_uses),
                "used_count": 0,
                "expires_at": expires_iso,
                "is_active": True,
                "note": (req.note or "").strip() or None,
            }
        )
    created = await _admin_post("invite_codes", rows_to_insert)
    await _write_audit_log(
        token,
        "invites.create",
        "invite_codes",
        rows_to_insert[0]["code"] if rows_to_insert else None,
        {"count": len(rows_to_insert), "max_uses": req.max_uses},
    )
    return {"ok": True, "invites": created or rows_to_insert}


@router.patch("/invites/{code}")
async def admin_update_invite(
    code: str,
    req: UpdateInviteRequest,
    token: Dict[str, Any] = Depends(require_admin),
):
    safe_code = _validate_invite_code_path(code)
    patch: Dict[str, Any] = {}
    if req.is_active is not None:
        patch["is_active"] = bool(req.is_active)
        patch["revoked_at"] = None if req.is_active else datetime.now(timezone.utc).isoformat()
    if req.max_uses is not None:
        patch["max_uses"] = int(req.max_uses)
    if req.note is not None:
        patch["note"] = req.note.strip() or None
    if not patch:
        raise HTTPException(status_code=400, detail="No invite fields provided")
    res = await _admin_patch(f"invite_codes?code=eq.{safe_code}", patch)
    _ensure_rows_mutated(res, "Invite code")
    await _write_audit_log(token, "invites.update", "invite_code", safe_code, patch)
    return {"ok": True, "code": safe_code, "updated": patch}


@router.delete("/invites/{code}")
async def admin_delete_invite(
    code: str,
    token: Dict[str, Any] = Depends(require_admin),
):
    safe_code = _validate_invite_code_path(code)
    res = await _admin_delete(f"invite_codes?code=eq.{safe_code}")
    _ensure_rows_mutated(res, "Invite code")
    await _write_audit_log(token, "invites.delete", "invite_code", safe_code)
    return {"ok": True, "code": safe_code}


# ── Tab 5: Scripts, Reviews & Analyst Predictions ───────────────────────────
@router.get("/scripts")
async def admin_scripts(
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    moderation_status: Optional[str] = Query(None),
    language: Optional[str] = Query(None),
    is_public: Optional[bool] = Query(None),
    search: Optional[str] = Query(None),
    token: Dict[str, Any] = Depends(require_admin),
):
    params: Dict[str, Any] = {
        "select": (
            "id,title,owner_id,language,kind,is_public,is_private_runtime,"
            "moderation_status,is_featured,moderation_reason,downloads,description,source_code,created_at,updated_at"
        ),
        "limit": str(limit),
        "offset": str(offset),
        "order": "created_at.desc",
    }
    if moderation_status:
        clean_ms = moderation_status.strip().lower()
        if clean_ms not in VALID_SCRIPT_MOD_STATUSES:
            raise HTTPException(status_code=400, detail="Invalid moderation_status")
        params["moderation_status"] = f"eq.{clean_ms}"
    if language:
        params["language"] = f"eq.{language.strip()}"
    if is_public is not None:
        params["is_public"] = "eq.true" if is_public else "eq.false"
    if search:
        safe = search.replace(",", " ").replace("*", "").strip()
        if safe:
            params["title"] = f"ilike.*{safe}*"
    rows, total = await _admin_get("scripts", params, prefer="count=exact")
    return {
        "scripts": rows or [],
        "total": total if total is not None else len(rows or []),
        "limit": limit,
        "offset": offset,
    }


@router.patch("/scripts/{script_id}")
async def admin_update_script(
    script_id: str,
    req: AdminScriptUpdate,
    token: Dict[str, Any] = Depends(require_admin),
):
    safe_sid = _validate_uuid(script_id, "script_id")
    patch: Dict[str, Any] = {}
    if req.title is not None:
        patch["title"] = req.title.strip()
    if req.description is not None:
        patch["description"] = req.description.strip()
    if req.is_public is not None:
        patch["is_public"] = bool(req.is_public)
    if req.moderation_status is not None:
        clean_ms = req.moderation_status.strip().lower()
        if clean_ms not in VALID_SCRIPT_MOD_STATUSES:
            raise HTTPException(status_code=400, detail="Invalid moderation_status")
        patch["moderation_status"] = clean_ms
        actor = str(token.get("sub") or "")
        if is_valid_uuid(actor):
            patch["reviewed_by"] = actor
        patch["reviewed_at"] = datetime.now(timezone.utc).isoformat()
    if req.moderation_reason is not None:
        patch["moderation_reason"] = req.moderation_reason.strip() or None
    if req.is_featured is not None:
        patch["is_featured"] = bool(req.is_featured)
    if not patch:
        raise HTTPException(status_code=400, detail="No script fields provided")
    patch["updated_at"] = datetime.now(timezone.utc).isoformat()
    res = await _admin_patch(f"scripts?id=eq.{safe_sid}", patch)
    _ensure_rows_mutated(res, "Script")
    await _write_audit_log(token, "script.moderate", "script", safe_sid, patch)
    return {"ok": True, "script_id": safe_sid, "updated": patch}


@router.delete("/scripts/{script_id}")
async def admin_delete_script(
    script_id: str,
    token: Dict[str, Any] = Depends(require_admin),
):
    safe_sid = _validate_uuid(script_id, "script_id")
    res = await _admin_delete(f"scripts?id=eq.{safe_sid}")
    _ensure_rows_mutated(res, "Script")
    await _write_audit_log(token, "script.delete", "script", safe_sid)
    return {"ok": True, "script_id": safe_sid}


@router.get("/reviews")
async def admin_reviews(
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    token: Dict[str, Any] = Depends(require_admin),
):
    rows, total = await _admin_get(
        "script_reviews",
        {
            "select": "id,target_slug,script_id,user_id,rating,comment,created_at",
            "order": "created_at.desc",
            "limit": str(limit),
            "offset": str(offset),
        },
        prefer="count=exact",
    )
    return {"reviews": rows or [], "total": total if total is not None else len(rows or [])}


@router.delete("/reviews/{review_id}")
async def admin_delete_review(
    review_id: str,
    token: Dict[str, Any] = Depends(require_admin),
):
    safe_rid = _validate_uuid(review_id, "review_id")
    res = await _admin_delete(f"script_reviews?id=eq.{safe_rid}")
    _ensure_rows_mutated(res, "Review")
    await _write_audit_log(token, "review.delete", "script_review", safe_rid)
    return {"ok": True, "review_id": safe_rid}


@router.get("/predictions")
async def admin_predictions(
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    token: Dict[str, Any] = Depends(require_admin),
):
    rows, total = await _admin_get(
        "analyst_predictions",
        {"select": "*", "order": "created_at.desc", "limit": str(limit), "offset": str(offset)},
        prefer="count=exact",
    )
    return {"predictions": rows or [], "total": total if total is not None else len(rows or [])}


@router.patch("/predictions/{prediction_id}")
async def admin_update_prediction(
    prediction_id: str,
    req: AdminPredictionUpdate,
    token: Dict[str, Any] = Depends(require_admin),
):
    safe_pid = _validate_uuid(prediction_id, "prediction_id")
    patch: Dict[str, Any] = {}
    if req.status is not None:
        clean_st = req.status.strip().lower()
        if clean_st not in VALID_PREDICTION_STATUSES:
            raise HTTPException(status_code=400, detail="Invalid prediction status")
        patch["status"] = clean_st
        if clean_st in ("hit_target", "stopped", "closed"):
            patch["resolved_at"] = datetime.now(timezone.utc).isoformat()
    if req.pnl_pct is not None:
        patch["pnl_pct"] = float(req.pnl_pct)
    if req.notes is not None:
        patch["notes"] = req.notes.strip() or None
    if not patch:
        raise HTTPException(status_code=400, detail="No prediction fields provided")
    res = await _admin_patch(f"analyst_predictions?id=eq.{safe_pid}", patch)
    _ensure_rows_mutated(res, "Prediction")
    await _write_audit_log(token, "prediction.update", "analyst_prediction", safe_pid, patch)
    return {"ok": True, "prediction_id": safe_pid, "updated": patch}


@router.delete("/predictions/{prediction_id}")
async def admin_delete_prediction(
    prediction_id: str,
    token: Dict[str, Any] = Depends(require_admin),
):
    safe_pid = _validate_uuid(prediction_id, "prediction_id")
    res = await _admin_delete(f"analyst_predictions?id=eq.{safe_pid}")
    _ensure_rows_mutated(res, "Prediction")
    await _write_audit_log(token, "prediction.delete", "analyst_prediction", safe_pid)
    return {"ok": True, "prediction_id": safe_pid}


# ── Tab 6: Challenges & Leaderboard Moderation ──────────────────────────────
@router.get("/challenges")
async def admin_challenges(
    limit: int = Query(50, ge=1, le=200),
    token: Dict[str, Any] = Depends(require_admin),
):
    scores, _ = await _admin_get(
        "challenge_scores",
        {"select": "user_id,rating,wins,losses,streak,updated_at", "order": "rating.desc", "limit": str(limit)},
    )
    runs, _ = await _admin_get(
        "challenge_runs",
        {"select": "id,user_id,mode,symbol,timeframe,status,initial_balance,equity,max_drawdown_pct,created_at,completed_at", "order": "created_at.desc", "limit": "50"},
    )
    votes, _ = await _admin_get(
        "crowd_votes",
        {"select": "id,user_id,symbol,vote_date,direction,created_at", "order": "created_at.desc", "limit": "50"},
    )
    return {
        "scores": scores or [],
        "runs": runs or [],
        "crowd_votes": votes or [],
    }


@router.patch("/challenges/{user_id}")
async def admin_update_challenge_score(
    user_id: str,
    req: AdminChallengeUpdate,
    token: Dict[str, Any] = Depends(require_admin),
):
    safe_uid = _validate_uuid(user_id, "user_id")
    patch: Dict[str, Any] = {}
    if req.reset_stats:
        patch = {"rating": 1200, "wins": 0, "losses": 0, "streak": 0}
    else:
        if req.rating is not None:
            patch["rating"] = int(req.rating)
        if req.wins is not None:
            patch["wins"] = int(req.wins)
        if req.losses is not None:
            patch["losses"] = int(req.losses)
        if req.streak is not None:
            patch["streak"] = int(req.streak)
    if not patch:
        raise HTTPException(status_code=400, detail="No challenge fields provided")
    patch["updated_at"] = datetime.now(timezone.utc).isoformat()
    res = await _admin_patch(f"challenge_scores?user_id=eq.{safe_uid}", patch)
    _ensure_rows_mutated(res, "Challenge score")
    await _write_audit_log(token, "challenge.moderate", "challenge_score", safe_uid, patch)
    return {"ok": True, "user_id": safe_uid, "updated": patch}


@router.delete("/crowd-votes/{vote_id}")
async def admin_delete_crowd_vote(
    vote_id: str,
    token: Dict[str, Any] = Depends(require_admin),
):
    safe_vid = _validate_uuid(vote_id, "vote_id")
    res = await _admin_delete(f"crowd_votes?id=eq.{safe_vid}")
    _ensure_rows_mutated(res, "Crowd vote")
    await _write_audit_log(token, "crowd_vote.delete", "crowd_vote", safe_vid)
    return {"ok": True, "vote_id": safe_vid}


# ── Tab 7: Alerts Worker & Notification Health ──────────────────────────────
@router.get("/alerts")
async def admin_list_alerts(
    limit: int = Query(100, ge=1, le=200),
    status: Optional[str] = Query(None),
    token: Dict[str, Any] = Depends(require_admin),
):
    params: Dict[str, Any] = {
        "select": "id,user_id,symbol,timeframe,condition_type,target_value,status,watchlist_wide,repeat,last_triggered_at,created_at",
        "order": "created_at.desc",
        "limit": str(limit),
    }
    if status:
        params["status"] = f"eq.{status.strip()}"
    rows, total = await _admin_get("alerts", params, prefer="count=exact")
    return {"alerts": rows or [], "total": total if total is not None else len(rows or [])}


@router.patch("/alerts/{alert_id}")
async def admin_update_alert(
    alert_id: str,
    req: AdminAlertUpdate,
    token: Dict[str, Any] = Depends(require_admin),
):
    safe_aid = _validate_uuid(alert_id, "alert_id")
    patch = {"status": req.status, "updated_at": datetime.now(timezone.utc).isoformat()}
    res = await _admin_patch(f"alerts?id=eq.{safe_aid}", patch)
    _ensure_rows_mutated(res, "Alert")
    await _write_audit_log(token, "alert.update", "alert", safe_aid, patch)
    return {"ok": True, "alert_id": safe_aid, "updated": patch}


@router.get("/alert-logs")
async def admin_alert_logs(
    limit: int = Query(100, ge=1, le=200),
    token: Dict[str, Any] = Depends(require_admin),
):
    rows, total = await _admin_get(
        "alert_logs",
        {
            "select": "id,alert_id,user_id,symbol,trigger_price,message,webhook_status,delivery_channel,delivery_status,delivery_error,retry_count,triggered_at",
            "order": "triggered_at.desc",
            "limit": str(limit),
        },
        prefer="count=exact",
    )
    return {"logs": rows or [], "total": total if total is not None else len(rows or [])}


@router.get("/worker-runs")
async def admin_worker_runs(
    limit: int = Query(50, ge=1, le=200),
    token: Dict[str, Any] = Depends(require_admin),
):
    rows, total = await _admin_get(
        "worker_runs",
        {"select": "*", "order": "ran_at.desc", "limit": str(limit)},
        prefer="count=exact",
    )
    return {"runs": rows or [], "total": total if total is not None else len(rows or [])}


@router.post("/alerts/run-now")
async def admin_run_alerts_now(token: Dict[str, Any] = Depends(require_admin)):
    async def _safe_dispatch(url: str, body: Dict[str, Any]) -> Dict[str, Any]:
        try:
            return await _main_mod._send_ssrf_safe_webhook(url, body)
        except HTTPException as exc:
            return {"ok": False, "status": exc.status_code, "error": str(exc.detail)}

    res = await run_due_alerts_cycle(_sb_url(), _sb_srv_key(), _safe_dispatch)
    await _write_audit_log(token, "alerts.run_now", "worker_runs", None, res)
    return res


# ── Tab 8: Support Tickets (with Resend Replies) & Audit Log ───────────────
@router.get("/tickets")
async def admin_tickets(
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    status: Optional[str] = Query(None),
    token: Dict[str, Any] = Depends(require_admin),
):
    params: Dict[str, Any] = {
        "select": "id,user_id,email,category,subject,message,status,admin_reply,replied_by,replied_at,created_at",
        "limit": str(limit),
        "offset": str(offset),
        "order": "created_at.desc",
    }
    if status:
        clean_status = status.strip().lower()
        if clean_status not in VALID_TICKET_STATUSES:
            raise HTTPException(status_code=400, detail="Invalid ticket status")
        params["status"] = f"eq.{clean_status}"
    rows, total = await _admin_get("support_tickets", params, prefer="count=exact")
    return {
        "tickets": rows or [],
        "total": total if total is not None else len(rows or []),
        "limit": limit,
        "offset": offset,
    }


async def _grant_user_plan_for_ticket(safe_tid: str, grant_plan_tier: str) -> str:
    if grant_plan_tier not in VALID_PLAN_TIERS:
        raise HTTPException(status_code=400, detail="Invalid plan_tier")
    rows, _ = await _admin_get(
        "support_tickets", {"select": "id,user_id", "id": f"eq.{safe_tid}"}
    )
    if not rows:
        raise HTTPException(status_code=404, detail="Ticket not found")
    uid = rows[0].get("user_id")
    if not uid:
        raise HTTPException(status_code=400, detail="Ticket has no associated user account")
    upgraded_user_id = _validate_uuid(str(uid), "user_id")
    await _admin_patch(
        f"profiles?id=eq.{upgraded_user_id}",
        {
            "plan_tier": grant_plan_tier,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        },
    )
    invalidate_user_status_cache(upgraded_user_id)
    return upgraded_user_id


@router.patch("/tickets/{ticket_id}")
async def admin_update_ticket(
    ticket_id: str,
    req: AdminTicketUpdate,
    token: Dict[str, Any] = Depends(require_admin),
):
    safe_tid = _validate_uuid(ticket_id, "ticket_id")
    patch: Dict[str, Any] = {}
    if req.status is not None:
        clean_status = req.status.strip().lower()
        if clean_status not in VALID_TICKET_STATUSES:
            raise HTTPException(status_code=400, detail="Invalid ticket status")
        patch["status"] = clean_status

    upgraded_user_id: Optional[str] = None
    if req.grant_plan_tier is not None:
        upgraded_user_id = await _grant_user_plan_for_ticket(safe_tid, req.grant_plan_tier)
        if "status" not in patch:
            patch["status"] = "resolved"

    if req.admin_reply is not None and req.admin_reply.strip():
        patch["admin_reply"] = req.admin_reply.strip()
        actor = str(token.get("sub") or "")
        if is_valid_uuid(actor):
            patch["replied_by"] = actor
        patch["replied_at"] = datetime.now(timezone.utc).isoformat()

    if not patch:
        raise HTTPException(status_code=400, detail="No fields to update")

    patch["updated_at"] = datetime.now(timezone.utc).isoformat()
    res = await _admin_patch(f"support_tickets?id=eq.{safe_tid}", patch)
    _ensure_rows_mutated(res, "Ticket")
    await _write_audit_log(
        token,
        "ticket.update",
        "support_ticket",
        safe_tid,
        {**patch, "upgraded_user_id": upgraded_user_id},
    )
    return {
        "ok": True,
        "ticket_id": safe_tid,
        "updated": patch,
        "upgraded_user_id": upgraded_user_id,
    }


@router.post("/tickets/{ticket_id}/reply")
async def admin_reply_ticket(
    ticket_id: str,
    req: AdminTicketReplyRequest,
    token: Dict[str, Any] = Depends(require_admin),
):
    safe_tid = _validate_uuid(ticket_id, "ticket_id")
    rows, _ = await _admin_get("support_tickets", {"select": "*", "id": f"eq.{safe_tid}"})
    if not rows:
        raise HTTPException(status_code=404, detail="Ticket not found")
    ticket = rows[0]

    target_status = (req.status or "resolved").strip().lower()
    if target_status not in VALID_TICKET_STATUSES:
        raise HTTPException(status_code=400, detail="Invalid ticket status")

    upgraded_user_id: Optional[str] = None
    if req.grant_plan_tier:
        upgraded_user_id = await _grant_user_plan_for_ticket(safe_tid, req.grant_plan_tier)

    now_iso = datetime.now(timezone.utc).isoformat()
    actor = str(token.get("sub") or "")
    patch: Dict[str, Any] = {
        "admin_reply": req.reply.strip(),
        "replied_at": now_iso,
        "status": target_status,
        "updated_at": now_iso,
    }
    if is_valid_uuid(actor):
        patch["replied_by"] = actor

    await _admin_patch(f"support_tickets?id=eq.{safe_tid}", patch)

    emailed = False
    recipient_email = (ticket.get("email") or "").strip()
    if not recipient_email and ticket.get("user_id"):
        try:
            urows, _ = await _admin_get(
                "profiles",
                {"select": "email,notification_email", "id": f"eq.{ticket['user_id']}"},
            )
            if urows:
                recipient_email = (
                    urows[0].get("notification_email") or urows[0].get("email") or ""
                ).strip()
        except Exception:
            recipient_email = ""

    resend_key = (os.getenv("RESEND_API_KEY") or "").strip()
    resend_from = (os.getenv("RESEND_FROM_EMAIL") or "MersadX Support <support@mersadx.com>").strip()
    if req.send_email and resend_key and recipient_email:
        try:
            safe_subject_txt = str(ticket.get("subject") or "MersadX Support").replace("\r", " ").replace("\n", " ")[:180]
            subj = f"Re: {safe_subject_txt} [#{safe_tid[:8]}]"
            escaped_subj = html.escape(str(ticket.get("subject") or ""))
            escaped_reply = html.escape(req.reply.strip())
            body_html = (
                "<div style='font-family:sans-serif;max-width:560px;margin:0 auto;padding:16px'>"
                "<h3 style='color:#2563eb;margin-top:0'>MersadX Support Update</h3>"
                f"<p><strong>Subject:</strong> {escaped_subj}</p>"
                f"<div style='background:#f8fafc;border-left:3px solid #2563eb;padding:12px;white-space:pre-wrap'>{escaped_reply}</div>"
                "</div>"
            )
            async with httpx.AsyncClient(timeout=10.0) as client:
                er = await client.post(
                    "https://api.resend.com/emails",
                    headers={
                        "Authorization": f"Bearer {resend_key}",
                        "Content-Type": "application/json",
                    },
                    json={
                        "from": resend_from,
                        "to": [recipient_email],
                        "subject": subj,
                        "html": body_html,
                    },
                )
                emailed = 200 <= er.status_code < 300
        except Exception as exc:
            logger.warning("Ticket Resend reply failed for %s: %s", safe_tid, exc)

    await _write_audit_log(
        token,
        "ticket.reply",
        "support_ticket",
        safe_tid,
        {"status": target_status, "emailed": emailed, "upgraded_user_id": upgraded_user_id},
    )
    return {
        "ok": True,
        "ticket_id": safe_tid,
        "emailed": emailed,
        "status": target_status,
        "upgraded_user_id": upgraded_user_id,
    }


@router.get("/audit-logs")
async def admin_audit_logs(
    limit: int = Query(100, ge=1, le=200),
    offset: int = Query(0, ge=0),
    token: Dict[str, Any] = Depends(require_admin),
):
    rows, total = await _admin_get(
        "admin_audit_logs",
        {"select": "*", "order": "created_at.desc", "limit": str(limit), "offset": str(offset)},
        prefer="count=exact",
    )
    return {"logs": rows or [], "total": total if total is not None else len(rows or [])}
