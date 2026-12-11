"""MersadX Admin API — $0 platform administration.

All routes require an authenticated Supabase JWT whose profile role is 'admin'
(enforced by the ``require_admin`` dependency -> 403 for non-admins). Admin data
access uses the server-side Supabase service role key to bypass RLS; it is never
exposed to the browser.
"""

import asyncio
import re
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import httpx
from fastapi import APIRouter, Depends, Header, HTTPException, Query
from pydantic import BaseModel

from main import (
    SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY,
    verify_supabase_jwt,
    fetch_profile,
)

router = APIRouter(prefix="/api/v1/admin", tags=["admin"])

VALID_PLAN_TIERS = ("free", "pro", "premium")
VALID_ROLES = ("user", "admin")
VALID_TICKET_STATUSES = ("open", "in_progress", "resolved", "closed")
_SAFE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")


def _validate_record_id(value: str, label: str = "id") -> str:
    clean = value.strip()
    if not _SAFE_ID_RE.match(clean):
        raise HTTPException(status_code=400, detail=f"Invalid {label}")
    return clean


def _is_uuid(value: str) -> bool:
    try:
        uuid.UUID(value)
        return True
    except ValueError:
        return False


# ── Dependency: require authenticated admin ─────────────────────────────────
async def require_admin(authorization: Optional[str] = Header(None)) -> Dict[str, Any]:
    token = await asyncio.to_thread(verify_supabase_jwt, authorization)
    user_id = token.get("sub")
    if not user_id:
        raise HTTPException(status_code=401, detail="Invalid token")

    access_token = (
        authorization[7:]
        if authorization and authorization.startswith("Bearer ")
        else None
    )
    profile = await fetch_profile(user_id, access_token)
    role = (profile or {}).get("role", "user")
    if role != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    return token


# ── Supabase service-role helpers ───────────────────────────────────────────
def _admin_headers(prefer: Optional[str] = None) -> Dict[str, str]:
    if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(status_code=500, detail="Admin API not configured")
    headers = {
        "apikey": SUPABASE_SERVICE_ROLE_KEY,
        "Authorization": f"Bearer {SUPABASE_SERVICE_ROLE_KEY}",
        "Content-Type": "application/json",
    }
    if prefer:
        headers["Prefer"] = prefer
    return headers


def _parse_total(resp: httpx.Response) -> Optional[int]:
    content_range = resp.headers.get("Content-Range")
    if content_range and "/" in content_range:
        try:
            return int(content_range.split("/")[1])
        except (ValueError, IndexError):
            return None
    return None


async def _admin_get(
    path: str, params: Optional[Dict[str, Any]] = None, prefer: Optional[str] = None
):
    base = SUPABASE_URL.rstrip("/")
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


async def _admin_patch(path: str, payload: Dict[str, Any]):
    base = SUPABASE_URL.rstrip("/")
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.patch(
            f"{base}/rest/v1/{path}",
            json=payload,
            headers=_admin_headers("return=representation"),
        )
    if resp.status_code not in (200, 204):
        raise HTTPException(status_code=502, detail=f"Supabase error ({resp.status_code})")


async def _admin_delete(path: str):
    base = SUPABASE_URL.rstrip("/")
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.delete(
            f"{base}/rest/v1/{path}", headers=_admin_headers("return=minimal")
        )
    if resp.status_code not in (200, 204):
        raise HTTPException(status_code=502, detail=f"Supabase error ({resp.status_code})")


# ── Schemas ─────────────────────────────────────────────────────────────────
class AdminUserUpdate(BaseModel):
    plan_tier: Optional[str] = None
    role: Optional[str] = None
    reset_ai_quota: bool = False


class AdminTicketUpdate(BaseModel):
    status: Optional[str] = None
    grant_plan_tier: Optional[str] = None


# ── Endpoints ───────────────────────────────────────────────────────────────
@router.get("/stats")
async def admin_stats(token: Dict[str, Any] = Depends(require_admin)):
    profiles, total_users = await _admin_get("profiles", {"select": "id,plan_tier"})

    breakdown = {"free": 0, "pro": 0, "premium": 0}
    for p in profiles or []:
        tier = p.get("plan_tier", "free")
        breakdown[tier] = breakdown.get(tier, 0) + 1

    # AI analyses created today (UTC midnight).
    from datetime import datetime, timezone

    today = datetime.now(timezone.utc).replace(
        hour=0, minute=0, second=0, microsecond=0
    ).isoformat()
    analyses, total_analyses = await _admin_get(
        "ai_analyses",
        {"select": "id", "created_at": f"gte.{today}"},
        prefer="count=exact",
    )
    scripts, total_scripts = await _admin_get(
        "scripts", {"select": "id"}, prefer="count=exact"
    )

    return {
        "total_users": total_users if total_users is not None else len(profiles or []),
        "plan_breakdown": breakdown,
        "ai_analyses_today": total_analyses
        if total_analyses is not None
        else len(analyses or []),
        "total_scripts": total_scripts
        if total_scripts is not None
        else len(scripts or []),
    }


@router.get("/users")
async def admin_users(
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    search: Optional[str] = Query(None),
    token: Dict[str, Any] = Depends(require_admin),
):
    params: Dict[str, Any] = {
        "select": "id,display_name,plan_tier,role,ai_daily_used,created_at",
        "limit": str(limit),
        "offset": str(offset),
        "order": "created_at.desc",
    }
    if search:
        safe = (
            search.replace(",", " ")
            .replace("(", " ")
            .replace(")", " ")
            .replace("*", "")
            .strip()
        )
        if safe:
            if _is_uuid(safe):
                params["or"] = f"(display_name.ilike.*{safe}*,id.eq.{safe})"
            else:
                params["display_name"] = f"ilike.*{safe}*"
    rows, total = await _admin_get("profiles", params, prefer="count=exact")
    return {
        "users": rows or [],
        "total": total if total is not None else len(rows or []),
        "limit": limit,
        "offset": offset,
    }


@router.patch("/users/{user_id}")
async def admin_update_user(
    user_id: str,
    req: AdminUserUpdate,
    token: Dict[str, Any] = Depends(require_admin),
):
    safe_uid = _validate_record_id(user_id, "user_id")
    patch: Dict[str, Any] = {}
    if req.plan_tier is not None:
        if req.plan_tier not in VALID_PLAN_TIERS:
            raise HTTPException(status_code=400, detail="Invalid plan_tier")
        patch["plan_tier"] = req.plan_tier
    if req.role is not None:
        if req.role not in VALID_ROLES:
            raise HTTPException(status_code=400, detail="Invalid role")
        patch["role"] = req.role
    if req.reset_ai_quota:
        patch["ai_daily_used"] = 0

    if not patch:
        raise HTTPException(status_code=400, detail="No fields to update")

    patch["updated_at"] = datetime.now(timezone.utc).isoformat()
    await _admin_patch(f"profiles?id=eq.{safe_uid}", patch)
    return {"ok": True, "user_id": safe_uid, "updated": patch}


@router.get("/scripts")
async def admin_scripts(
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    token: Dict[str, Any] = Depends(require_admin),
):
    params = {
        "select": "id,title,owner_id,language,kind,is_public,created_at",
        "limit": str(limit),
        "offset": str(offset),
        "order": "created_at.desc",
    }
    rows, total = await _admin_get("scripts", params, prefer="count=exact")
    return {
        "scripts": rows or [],
        "total": total if total is not None else len(rows or []),
        "limit": limit,
        "offset": offset,
    }


@router.delete("/scripts/{script_id}")
async def admin_delete_script(
    script_id: str,
    token: Dict[str, Any] = Depends(require_admin),
):
    safe_sid = _validate_record_id(script_id, "script_id")
    await _admin_delete(f"scripts?id=eq.{safe_sid}")
    return {"ok": True, "script_id": safe_sid}


@router.get("/tickets")
async def admin_tickets(
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    status: Optional[str] = Query(None),
    token: Dict[str, Any] = Depends(require_admin),
):
    params: Dict[str, Any] = {
        "select": "id,user_id,email,category,subject,message,status,created_at",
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


@router.patch("/tickets/{ticket_id}")
async def admin_update_ticket(
    ticket_id: str,
    req: AdminTicketUpdate,
    token: Dict[str, Any] = Depends(require_admin),
):
    safe_tid = _validate_record_id(ticket_id, "ticket_id")
    patch: Dict[str, Any] = {}
    if req.status is not None:
        clean_status = req.status.strip().lower()
        if clean_status not in VALID_TICKET_STATUSES:
            raise HTTPException(status_code=400, detail="Invalid ticket status")
        patch["status"] = clean_status

    upgraded_user_id: Optional[str] = None
    if req.grant_plan_tier is not None:
        if req.grant_plan_tier not in VALID_PLAN_TIERS:
            raise HTTPException(status_code=400, detail="Invalid plan_tier")
        rows, _ = await _admin_get(
            "support_tickets", {"select": "id,user_id", "id": f"eq.{safe_tid}"}
        )
        if not rows:
            raise HTTPException(status_code=404, detail="Ticket not found")
        uid = rows[0].get("user_id")
        if not uid:
            raise HTTPException(status_code=400, detail="Ticket has no associated user account")
        upgraded_user_id = _validate_record_id(str(uid), "user_id")
        await _admin_patch(
            f"profiles?id=eq.{upgraded_user_id}",
            {
                "plan_tier": req.grant_plan_tier,
                "updated_at": datetime.now(timezone.utc).isoformat(),
            },
        )
        if "status" not in patch:
            patch["status"] = "resolved"

    if not patch:
        raise HTTPException(status_code=400, detail="No fields to update")

    await _admin_patch(f"support_tickets?id=eq.{safe_tid}", patch)
    return {
        "ok": True,
        "ticket_id": safe_tid,
        "updated": patch,
        "upgraded_user_id": upgraded_user_id,
    }