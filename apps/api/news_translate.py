"""Optional cached Arabic translation of news headlines/summaries via the free LLM router.

Strictly $0: uses only already-configured free providers (Groq / Gemini free / OpenRouter free).
Native Arabic articles bypass the LLM entirely. EN->AR translation uses a curated 40+ term
financial glossary, few-shot examples, multi-batch chunking (<= 14 per call), and a
deterministic post-translation calque guard.
"""
from __future__ import annotations

import hashlib
import json
import re
import time
from typing import Any, Callable, Dict, List, Optional, Tuple

TRANSLATION_TTL = 6 * 3600.0
MAX_CACHE = 2000
MAX_BATCH = 14

_cache: Dict[str, tuple] = {}

_ARABIC_RE = re.compile(r"[\u0600-\u06FF]")

# 46-term curated EN -> AR financial & crypto glossary injected into the system prompt.
FINANCIAL_GLOSSARY: Tuple[Tuple[str, str], ...] = (
    ("options expiry", "انتهاء صلاحية عقود الخيارات"),
    ("short squeeze", "ضغط مراكز البيع على المكشوف"),
    ("long squeeze", "ضغط مراكز الشراء"),
    ("funding rate", "معدل التمويل"),
    ("open interest", "الفائدة المفتوحة"),
    ("spot ETF", "صندوق مؤشر فوري"),
    ("futures ETF", "صندوق عقود آجلة"),
    ("liquidation", "تصفية المراكز"),
    ("halving", "التنصيف"),
    ("rally", "ارتفاع قوي"),
    ("pullback", "تراجع تصحيحي"),
    ("hawkish", "متشدد نقدياً"),
    ("dovish", "متساهل نقدياً"),
    ("show-me story", "قصة تحتاج لإثبات عملي"),
    ("order book", "سجل الأوامر"),
    ("market cap", "القيمة السوقية"),
    ("dominance", "الهيمنة السوقية"),
    ("all-time high", "أعلى مستوى تاريخي"),
    ("all-time low", "أدنى مستوى تاريخي"),
    ("resistance", "مستوى مقاومة"),
    ("support", "مستوى دعم"),
    ("breakout", "اختراق"),
    ("breakdown", "كسر هبوطي"),
    ("consolidation", "تماسك سعري"),
    ("volatility", "تقلبات سعرية"),
    ("liquidity", "السيولة"),
    ("inflows", "تدفقات داخلة"),
    ("outflows", "تدفقات خارجة"),
    ("yield curve", "منحنى العائد"),
    ("basis points", "نقطة أساس"),
    ("rate cut", "خفض أسعار الفائدة"),
    ("rate hike", "رفع أسعار الفائدة"),
    ("inflation", "التضخم"),
    ("stagflation", "الركود التضخمي"),
    ("treasury yields", "عوائد سندات الخزانة"),
    ("quantitative tightening", "التشديد الكمي"),
    ("quantitative easing", "التيسير الكمي"),
    ("stablecoin", "عملة مستقرة"),
    ("staking", "تخزين العملات الرقمية"),
    ("whale", "حوت سوقي"),
    ("hashrate", "قوة التعدين"),
    ("perp", "عقد دائم"),
    ("perpetual futures", "عقود آجلة دائمة"),
    ("leverage", "الرافعة المالية"),
    ("margin call", "نداء الهامش"),
    ("bear market", "سوق هابط"),
    ("bull market", "سوق صاعد"),
)

_GLOSSARY_BLOCK = "\n".join(f"- {en} -> {ar}" for en, ar in FINANCIAL_GLOSSARY)

# Deterministic post-translation fixes for known literal small-LLM calques.
_CALQUE_REPLACEMENTS: Tuple[Tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"قصة\s+إظهار|عرض\s+القصة", re.IGNORECASE), "قصة تحتاج لإثبات عملي"),
    (re.compile(r"انتهاء\s+خيارات(?!\s+ال)"), "انتهاء صلاحية عقود الخيارات"),
    (re.compile(r"عصر\s+قصير|ضغط\s+قصير"), "ضغط مراكز البيع على المكشوف"),
    (re.compile(r"معدل\s+التمويلية"), "معدل التمويل"),
    (re.compile(r"الفائدة\s+المفتوح(?!ة)"), "الفائدة المفتوحة"),
    (re.compile(r"فائدة\s+مفتوحة"), "الفائدة المفتوحة"),
    (re.compile(r"صندوق\s+(?:تداول|بورصة)\s+بقعة"), "صندوق مؤشر فوري"),
    (re.compile(r"سوق\s+الثور"), "سوق صاعد"),
    (re.compile(r"سوق\s+الدب"), "سوق هابط"),
    (re.compile(r"نداء\s+الهامش\s+المالي"), "نداء الهامش"),
    (re.compile(r"نقاط\s+القاعدة"), "نقاط أساس"),
    (re.compile(r"\s*[-–—|]\s*(?:Yahoo Finance|Reuters|Bloomberg)\s*$", re.IGNORECASE), ""),
    (re.compile(r"^(?:Show Story|WATCH:|LIVE:)\s*", re.IGNORECASE), ""),
)

_SYSTEM = (
    "You are a senior Arabic financial news editor for MersadX. Translate each English "
    "financial headline (and optional summary) into natural, idiomatic Modern Standard Arabic "
    "used by Arab business outlets (Asharq Business, Al Arabiya Economy, Argaam).\n"
    "Rules:\n"
    "1. Never translate literally word-for-word; use standard Arabic financial phrasing.\n"
    "2. Keep tickers (BTC, ETH, SOL, NVDA), numbers, percentages, and proper names intact.\n"
    "3. Drop boilerplate prefixes like 'Show Story', 'WATCH:', 'LIVE:', '- Yahoo Finance'.\n"
    "4. Reply with ONLY a JSON array of objects "
    '{"i": <index>, "title": "...", "summary": "..."} in the same order, no commentary.\n\n'
    "Financial Glossary:\n"
    f"{_GLOSSARY_BLOCK}\n\n"
    "Examples:\n"
    'Input: [{"i":0,"title":"Bitcoin faces $4B options expiry as funding rate cools","summary":"Traders watch open interest."}]\n'
    'Output: [{"i":0,"title":"البيتكوين يواجه انتهاء صلاحية عقود خيارات بقيمة 4 مليارات دولار مع تراجع معدل التمويل","summary":"يراقب المتداولون مستويات الفائدة المفتوحة."}]\n'
    'Input: [{"i":0,"title":"Short squeeze sparks SOL rally after spot ETF inflows","summary":""}]\n'
    'Output: [{"i":0,"title":"ضغط مراكز البيع على المكشوف يشعل ارتفاعاً قوياً في SOL عقب تدفقات داخلة إلى الصندوق الفوري","summary":""}]\n'
    'Input: [{"i":0,"title":"Fed stays hawkish, dampening hopes for a near-term rate cut","summary":""}]\n'
    'Output: [{"i":0,"title":"الفيدرالي يتمسك بنبرة متشددة نقدياً ما يضعف آمال خفض أسعار الفائدة قريباً","summary":""}]'
)


def _key(text: str) -> str:
    return hashlib.sha1(text.strip().encode("utf-8")).hexdigest()


def _cache_get(text: str) -> Optional[Dict[str, str]]:
    hit = _cache.get(_key(text))
    if hit and hit[0] > time.time():
        return hit[1]
    return None


def _cache_put(text: str, value: Dict[str, str]) -> None:
    if len(_cache) >= MAX_CACHE:
        for k in sorted(_cache, key=lambda x: _cache[x][0])[: MAX_CACHE // 4]:
            _cache.pop(k, None)
    _cache[_key(text)] = (time.time() + TRANSLATION_TTL, value)


def clear_translation_cache() -> None:
    """Clear the process-local translation cache (for tests)."""
    _cache.clear()


def is_arabic(text: str) -> bool:
    return bool(_ARABIC_RE.search(text or ""))


def apply_financial_calque_guard(text: str) -> str:
    """Rewrite known literal small-LLM mistranslations into proper financial Arabic."""
    cleaned = (text or "").strip()
    if not cleaned:
        return ""
    for pattern, replacement in _CALQUE_REPLACEMENTS:
        cleaned = pattern.sub(replacement, cleaned)
    return re.sub(r"\s+", " ", cleaned).strip()


def parse_translation_json(raw: str) -> List[Dict[str, Any]]:
    """Extract the first JSON array from an LLM reply; return [] on any failure."""
    if not raw:
        return []
    raw = re.sub(r"<think>.*?</think>", "", raw, flags=re.S)
    start, end = raw.find("["), raw.rfind("]")
    if start < 0 or end <= start:
        return []
    try:
        data = json.loads(raw[start : end + 1])
    except Exception:
        return []
    return [d for d in data if isinstance(d, dict)] if isinstance(data, list) else []


def _strip_en_boilerplate(text: str) -> str:
    cleaned = (text or "").strip()
    cleaned = re.sub(r"^(?:show\s+story|watch|live|breaking)\s*[:\-–—|]*\s*", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s*[-–—|]\s*(?:yahoo\s+finance|reuters|bloomberg)\s*$", "", cleaned, flags=re.IGNORECASE)
    return cleaned.strip()


async def translate_articles_ar(
    articles: List[Dict[str, Any]],
    provider_factory: Callable[[], Any],
) -> Dict[str, Any]:
    """Return {articles, translated(bool), reason?}. Never raises."""
    out = [dict(a) for a in articles]
    pending: List[int] = []
    for idx, art in enumerate(out):
        title = str(art.get("title") or "").strip()
        summary = str(art.get("summary") or "").strip()
        if not title:
            continue
        # Native Arabic feed articles bypass LLM translation completely with titleAr populated.
        if art.get("nativeAr"):
            art["titleAr"] = title
            if summary and not art.get("summaryAr"):
                art["summaryAr"] = summary
            art["nativeAr"] = True
            continue
        # Other Arabic-text headlines are also skipped without calling the LLM.
        if is_arabic(title):
            continue
        cache_key_text = title + "\n" + summary
        cached = _cache_get(cache_key_text)
        if cached:
            art["titleAr"] = cached["title"]
            if cached.get("summary"):
                art["summaryAr"] = cached["summary"]
        else:
            pending.append(idx)

    if not pending:
        return {"articles": out, "translated": any(bool(a.get("titleAr")) for a in out)}

    try:
        provider = provider_factory()
    except Exception:
        return {
            "articles": out,
            "translated": any(bool(a.get("titleAr")) for a in out),
            "reason": "unconfigured",
        }

    any_provider_error = False
    # Multi-batch chunking so items past MAX_BATCH are translated instead of dropped.
    for start_idx in range(0, len(pending), MAX_BATCH):
        batch = pending[start_idx : start_idx + MAX_BATCH]
        payload = [
            {
                "i": n,
                "title": _strip_en_boilerplate(str(out[i].get("title") or "")),
                "summary": _strip_en_boilerplate(str(out[i].get("summary") or "")),
            }
            for n, i in enumerate(batch)
        ]
        try:
            raw = await provider.generate(
                _SYSTEM,
                json.dumps(payload, ensure_ascii=False),
                temperature=0.1,
            )
        except Exception:
            any_provider_error = True
            continue

        for row in parse_translation_json(raw):
            try:
                n = int(row.get("i"))
            except Exception:
                continue
            if not 0 <= n < len(batch):
                continue
            t_ar = apply_financial_calque_guard(str(row.get("title") or ""))
            if not t_ar:
                continue
            s_ar = apply_financial_calque_guard(str(row.get("summary") or ""))
            art = out[batch[n]]
            art["titleAr"] = t_ar
            if s_ar:
                art["summaryAr"] = s_ar
            _cache_put(
                str(art.get("title") or "").strip() + "\n" + str(art.get("summary") or "").strip(),
                {"title": t_ar, "summary": s_ar},
            )

    translated = any(bool(a.get("titleAr")) for a in out)
    result: Dict[str, Any] = {"articles": out, "translated": translated}
    if not translated and pending:
        result["reason"] = "provider_failed" if any_provider_error else "parse_failed"
    return result
