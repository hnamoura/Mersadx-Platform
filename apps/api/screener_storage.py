"""Idempotent Supabase PostgREST persistence with graceful in-memory fallback.

- Uses SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY (matching repo conventions).
- Never crashes requests or offline tests if credentials are missing, Supabase is unreachable,
  or the Phase G migration tables have not yet been applied.
- Automatically prunes snapshots older than 60 days so DB size stays compact (< 15 MB).
"""

from __future__ import annotations

import logging
import os
import time
import uuid
from collections import deque
from datetime import datetime, timedelta, timezone
from typing import Any, Deque, Dict, List, Optional, Tuple

import httpx

logger = logging.getLogger("mersadx.screener.storage")

RETENTION_DAYS = 60
MAX_MEMORY_SNAPSHOTS_PER_KEY = 4000
MAX_DEDUPE_KEYS = 20000
PRUNE_INTERVAL_SEC = 3600.0 * 6  # prune at most every 6h
RETRY_SUPABASE_INTERVAL_SEC = 300.0

_TF_BUCKET_SECONDS: Dict[str, int] = {
    "15m": 900,
    "1h": 3600,
    "4h": 14400,
    "1d": 86400,
}


def compute_candle_bucket(created_at: Optional[str], timeframe: str) -> int:
    tf_sec = _TF_BUCKET_SECONDS.get((timeframe or "1h").lower(), 3600)
    dt = _parse_iso(created_at) or _now_utc()
    return int(dt.timestamp() // tf_sec)


def _now_utc() -> datetime:
    return datetime.now(timezone.utc)


def _now_iso() -> str:
    return _now_utc().isoformat()


def _parse_iso(ts: Optional[str]) -> Optional[datetime]:
    if not ts:
        return None
    try:
        clean = str(ts).replace("Z", "+00:00")
        dt = datetime.fromisoformat(clean)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except ValueError:
        return None


class ScreenerStorage:
    """Supabase-backed snapshot & IC state store with transparent in-memory fallback."""

    def __init__(
        self,
        supabase_url: Optional[str] = None,
        service_role_key: Optional[str] = None,
        http_client: Optional[httpx.AsyncClient] = None,
    ) -> None:
        self._explicit_url = supabase_url
        self._explicit_key = service_role_key
        self._injected_client = http_client
        self._own_client: Optional[httpx.AsyncClient] = None

        self._warned_fallback = False
        self._persistence_mode: str = "memory_fallback"
        self._last_error: Optional[str] = None
        self._retry_after_mono: float = 0.0
        self._last_prune_mono: float = -PRUNE_INTERVAL_SEC

        # Bounded in-memory stores: key = f"{market}:{timeframe}"
        self._mem_snapshots: Dict[str, Deque[Dict[str, Any]]] = {}
        self._mem_ic_state: Dict[str, Dict[str, Any]] = {}
        # Supabase 500 MB free-tier guardrail: at most 1 snapshot per (symbol, timeframe, candle_bucket)
        self._dedupe_buckets: Dict[Tuple[str, str, str, int], float] = {}

        if self._url and self._key:
            self._persistence_mode = "supabase"
        else:
            self._switch_to_memory("Supabase credentials not configured")

    @property
    def _url(self) -> str:
        raw = self._explicit_url if self._explicit_url is not None else os.getenv("SUPABASE_URL", "")
        return raw.rstrip("/")

    @property
    def _key(self) -> str:
        if self._explicit_key is not None:
            return self._explicit_key
        return os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")

    @property
    def persistence_mode(self) -> str:
        return self._persistence_mode

    def get_status(self) -> Dict[str, Any]:
        total_mem = sum(len(q) for q in self._mem_snapshots.values())
        return {
            "persistence_mode": self._persistence_mode,
            "configured": bool(self._url and self._key),
            "memory_snapshot_count": total_mem,
            "memory_ic_keys": len(self._mem_ic_state),
            "last_error": self._last_error,
        }

    def _headers(self, prefer: str = "") -> Dict[str, str]:
        h = {
            "apikey": self._key,
            "Authorization": f"Bearer {self._key}",
            "Content-Type": "application/json",
        }
        if prefer:
            h["Prefer"] = prefer
        return h

    def _switch_to_memory(self, reason: str) -> None:
        self._persistence_mode = "memory_fallback"
        self._last_error = (reason or "")[:240]
        self._retry_after_mono = time.monotonic() + RETRY_SUPABASE_INTERVAL_SEC
        if not self._warned_fallback:
            logger.warning("Screener storage using memory_fallback: %s", self._last_error)
            self._warned_fallback = True

    def _can_use_supabase(self) -> bool:
        if not (self._url and self._key):
            return False
        if self._persistence_mode == "supabase":
            return True
        # Periodically retry Supabase if it was previously unreachable
        if self._injected_client is not None or time.monotonic() >= self._retry_after_mono:
            return True
        return False

    async def _get_client(self) -> httpx.AsyncClient:
        if self._injected_client is not None:
            return self._injected_client
        if self._own_client is None or self._own_client.is_closed:
            self._own_client = httpx.AsyncClient(timeout=10.0)
        return self._own_client

    async def close(self) -> None:
        if self._own_client is not None and not self._own_client.is_closed:
            await self._own_client.aclose()
        self._own_client = None

    @staticmethod
    def _bucket_key(market: str, timeframe: str) -> str:
        return f"{(market or 'crypto').lower()}:{(timeframe or '1h').lower()}"

    def _mem_add_snapshots(self, rows: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        stored: List[Dict[str, Any]] = []
        for raw in rows:
            row = dict(raw)
            row.setdefault("id", str(uuid.uuid4()))
            row.setdefault("created_at", _now_iso())
            key = self._bucket_key(str(row.get("market") or "crypto"), str(row.get("timeframe") or "1h"))
            q = self._mem_snapshots.get(key)
            if q is None:
                q = deque(maxlen=MAX_MEMORY_SNAPSHOTS_PER_KEY)
                self._mem_snapshots[key] = q
            q.append(row)
            stored.append(row)
        return stored

    def _mem_prune(self, retention_days: int = RETENTION_DAYS) -> int:
        cutoff = _now_utc() - timedelta(days=retention_days)
        removed = 0
        for key, q in list(self._mem_snapshots.items()):
            kept = deque(
                (r for r in q if ((_parse_iso(r.get("created_at")) or _now_utc()) >= cutoff)),
                maxlen=MAX_MEMORY_SNAPSHOTS_PER_KEY,
            )
            removed += len(q) - len(kept)
            self._mem_snapshots[key] = kept
        return removed

    @staticmethod
    def _is_missing_table_response(resp: httpx.Response) -> bool:
        if resp.status_code == 404:
            return True
        text = resp.text or ""
        return "PGRST205" in text or "does not exist" in text.lower() or "schema cache" in text.lower()

    def _dedupe_key(self, row: Dict[str, Any]) -> Tuple[str, str, str, int]:
        market = str(row.get("market") or "crypto").lower()
        symbol = str(row["symbol"]).upper()
        timeframe = str(row.get("timeframe") or "1h").lower()
        bucket = compute_candle_bucket(row.get("created_at"), timeframe)
        return (market, symbol, timeframe, bucket)

    async def insert_snapshots(self, rows: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        if not rows:
            return []
        prepared: List[Dict[str, Any]] = []
        now_iso = _now_iso()
        now_ep = time.time()
        for r in rows:
            created_at = r.get("created_at") or now_iso
            item = {
                "symbol": str(r["symbol"]).upper(),
                "timeframe": str(r.get("timeframe") or "1h").lower(),
                "market": str(r.get("market") or "crypto").lower(),
                "z_vector": r.get("z_vector") or {},
                "regime_probs": r.get("regime_probs") or {},
                "entry_price": float(r["entry_price"]),
                "entry_atr": float(r["entry_atr"]),
                "funding_rate_hourly": r.get("funding_rate_hourly"),
                "y_1h": r.get("y_1h"),
                "y_4h": r.get("y_4h"),
                "y_12h": r.get("y_12h"),
                "y_24h": r.get("y_24h"),
                "mfe_4h": r.get("mfe_4h"),
                "mae_4h": r.get("mae_4h"),
                "resolved_at": r.get("resolved_at"),
                "created_at": created_at,
            }
            dk = self._dedupe_key(item)
            if dk in self._dedupe_buckets:
                continue
            if len(self._dedupe_buckets) >= MAX_DEDUPE_KEYS:
                # Drop oldest quarter of dedupe keys safely
                drop_n = MAX_DEDUPE_KEYS // 4
                for old_k in list(self._dedupe_buckets.keys())[:drop_n]:
                    self._dedupe_buckets.pop(old_k, None)
            self._dedupe_buckets[dk] = now_ep
            prepared.append(item)

        if not prepared:
            return []

        if self._can_use_supabase():
            try:
                client = await self._get_client()
                resp = await client.post(
                    f"{self._url}/rest/v1/screener_shadow_snapshots",
                    headers=self._headers("return=representation"),
                    json=prepared,
                )
                if resp.status_code in (200, 201):
                    self._persistence_mode = "supabase"
                    self._last_error = None
                    data = resp.json()
                    saved = data if isinstance(data, list) else prepared
                    # Opportunistically prune old rows beyond 60 days
                    if time.monotonic() - self._last_prune_mono >= PRUNE_INTERVAL_SEC:
                        await self.prune_expired(RETENTION_DAYS)
                    return saved
                if self._is_missing_table_response(resp):
                    self._switch_to_memory(f"screener_shadow_snapshots not migrated ({resp.status_code})")
                else:
                    self._switch_to_memory(f"Supabase insert failed ({resp.status_code}): {resp.text[:160]}")
            except Exception as exc:
                self._switch_to_memory(f"Supabase insert error: {exc}")

        saved_mem = self._mem_add_snapshots(prepared)
        if time.monotonic() - self._last_prune_mono >= PRUNE_INTERVAL_SEC:
            self._mem_prune(RETENTION_DAYS)
            self._last_prune_mono = time.monotonic()
        return saved_mem

    async def fetch_snapshots(
        self,
        market: str = "crypto",
        timeframe: str = "1h",
        limit: int = 2500,
        resolved_only: bool = False,
    ) -> List[Dict[str, Any]]:
        if self._can_use_supabase():
            try:
                client = await self._get_client()
                params: Dict[str, str] = {
                    "market": f"eq.{market.lower()}",
                    "timeframe": f"eq.{timeframe.lower()}",
                    "order": "created_at.desc",
                    "limit": str(max(1, min(limit, 5000))),
                    "select": "*",
                }
                if resolved_only:
                    params["resolved_at"] = "not.is.null"
                resp = await client.get(
                    f"{self._url}/rest/v1/screener_shadow_snapshots",
                    headers=self._headers(),
                    params=params,
                )
                if resp.status_code == 200:
                    self._persistence_mode = "supabase"
                    self._last_error = None
                    rows = resp.json()
                    return rows if isinstance(rows, list) else []
                if self._is_missing_table_response(resp):
                    self._switch_to_memory(f"screener_shadow_snapshots not migrated ({resp.status_code})")
                else:
                    self._switch_to_memory(f"Supabase select failed ({resp.status_code})")
            except Exception as exc:
                self._switch_to_memory(f"Supabase select error: {exc}")

        key = self._bucket_key(market, timeframe)
        items = list(self._mem_snapshots.get(key) or ())
        if resolved_only:
            items = [r for r in items if r.get("resolved_at") is not None]
        items.sort(key=lambda r: str(r.get("created_at") or ""), reverse=True)
        return items[:limit]

    async def fetch_unresolved_snapshots(
        self, market: str = "crypto", timeframe: str = "1h", limit: int = 400
    ) -> List[Dict[str, Any]]:
        if self._can_use_supabase():
            try:
                client = await self._get_client()
                resp = await client.get(
                    f"{self._url}/rest/v1/screener_shadow_snapshots",
                    headers=self._headers(),
                    params={
                        "market": f"eq.{market.lower()}",
                        "timeframe": f"eq.{timeframe.lower()}",
                        "resolved_at": "is.null",
                        "order": "created_at.asc",
                        "limit": str(max(1, min(limit, 1000))),
                        "select": "*",
                    },
                )
                if resp.status_code == 200:
                    self._persistence_mode = "supabase"
                    self._last_error = None
                    rows = resp.json()
                    return rows if isinstance(rows, list) else []
                if self._is_missing_table_response(resp):
                    self._switch_to_memory(f"screener_shadow_snapshots not migrated ({resp.status_code})")
            except Exception as exc:
                self._switch_to_memory(f"Supabase unresolved query error: {exc}")

        key = self._bucket_key(market, timeframe)
        items = [r for r in (self._mem_snapshots.get(key) or ()) if r.get("resolved_at") is None]
        items.sort(key=lambda r: str(r.get("created_at") or ""))
        return items[:limit]

    async def update_snapshot_outcomes(self, snapshot_id: str, patch: Dict[str, Any]) -> bool:
        if not snapshot_id or not patch:
            return False
        if self._can_use_supabase():
            try:
                client = await self._get_client()
                resp = await client.patch(
                    f"{self._url}/rest/v1/screener_shadow_snapshots",
                    headers=self._headers("return=minimal"),
                    params={"id": f"eq.{snapshot_id}"},
                    json=patch,
                )
                if resp.status_code in (200, 204):
                    self._persistence_mode = "supabase"
                    return True
                if self._is_missing_table_response(resp):
                    self._switch_to_memory(f"screener_shadow_snapshots not migrated ({resp.status_code})")
            except Exception as exc:
                self._switch_to_memory(f"Supabase patch error: {exc}")

        for q in self._mem_snapshots.values():
            for row in q:
                if str(row.get("id")) == str(snapshot_id):
                    row.update(patch)
                    return True
        return False

    async def prune_expired(self, retention_days: int = RETENTION_DAYS) -> int:
        cutoff_iso = (_now_utc() - timedelta(days=retention_days)).isoformat()
        self._last_prune_mono = time.monotonic()
        if self._can_use_supabase():
            try:
                client = await self._get_client()
                resp = await client.delete(
                    f"{self._url}/rest/v1/screener_shadow_snapshots",
                    headers=self._headers("return=representation"),
                    params={"created_at": f"lt.{cutoff_iso}"},
                )
                if resp.status_code in (200, 204):
                    self._persistence_mode = "supabase"
                    if resp.status_code == 200 and isinstance(resp.json(), list):
                        return len(resp.json())
                    return 0
                if self._is_missing_table_response(resp):
                    self._switch_to_memory(f"screener_shadow_snapshots not migrated ({resp.status_code})")
            except Exception as exc:
                self._switch_to_memory(f"Supabase prune error: {exc}")
        return self._mem_prune(retention_days)

    async def upsert_ic_state(
        self,
        market: str,
        timeframe: str,
        state: Dict[str, Any],
    ) -> bool:
        key = self._bucket_key(market, timeframe)
        payload = {
            "id": key,
            "market": market.lower(),
            "timeframe": timeframe.lower(),
            "ic_weights": state.get("ic_weights") or {},
            "effective_n": state.get("effective_n") or {},
            "sample_count": int(state.get("sample_count") or 0),
            "oos_hit_rate": state.get("oos_hit_rate"),
            "mean_realized_ev_atr": state.get("mean_realized_ev_atr"),
            "feature_names": list(state.get("feature_names") or []),
            "updated_at": _now_iso(),
        }
        self._mem_ic_state[key] = payload
        if self._can_use_supabase():
            try:
                client = await self._get_client()
                resp = await client.post(
                    f"{self._url}/rest/v1/screener_ic_state",
                    headers=self._headers("resolution=merge-duplicates,return=minimal"),
                    json=payload,
                )
                if resp.status_code in (200, 201, 204):
                    self._persistence_mode = "supabase"
                    self._last_error = None
                    return True
                if self._is_missing_table_response(resp):
                    self._switch_to_memory(f"screener_ic_state not migrated ({resp.status_code})")
                else:
                    self._switch_to_memory(f"Supabase ic_state upsert failed ({resp.status_code})")
            except Exception as exc:
                self._switch_to_memory(f"Supabase ic_state upsert error: {exc}")
        return False

    async def fetch_ic_state(self, market: str, timeframe: str) -> Optional[Dict[str, Any]]:
        key = self._bucket_key(market, timeframe)
        if self._can_use_supabase():
            try:
                client = await self._get_client()
                resp = await client.get(
                    f"{self._url}/rest/v1/screener_ic_state",
                    headers=self._headers(),
                    params={"id": f"eq.{key}", "select": "*", "limit": "1"},
                )
                if resp.status_code == 200:
                    self._persistence_mode = "supabase"
                    self._last_error = None
                    rows = resp.json()
                    if isinstance(rows, list) and rows:
                        self._mem_ic_state[key] = rows[0]
                        return rows[0]
                    return None
                if self._is_missing_table_response(resp):
                    self._switch_to_memory(f"screener_ic_state not migrated ({resp.status_code})")
            except Exception as exc:
                self._switch_to_memory(f"Supabase ic_state select error: {exc}")
        return self._mem_ic_state.get(key)

    async def clear_all(self) -> int:
        """Delete all OOS snapshots and learned IC state (explicit admin reset ONLY)."""
        mem_deleted = sum(len(q) for q in self._mem_snapshots.values())
        sb_deleted: Optional[int] = None
        if self._can_use_supabase():
            try:
                client = await self._get_client()
                resp_snaps = await client.delete(
                    f"{self._url}/rest/v1/screener_shadow_snapshots",
                    headers=self._headers("return=representation"),
                    params={"id": "not.is.null"},
                )
                if resp_snaps.status_code in (200, 204):
                    self._persistence_mode = "supabase"
                    if resp_snaps.status_code == 200 and isinstance(resp_snaps.json(), list):
                        sb_deleted = len(resp_snaps.json())
                    else:
                        sb_deleted = 0
                elif self._is_missing_table_response(resp_snaps):
                    self._switch_to_memory(f"screener_shadow_snapshots not migrated ({resp_snaps.status_code})")
                else:
                    logger.warning("Supabase snapshots reset failed (%s)", resp_snaps.status_code)

                resp_ic = await client.delete(
                    f"{self._url}/rest/v1/screener_ic_state",
                    headers=self._headers("return=minimal"),
                    params={"id": "not.is.null"},
                )
                if resp_ic.status_code not in (200, 204) and self._is_missing_table_response(resp_ic):
                    self._switch_to_memory(f"screener_ic_state not migrated ({resp_ic.status_code})")
            except Exception as exc:
                self._switch_to_memory(f"Supabase clear_all error: {exc}")

        self._mem_snapshots.clear()
        self._mem_ic_state.clear()
        self._dedupe_buckets.clear()
        self._last_prune_mono = -PRUNE_INTERVAL_SEC
        return sb_deleted if sb_deleted is not None else mem_deleted


_default_storage: Optional[ScreenerStorage] = None


def get_screener_storage() -> ScreenerStorage:
    global _default_storage
    if _default_storage is None:
        _default_storage = ScreenerStorage()
    return _default_storage
