# NexQuant five-session evaluation

The production TypeScript scorer compares the close with the close five trading sessions later. A score of at least 50 predicts a rise. The score is a decision statistic and has no probability interpretation. This evaluation applies only to the five-session ensemble, separate from direction-only forecasts and the legacy Python API.

## Comparison on unseen stocks

QCOM, INTC, NKE, LOW, MA, GS, COP, MRK, TGT, SBUX, GE and CSCO were excluded from base training, calibration and rule selection. Both versions scored identical dates from July 1, 2026 through the last outcome on December 18, 2026. The original formula comes from commit 323e763a. All eligible predictions count, including weak scores.

| Sample | Calls | Original | Revised | Always higher | Higher calls, old → new | Balanced accuracy, old → new |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| All eight active | 1,369 | 49.09% | 53.54% | 48.58% | 94.38% → 69.03% | 50.35% → 54.09% |
| Including partial coverage | 1,380 | 48.77% | 53.41% | 48.19% | 94.35% → 68.99% | 50.38% → 54.10% |
| Every fifth session including partial | 276 | 49.28% | 56.16% | 50.00% | 94.20% → 68.48% | 49.28% → 56.16% |
| December anchors, all eight | 108 | 27.78% | 34.26% | 23.15% | 93.52% → 75.93% | 51.61% → 47.45% |

The revision got 733 right versus 672. Its rise frequency still exceeded the observed rate by 20.45 percentage points. Balanced accuracy averages recall for rises and for flat or lower closes. December spans just nine forecast dates and balanced accuracy deteriorated. Daily windows overlap and stocks move together. These results establish neither future accuracy nor trading returns.

## Development history

Six numerical estimators (three XGBoost models, LSTM, Transformer and GCN) remain frozen through June 30, 2025. The other inputs are annual financial trends and keyword sentiment. The old weighted average treated generally positive scores as evidence of an increase.

An initial class-balanced logistic fit used 984 examples from the original eight stocks through December 2025, adding one to forty-session returns. On the first 12 additional stocks (holdoutSymbols.json), higher calls fell from 97.37% to 68.40% but accuracy dropped from 51.97% to 48.35% across 2,848 complete forecasts. We rejected this approach and moved those stocks into development.

The final logistic blend uses only the eight standardized inputs clipped to three standard deviations. Missing inputs contribute their training means. Fitting used 3,384 examples from the 20 development stocks with outcomes through June 30, 2026, inverse class weighting and C = 0.003. The logit threshold is the training mean minus 0.35 standard deviations. Feature and threshold selection used development stocks through November. The test holds out companies, with overlapping market dates. December extends beyond model selection data but we had observed December results on other stocks in the initial experiment. A prospective test is still needed.

Yahoo Finance daily closes exclude dividend income and trading costs. Annual data enters after 120 days, with no verified filing timestamps or restatement history. Google News archives are capped. Sentiment excludes the forecast day and uses ten days of deduplicated headlines. Live coverage may differ and daily bars may still be open.

## Reproduction

1. Install frontend dependencies and run `npm --prefix frontend-next test` to compile the scorer and compare it with Python fixtures.
2. To refit, run `node scripts/ensemble_data.cjs` and again with `--holdout`, then `node scripts/calibration_data.cjs`, `python scripts/fit_calibration.py` (NumPy and scikit-learn), and repeat step 1. Skip this step to keep the deployed parameters.
3. Run `node scripts/ensemble_data.cjs --validation` and `node scripts/score_ensemble.cjs`. Retry downloads for missing files. Public archives can change.
4. In frontend-next run `npm run build` and `node --test tests/production.test.cjs`.

The website serves summaries at /api/v1/backtest/ALL and paired forecasts at /api/v1/backtest/{symbol}. The previous eight-stock archive remains in commit 323e763a.
