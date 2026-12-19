const test = require("node:test");
const assert = require("node:assert/strict");
const { readOutlook } = require("../node_modules/.cache/nexquant-tests/outlook");
const { quoteStatus, priceRule } = require("../node_modules/.cache/nexquant-tests/quote");
const { fetchLiveQuoteFromServer, fetchOHLCVFromServer } = require("../node_modules/.cache/nexquant-tests/serverMarketService");

const prediction = {
  asset_id: "NIFTY50", trading_style: "SWING", timeframe: "1d", data_status: "DELAYED",
  analysis: {
    signal: "HOLD", regime: "SIDEWAYS", risk_level: "LOW", confidence: 0.52,
    bullish_probability: 0.21, bearish_probability: 0.27, sideways_probability: 0.52,
  },
};
const read = data => readOutlook(data, "NIFTY50", "SWING", "1d");

test("missing, mismatched and unavailable analyses never create a signal", () => {
  for (const payload of [null, {}, { analysis: null }, { asset_id: "BTC" },
    { data_status: "UNAVAILABLE" }, { timeframe: "5m" }, { trading_style: "INVESTOR" }]) {
    assert.equal(read(payload === null || !Object.keys(payload).length ? payload : { ...prediction, ...payload }), null);
  }
});

test("scores convert once and invalid probabilities are rejected", () => {
  assert.equal(read(prediction).confidence, 52);
  const withAnalysis = fields => read({ ...prediction, analysis: { ...prediction.analysis, ...fields } });
  assert.equal(withAnalysis({ confidence: 0 }).confidence, 0);
  assert.equal(withAnalysis({ confidence: 82 }), null);
  assert.equal(withAnalysis({ bullish_probability: 0.99 }), null);
});

test("LIVE requires a valid price and a recent provider timestamp", () => {
  const now = Date.now();
  const quote = { price: 100, data_status: "LIVE", provider_timestamp: new Date(now).toISOString() };
  assert.equal(quoteStatus(quote, now), "LIVE");
  assert.equal(quoteStatus(quote, now + 60001), "DELAYED");
  assert.equal(quoteStatus(quote, now - 1), "DELAYED");
  assert.equal(quoteStatus({ ...quote, provider_timestamp: null }), "DELAYED");
  assert.equal(quoteStatus({ ...quote, market_status: "CLOSED" }), "MARKET_CLOSED");
  assert.equal(quoteStatus({ ...quote, price: null }), "UNAVAILABLE");
});

test("price rule requires two real prices and never returns AI confidence", () => {
  for (const value of [null, 0, NaN, Infinity, -1]) {
    assert.equal(priceRule({ price: value, previous_close: 100 }, "SWING"), null);
    assert.equal(priceRule({ price: 100, previous_close: value }, "SWING"), null);
  }
  assert.deepEqual(priceRule({ price: 102, previous_close: 100 }, "SWING"),
    { direction: "Up", change: 2, threshold: 0.5 });
});

test("historical Yahoo bars and old quotes cannot become live on refresh", async t => {
  const timestamp = [1700000000];
  const bar = { open: [100], high: [102], low: [99], close: [101], volume: [40] };
  const result = { timestamp, indicators: { quote: [bar] }, meta: { regularMarketPrice: 101, regularMarketTime: timestamp[0] } };
  t.mock.method(global, "fetch", async () => Response.json({ chart: { result: [result] } }));
  const quote = await fetchLiveQuoteFromServer("NIFTY50");
  assert.equal(quote.data_status, "DELAYED");
  assert.equal(quote.change_pct, null);
  assert.equal((await fetchOHLCVFromServer("NIFTY50")).data_status, "DELAYED");
});

test("provider outage returns no price or quote timestamp", async t => {
  t.mock.method(global, "fetch", async () => { throw Error("offline"); });
  const quote = await fetchLiveQuoteFromServer("NIFTY50");
  assert.equal(quote.price, null);
  assert.equal(quote.provider_timestamp, null);
  assert.equal(quote.data_status, "UNAVAILABLE");
});

const { features, predictRow, directionForecast } = require("../node_modules/.cache/nexquant-tests/directionModel");
const { extractAnnual } = require("../node_modules/.cache/nexquant-tests/statements");
test("all daily forecasts match the Python models and technical features", () => {
  const expected = require("./direction.json");
  const bars = Array.from({ length: 120 }, (_, i) => {
    const close = 100 + i * 0.05 + Math.sin(i / 3) * 2;
    return { close, high: close + 1, low: close - 1, volume: 100 + i, unix_time: 1700000000 + i * 86400 };
  });
  const row = features(bars);
  row.forEach((value, i) => assert.ok(Math.abs(expected.row[i] - value) < 1e-6, "feature " + i));
  for (const h of predictRow(row)) assert.ok(Math.abs(expected.probs[h.days] - h.up) < 1e-6);
  assert.equal(directionForecast(bars, 1800000000000), null);
  assert.equal(features(bars.slice(0, 10)), null);
});

test("financials never combine periods, symbols or currencies", () => {
  const field = (name, day, currency = "USD") => ({
    meta: { type: [name], symbol: ["AAPL"] },
    [name]: [{ asOfDate: day, periodType: "12M", currencyCode: currency, reportedValue: { raw: 10 } }]
  });
  const series = [field("annualNetIncome", "2024-09-30"), field("annualStockholdersEquity", "2023-09-30"),
    field("annualStockholdersEquity", "2024-09-30", "INR")];
  assert.equal(extractAnnual(series, "AAPL", "USD"), null);
  series.push(field("annualTotalRevenue", "2024-09-30"));
  assert.equal(extractAnnual(series, "AAPL", "USD").date, "2024-09-30");
  assert.equal(extractAnnual(series, "NVDA", "USD"), null);
});
