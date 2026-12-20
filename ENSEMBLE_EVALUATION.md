# NexQuant five-session evaluation

## Market declines and bias

The comparison uses 16 stocks excluded from base training, calibration and decision-rule selection. Both versions scored the same five-session windows, starting July 1, 2026 with outcomes through December 18, 2026. TXN, AMAT, ADBE, ORCL, F, GM, DHI, CMG, C, AXP, SLB, EOG, ABBV, LLY, PEP and PG are new to this evaluation. Market dates overlap development dates. This is a cross-stock test. A prospective test on later dates remains necessary.

| Sample | Calls | Prior | Revised | Always higher | Always flat or lower | Higher calls, prior → revised |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| All eight inputs | 1,830 | 51.97% | 56.23% | 47.27% | 52.73% | 73.55% → 57.38% |
| SPY fell over the next five sessions | 1,099 | 49.50% | 54.41% | 42.58% | 57.42% | 72.34% → 56.51% |
| SPY flat or higher over the next five sessions | 731 | 55.68% | 58.96% | 54.31% | 45.69% | 75.38% → 58.69% |
| SPY already down at least 5% | 336 | 49.11% | 58.63% | 42.86% | 57.14% | 77.68% → 41.37% |
| December forecast dates | 144 | 36.11% | 56.25% | 25.69% | 74.31% | 86.81% → 43.06% |
| Including partial inputs | 1,840 | 51.90% | 56.20% | 47.23% | 52.77% | 73.48% → 57.34% |
| Every fifth session including partial inputs | 368 | 55.71% | 58.70% | 51.36% | 48.64% | 71.74% → 57.88% |

The first five rows require all eight inputs. The revision got 1,029 right versus 951 overall and improved on 13 stocks, tied on one and declined on two. Balanced accuracy rose from 53.26% to 56.65%. The higher-call rate still exceeded the observed rise rate by 10.11 percentage points.

The model caught 472 of 965 flat or lower closes, up from 285 (29.53% to 48.91%). It caught 557 of 865 rises, down from 666 (76.99% to 64.39%). The always-flat-or-lower benchmark beat both versions during realized SPY declines and in December. These filters use later outcomes or particular dates and cannot establish a reliable trading strategy. December covers only nine forecast dates. Adjacent windows overlap and different stocks can move together.

## Method

The prior score reproduces commit 4f458436. The six price estimators (three XGBoost models, LSTM, Transformer and GCN) were trained through June 30, 2025. The other two inputs are financial trends and keyword sentiment. A class-balanced logistic model combines the eight standardized inputs using 3,384 training examples through June 30, 2026. Missing inputs use training means.

We compared fixed thresholds, trailing trends and peak-to-close drawdowns on earlier development and validation stocks. Before scoring the 16 new stocks, we fixed a reduction of 0.02 plus the SPY drawdown fraction capped at 0.08 in the prior log odds. Drawdown uses the latest available close against the highest of 40 available closes, including that close. Missing or stale SPY history leaves only the 0.02 reduction. The adjustment is applied globally but measured here only on US stocks. No base weights changed. A score of 50 or above predicts a rise. Scores have no probability interpretation.

The already-down filter uses information at the forecast close. Realized SPY declines are labeled after inference by comparing SPY on the forecast and outcome dates. Yahoo Finance closes exclude dividends and trading costs. Annual figures enter after 120 days, with no verified original filing timestamps or restatement history. Google News coverage is capped and excludes the forecast day. Live data can include unfinished sessions.

## Reproduction

1. Install frontend dependencies and run `npm --prefix frontend-next test` for the shared TypeScript scorer and parity checks.
2. Run `node scripts/ensemble_data.cjs --market-test` to cache public data. Retry missing files. Provider archives can change.
3. Run `node scripts/score_ensemble.cjs` to regenerate the paired audit archive using the checked-in calibration.
4. In frontend-next run `npm run build` and `node --test tests/production.test.cjs`.

The site serves summaries at /api/v1/backtest/ALL and paired forecasts at /api/v1/backtest/{symbol}. See [the previous report](https://github.com/satyam2093/Trading-Market-Analysis-with-AI/blob/4f458436/ENSEMBLE_EVALUATION.md) for calibration history and the earlier 12-stock sample.
