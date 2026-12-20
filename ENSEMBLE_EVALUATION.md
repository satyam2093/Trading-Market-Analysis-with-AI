# NexQuant five-session evaluation

The Vercel ensemble endpoint and the historical scorer use the same TypeScript inference functions. The separate direction-only forecasts for 1, 5 and 20 sessions use different checkpoints. This report does not measure those forecasts or the legacy Python API.

## Historical test

Models used data from January 2022 through June 30, 2025, including only targets that ended by that cutoff. Training used 12,399 sequences and 7,479 graphs. The evaluation began July 1, 2025 and its last outcome was November 30, 2026. We did not retrain on the test observations.

Each observation compares the current close with the close five trading sessions later. A score of at least 50 predicts higher. The baseline always predicts higher. The eight stocks are AAPL, MSFT, NVDA, JPM, XOM, KO, WMT and JNJ. We inspected the first three stocks before broadening the sample. No model weights or thresholds were adjusted after that check.

| Sample | Predictions | Correct | Accuracy | Always higher | Predicted higher |
| --- | ---: | ---: | ---: | ---: | ---: |
| All eight inputs present | 2,774 | 1,560 | 56.24% | 56.38% | 2,736 |
| All available inputs | 2,816 | 1,573 | 55.86% | 56.00% | 2,778 |
| Every fifth session, all available inputs | 568 | 316 | 55.63% | 55.99% | 562 |

The ensemble is strongly biased toward higher prices. The full sample contains only 38 flat-or-lower calls. There is no demonstrated advantage over the baseline. The results do not establish profitability, calibration or performance outside these stocks. Overlapping windows and cross-stock correlations mean observations are dependent.

## Inputs and limits

- The daily features are one-, five- and twenty-session log returns, twenty-session volatility and distance from the twenty-session moving average. The graph uses the target and two benchmark funds, normally SPY and QQQ, aligned on shared dates.
- The regime classifier and graph classify moves beyond ±1%, giving half credit to the middle class in the score. Direction, LSTM and Transformer predict a higher close. Forecast annualized volatility attenuates distance from 50 and cannot independently reverse direction.
- Two rule-based modules score annual financial trends and dated headline sentiment. The first compares revenue, earnings and debt with the preceding fiscal year and takes the sign of free cash flow. It requires three available comparisons. The news module deduplicates titles, scores keywords and weights the prior ten days with a three-day half-life. News from the forecast day is excluded.
- Annual figures from Yahoo Finance enter after a 120-day lag. The archive has no verified original release timestamps or restatement history. Historical Google News RSS searches are capped and can differ from live coverage. Prices are Yahoo daily closes, with no dividend income, fees or trading simulation.
- Historical results are a frozen snapshot. The live endpoint may include an unfinished daily bar. Missing components are excluded and labeled. Indices and crypto have no company statements.

## Reproduction

Run from the repository root with Node, the frontend dependencies and Python requirements installed.

1. Run `node scripts/ensemble_data.cjs` to cache public provider inputs under the ignored frontend node_modules directory.
2. Run `python scripts/train_production.py` to regenerate the six price models and Python reference fixture. Skip this step to retain the deployed weights.
3. Run `npm --prefix frontend-next test` to compile the inference code and verify parity.
4. Run `node scripts/score_ensemble.cjs` to regenerate the per-forecast audit data. Public sources may revise or remove historical records.
5. From the repository root, run `npm --prefix frontend-next run build`. Change into frontend-next and run `node --test tests/production.test.cjs`.

The website reads the scored observations at /api/v1/backtest/ALL and /api/v1/backtest/{symbol}. The latter exposes each forecast date, outcome date, active count, score, predicted direction and actual direction.
