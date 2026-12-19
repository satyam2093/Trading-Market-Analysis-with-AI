"""Export the repository's daily XGBoost classifiers for Vercel and generate parity fixtures."""
import json
import math
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import ta

root = Path(__file__).resolve().parents[1]
data = joblib.load(root / "models/trained/price_direction.joblib")
features = data["features"]


def compact(node):
    if "leaf" in node:
        return node["leaf"]
    children = {child["nodeid"]: child for child in node["children"]}
    return [features.index(node["split"]), node["split_condition"],
            compact(children[node["yes"]]), compact(children[node["no"]])]


def export(clf):
    booster = clf.get_booster()
    learner = json.loads(booster.save_config())["learner"]
    assert learner["objective"]["name"] == "binary:logistic"
    assert booster.feature_names == features
    base = float(learner["learner_model_param"]["base_score"].strip("[]"))
    return dict(bias=math.log(base / (1 - base)),
                trees=[compact(json.loads(t)) for t in booster.get_dump(dump_format="json")])


models = {h: export(clf) for h, clf in data["models"].items()}
frontend = root / "frontend-next"
(frontend / "lib/direction.json").write_text(json.dumps(dict(features=features, models=models), separators=(",", ":")))

# Deterministic test-only series for checking both technical features and tree inference.
i = np.arange(120)
c = pd.Series(100 + i * 0.05 + np.sin(i / 3) * 2)
macd = ta.trend.MACD(c, fillna=True)
row = [*(c.pct_change(n).iloc[-1] for n in [1, 5, 20]),
       np.log(c / c.shift(1)).tail(20).std() * np.sqrt(252),
       ta.momentum.rsi(c, fillna=True).iloc[-1], macd.macd().iloc[-1],
       macd.macd_signal().iloc[-1], macd.macd_diff().iloc[-1],
       ta.trend.ADXIndicator(c+1, c-1, c, fillna=True).adx().iloc[-1],
       ta.volatility.BollingerBands(c, fillna=True).bollinger_pband().iloc[-1],
       c.ewm(span=20, adjust=False).mean().iloc[-1] / (c.ewm(span=50, adjust=False).mean().iloc[-1] + 1e-8),
       219 / (209.5 + 1e-8)]
probs = {h: float(clf.predict_proba(pd.DataFrame([row], columns=features))[0, 1])
         for h, clf in data["models"].items()}
(frontend / "tests/direction.json").write_text(json.dumps(dict(row=row, probs=probs), indent=2))
