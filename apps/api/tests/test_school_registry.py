"""Validation of the 15-school registry on AI request models."""
import pytest
from pydantic import ValidationError

import main


ALL_SCHOOLS = [
    "elliott", "harmonic", "wyckoff", "patterns", "price_action", "liquidity",
    "divergence", "volume_profile", "mtf", "regime", "gann_cycles",
    "smc", "ict", "fibonacci", "sr",
]


@pytest.mark.parametrize("school", ALL_SCHOOLS + ["confluence", "general"])
def test_chart_analyze_accepts_every_school(school):
    req = main.ChartAnalyzeRequest(symbol="BTCUSDT", timeframe="1h", school=school, candles=[])
    assert req.school == school


@pytest.mark.parametrize("school", ALL_SCHOOLS)
def test_copilot_accepts_every_school(school):
    req = main.CopilotRequest(symbol="BTCUSDT", timeframe="1h", school=school, question="bias?")
    assert req.school == school


def test_rejects_unknown_school():
    with pytest.raises(ValidationError):
        main.ChartAnalyzeRequest(symbol="BTCUSDT", timeframe="1h", school="astrology", candles=[])


def test_selected_schools_are_filtered_and_deduped():
    assert main._clean_selected_schools(["elliott", "ELLIOTT", "bogus", "smc"]) == ["elliott", "smc"]
    assert main._clean_selected_schools(None) == []
    req = main.CopilotRequest(
        symbol="BTCUSDT", timeframe="1h", school="confluence",
        selected_schools=["elliott", "harmonic"], question="bias?",
    )
    assert main._schools_suffix(req) == " restricted to schools: elliott, harmonic"
