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

const { infer, graphModel } = require("../node_modules/.cache/nexquant-tests/ensembleInference");
const { ensemble, backtest, sentiment } = require("../node_modules/.cache/nexquant-tests/ensemble");
test("six production estimators match Python inference", () => {
  const fixture = require("./ensembleFixture.json");
  const observed = { ...infer(fixture.seq), gnn: graphModel(fixture.graph, fixture.adj) };
  for (const [key, values] of Object.entries(observed)) {
    [values].flat().forEach((v,i) => assert.ok(Math.abs(v - [fixture[key]].flat()[i]) < 1e-5, key+" "+v));
  }
});
test("future news and unseasoned financial statements cannot affect predictions", () => {
  const bars = Array.from({length: 90}, (_,i) => [new Date(Date.UTC(2026,5,1+i)).toISOString().slice(0,10), 100 + Math.sin(i)]);
  const now = Date.parse(bars.at(-1)[0]);
  const later = [[bars.at(-1)[0],"growth"],["2027-01-01","weak"]];
  assert.equal(sentiment(later,now),null);
  const annual = annualNetIncome => ({ annualNetIncome, annualTotalDebt: 20, annualOperatingRevenue: 100, annualFreeCashFlow: 5 });
  const reports = [{date:"2026-06-30",year:annual(9)},{date:"2025-06-30",year:annual(5)}];
  const partial = ensemble(bars,[],reports,later);
  assert.equal(partial.active,5);
  assert.equal(ensemble(bars,[bars,bars],reports.concat({date:"2024-06-30",year:annual(1)}),[[bars.at(-2)[0],"gain"]]).active,8);
  const first = backtest(bars,[bars,bars],reports,later);
  const altered = bars.map(([d,p],i)=>[d,i<65?p:p+100]);
  const other = backtest(altered,[altered,altered],reports,later);
  assert.ok(first.results.length>5);
  assert.deepEqual(first.results.slice(0,15),other.results.slice(0,15));
  assert.equal(first.all.previousCorrect, first.results.filter(r => (r.previousScore >= .5) === r.higher).length);
  assert.equal(first.all.correct, first.results.filter(r => (r.score >= .5) === r.higher).length);
  assert.equal(first.end,bars.at(-1)[0]);
});


test("revised ensemble matches frozen Python calibration", () => {
  const { calibratedScore } = require("../node_modules/.cache/nexquant-tests/ensemble");
  const { inputs, score } = require("./calibrationFixture.json");
  assert.ok(Math.abs(calibratedScore(inputs)-score)<1e-9);
});


test("SPY drawdown uses only the last 40 available bars and caps the adjustment", () => {
  const { marketDrawdown, calibratedScore } = require("../node_modules/.cache/nexquant-tests/ensemble");
  const bars = Array.from({length: 60}, (_,i) => [new Date(Date.UTC(2026,7,i+1)).toISOString().slice(0,10),100+i]);
  const date = bars.at(-1)[0];
  const market = bars.map(([d],i)=>[d,i===0?500:100]);
  const compute = price => ensemble(bars,[],[],[],[...market.slice(0,-1),[date,price],["2027-01-01",999]]);
  assert.equal(marketDrawdown(market.slice(-39),date),null);
  assert.equal(marketDrawdown(market,"2027-01-01"),null);
  const high = compute(100);
  assert.equal(high.drawdown,0);
  assert.equal(high.previousScore,calibratedScore(high.inputs.map(v=>v.value)));
  assert.ok(high.score > compute(95).score);
  assert.equal(compute(91).score,compute(60).score);
});
