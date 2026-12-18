import json
from pathlib import Path

import market


def test_curated_catalog_matches_shared_json():
    catalog_path = Path(__file__).resolve().parents[3] / "packages" / "shared" / "src" / "curated-assets.json"
    assert catalog_path.is_file(), f"Missing shared catalog at {catalog_path}"
    data = json.loads(catalog_path.read_text(encoding="utf-8"))

    assert set(market.CURATED.keys()) == {"forex", "us", "metals", "indices", "egx", "tadawul"}
    for key in ("forex", "us", "metals", "egx", "tadawul"):
        expected = [(e["symbol"], e["nameEn"], e["nameAr"]) for e in data[key]]
        assert market.CURATED[key] == expected

    expected_indices = [
        (e["symbol"], e["nameEn"], e["nameAr"])
        for e in [*data["traditionalIndices"], *data["cryptoIndices"]]
    ]
    assert market.CURATED["indices"] == expected_indices
    assert set(market.CRYPTO_INDEX_META.keys()) == {e["symbol"] for e in data["cryptoIndices"]}
    assert market.VALID_ASSET_CLASSES == set(market.CURATED.keys()) | {"crypto"}
