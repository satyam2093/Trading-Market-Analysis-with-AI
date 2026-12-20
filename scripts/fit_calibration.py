"""Fit a regularized stack on the 20 development tickers only.
Run node scripts/calibration_data.cjs after npm test.
"""
import json
from pathlib import Path
import numpy as np
from sklearn.linear_model import LogisticRegression

root = Path(__file__).resolve().parents[1] / "frontend-next"
data = [r for group in ("ensemble", "unseen") for r in json.loads((root / f"node_modules/.cache/{group}-dev.json").read_text())]
cutoff = "2026-06-30"
train = [r for r in data if r["end"] <= cutoff]
assert not set(r["symbol"] for r in data).intersection(json.loads((root/"lib/validationSymbols.json").read_text()))
assert all(r["date"] > "2025-06-30" for r in data)
x = np.array([r["x"][:8] for r in train], dtype=float)
y = np.array([r["y"] for r in train])
mu, sd = np.nanmean(x, axis=0), np.nanstd(x, axis=0)
assert (sd > 0).all()
z = np.nan_to_num((x - mu) / sd).clip(-3, 3)
clf = LogisticRegression(C=.003, class_weight="balanced", max_iter=1000).fit(z, y)
logits = clf.decision_function(z)
# Offset selected on the development universe, before evaluating new stocks.
threshold = logits.mean() - .35 * logits.std()
weights = dict(cutoff=cutoff, samples=len(train), means=mu.tolist(), scales=sd.tolist(),
               coefficients=clf.coef_[0].tolist(), offset=float(clf.intercept_[0]-threshold))
(root / "lib/calibration.json").write_text(json.dumps(weights, indent=2, allow_nan=False) + "\n")
check = dict(inputs=x[50].tolist(), score=float(1/(1+np.exp(threshold-logits[50]))))
(root / "tests/calibrationFixture.json").write_text(json.dumps(check, indent=2, allow_nan=False) + "\n")
print("Stack fitted", len(train), "last label", max(r["end"] for r in train))
