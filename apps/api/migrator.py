"""Automatic idempotent Supabase/Postgres migration runner on API redeploy."""

from __future__ import annotations

import logging
import os
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Set, Tuple
from urllib.parse import urlparse

import httpx

logger = logging.getLogger("mersadx.migrator")

_MIGRATION_LOCK_KEY = 88421009

_LAST_MIGRATION_STATUS: Dict[str, Any] = {
    "ok": True,
    "status": "not_run",
    "applied": [],
    "baselined": [],
}


def get_migration_status() -> Dict[str, Any]:
    return dict(_LAST_MIGRATION_STATUS)

_TRACK_TABLE_SQL = """
create table if not exists public._mersadx_schema_migrations (
  version text primary key,
  applied_at timestamptz not null default now()
);
"""

# Marker checks so an existing database booted before `_mersadx_schema_migrations`
# does not fail re-running early non-idempotent DDL like `create table public.profiles`.
_LEGACY_MARKERS: Dict[str, str] = {
    "20261201000001_init.sql": "select to_regclass('public.profiles') is not null as ok;",
    "20261201000002_admin_role.sql": (
        "select exists(select 1 from information_schema.columns "
        "where table_schema='public' and table_name='profiles' and column_name='role') as ok;"
    ),
    "20261207000003_full_sync.sql": "select to_regclass('public.user_preferences') is not null as ok;",
    "20261207000004_ecosystem.sql": "select to_regclass('public.store_claims') is not null as ok;",
    "20261208000005_fixes.sql": (
        "select exists(select 1 from information_schema.columns "
        "where table_schema='public' and table_name='scripts' and column_name='description') as ok;"
    ),
    "20261209000006_security_and_fixes.sql": (
        "select (exists(select 1 from information_schema.columns "
        "where table_schema='public' and table_name='alerts' and column_name='updated_at') "
        "and to_regprocedure('public.list_public_scripts(integer)') is not null) as ok;"
    ),
    "20261211000007_security_and_hardening.sql": "select to_regclass('public.portfolio_lots') is not null as ok;",
    "20261211000008_alerts_worker_and_ecosystem.sql": "select to_regclass('public.analyst_predictions') is not null as ok;",
    "20261212000009_sync_and_alerts_fixes.sql": (
        "select exists(select 1 from information_schema.columns "
        "where table_schema='public' and table_name='user_preferences' "
        "and column_name='custom_scripts_json') as ok;"
    ),
    "20261218000012_paper_trading_server_fields.sql": (
        "select exists(select 1 from information_schema.columns "
        "where table_schema='public' and table_name='paper_orders' "
        "and column_name='liquidation_price') as ok;"
    ),
    "20261223000013_templates_journal_sync.sql": (
        "select exists(select 1 from information_schema.columns "
        "where table_schema='public' and table_name='user_preferences' "
        "and column_name='journal_data_json') as ok;"
    ),
}


def find_migrations_dir() -> Optional[Path]:
    """Locate SQL migrations inside Docker (/app/migrations) or monorepo cleanly at any path depth."""
    override = (os.getenv("MERSADX_MIGRATIONS_DIR") or "").strip()
    here = Path(__file__).resolve()
    candidates: List[Path] = []
    if override:
        candidates.append(Path(override))
    candidates.append(here.parent / "migrations")
    for ancestor in here.parents:
        candidates.append(ancestor / "infra" / "supabase" / "migrations")
    candidates.append(Path.cwd() / "migrations")
    candidates.append(Path.cwd() / "infra" / "supabase" / "migrations")
    for cand in candidates:
        try:
            if cand.is_dir() and any(cand.glob("*.sql")):
                return cand
        except OSError:
            continue
    return None


def resolve_supabase_project_ref(
    supabase_url: Optional[str] = None,
    project_id: Optional[str] = None,
) -> str:
    """Resolve the Supabase project ref from SUPABASE_PROJECT_ID or SUPABASE_URL."""
    pid = (project_id if project_id is not None else os.getenv("SUPABASE_PROJECT_ID", "")).strip()
    if pid:
        return pid
    url = (supabase_url if supabase_url is not None else os.getenv("SUPABASE_URL", "")).strip()
    if not url:
        return ""
    host = urlparse(url).hostname or ""
    if host.endswith(".supabase.co"):
        return host.split(".")[0]
    return ""


async def _exec_management_sql(
    project_ref: str, access_token: str, sql: str
) -> List[Dict[str, Any]]:
    endpoint = f"https://api.supabase.com/v1/projects/{project_ref}/database/query"
    headers = {
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json",
    }
    async with httpx.AsyncClient(timeout=20.0) as client:
        resp = await client.post(endpoint, headers=headers, json={"query": sql})
    if resp.status_code >= 400:
        raise RuntimeError(f"Supabase SQL API {resp.status_code}: {resp.text[:300]}")
    data = resp.json()
    return data if isinstance(data, list) else []


def _run_postgres_migrations_sync(db_url: str, files: List[Path]) -> Dict[str, Any]:
    """Hold a single persistent psycopg session + advisory lock across all pending migrations."""
    import psycopg  # type: ignore

    applied_now: List[str] = []
    baselined: List[str] = []
    with psycopg.connect(db_url, autocommit=True, connect_timeout=10) as conn:
        conn.execute(f"select pg_advisory_lock({_MIGRATION_LOCK_KEY});")
        try:
            with conn.transaction():
                conn.execute(_TRACK_TABLE_SQL)
            rows = conn.execute("select version from public._mersadx_schema_migrations;").fetchall()
            applied_set: Set[str] = {str(r[0]) for r in rows if r and r[0]}
            for fpath in files:
                fname = fpath.name
                if fname in applied_set:
                    continue
                marker_sql = _LEGACY_MARKERS.get(fname)
                if marker_sql:
                    try:
                        m_row = conn.execute(marker_sql).fetchone()
                        if m_row and m_row[0] is True:
                            with conn.transaction():
                                conn.execute(
                                    "insert into public._mersadx_schema_migrations (version) "
                                    "values (%s) on conflict (version) do nothing;",
                                    (fname,),
                                )
                            baselined.append(fname)
                            continue
                    except Exception as exc:
                        logger.warning("legacy marker check failed for %s: %s", fname, exc)
                sql_text = fpath.read_text(encoding="utf-8")
                with conn.transaction():
                    conn.execute(sql_text)
                    conn.execute(
                        "insert into public._mersadx_schema_migrations (version) "
                        "values (%s) on conflict (version) do nothing;",
                        (fname,),
                    )
                applied_now.append(fname)
        finally:
            try:
                conn.execute(f"select pg_advisory_unlock({_MIGRATION_LOCK_KEY});")
            except Exception as exc:
                logger.warning("pg_advisory_unlock skipped: %s", exc)
    return {
        "ok": True,
        "status": "applied",
        "mode": "postgres",
        "applied": applied_now,
        "baselined": baselined,
    }


async def apply_pending_migrations(
    migrations_dir: Optional[Path] = None,
    exec_fn: Optional[Callable[[str], Any]] = None,
) -> Dict[str, Any]:
    """Run all unapplied *.sql files in lexical order cleanly and idempotently."""
    target_dir = migrations_dir or find_migrations_dir()
    if not target_dir:
        return {"ok": True, "status": "no_migrations_dir", "applied": []}

    files = sorted(target_dir.glob("*.sql"))
    if not files:
        return {"ok": True, "status": "no_migration_files", "applied": []}

    if exec_fn is None:
        db_url = (os.getenv("SUPABASE_DB_URL") or os.getenv("DATABASE_URL") or "").strip()
        if db_url:
            try:
                import psycopg  # type: ignore  # noqa: F401
                import asyncio

                return await asyncio.to_thread(_run_postgres_migrations_sync, db_url, files)
            except ImportError:
                pass

    runner: Optional[Callable[[str], Any]] = exec_fn
    mode = "custom"

    if runner is None:
        token = (os.getenv("SUPABASE_ACCESS_TOKEN") or "").strip()
        ref = resolve_supabase_project_ref()
        if token and ref:
            mode = "management_api"

            async def _mgmt_runner(sql: str) -> List[Dict[str, Any]]:
                return await _exec_management_sql(ref, token, sql)

            runner = _mgmt_runner

    if runner is None:
        return {"ok": True, "status": "migrations_not_configured", "applied": []}

    await runner(_TRACK_TABLE_SQL)
    rows = await runner("select version from public._mersadx_schema_migrations;")
    applied_set: Set[str] = {str(r.get("version")) for r in (rows or []) if r.get("version")}

    applied_now: List[str] = []
    baselined: List[str] = []

    for fpath in files:
        fname = fpath.name
        if fname in applied_set:
            continue

        # Safely baseline already-existing legacy tables without re-running non-idempotent DDL
        marker_sql = _LEGACY_MARKERS.get(fname)
        if marker_sql:
            try:
                m_rows = await runner(marker_sql)
                if m_rows and m_rows[0].get("ok") is True:
                    safe_name = fname.replace("'", "''")
                    await runner(
                        f"insert into public._mersadx_schema_migrations (version) "
                        f"values ('{safe_name}') on conflict (version) do nothing;"
                    )
                    baselined.append(fname)
                    continue
            except Exception as exc:
                logger.warning("legacy marker check failed for %s: %s", fname, exc)

        sql_text = fpath.read_text(encoding="utf-8")
        safe_name = fname.replace("'", "''")
        if mode == "management_api":
            atomic_sql = (
                f"begin;\n"
                f"select pg_advisory_xact_lock({_MIGRATION_LOCK_KEY});\n"
                f"{sql_text}\n"
                f"insert into public._mersadx_schema_migrations (version) "
                f"values ('{safe_name}') on conflict (version) do nothing;\n"
                f"commit;"
            )
            await runner(atomic_sql)
        else:
            await runner(sql_text)
            await runner(
                f"insert into public._mersadx_schema_migrations (version) "
                f"values ('{safe_name}') on conflict (version) do nothing;"
            )
        applied_now.append(fname)

    return {
        "ok": True,
        "status": "applied",
        "mode": mode,
        "applied": applied_now,
        "baselined": baselined,
    }


async def run_startup_migrations() -> Dict[str, Any]:
    """Run startup migrations cleanly without crashing API boot on transient network blips."""
    global _LAST_MIGRATION_STATUS
    try:
        res = await apply_pending_migrations()
        _LAST_MIGRATION_STATUS = dict(res)
        logger.info("startup_migrations %s", res)
        return res
    except Exception as exc:
        logger.warning("startup_migrations skipped due to error: %s", exc)
        err_res = {"ok": False, "status": "error", "error": str(exc), "applied": []}
        _LAST_MIGRATION_STATUS = dict(err_res)
        return err_res
