import pandas as pd
import pytest

from src.api.app import get_ensemble_signal, market_service


@pytest.mark.parametrize("count,status", [(0, "UNAVAILABLE"), (4, "LIVE"), (20, "UNAVAILABLE")])
def test_no_signal_for_insufficient_market_data(monkeypatch, count, status):
    monkeypatch.setattr(
        market_service,
        "fetch_processed_market_data",
        lambda *args, **kwargs: {
            "df": pd.DataFrame({"close": [100.0] * count}),
            "data_status": status,
        },
    )
    result = get_ensemble_signal("NIFTY50", trading_style="SWING")
    assert result["signal"] == "NO_TRADE"
    assert result["data_status"] == "UNAVAILABLE"
    assert result.get("analysis") is None
    assert "models_breakdown" not in result
