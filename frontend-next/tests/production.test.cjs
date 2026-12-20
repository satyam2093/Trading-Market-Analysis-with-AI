// Run after npm run build with node --test tests/production.test.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const next = require("next");

test("NIFTY50 starts without a signal, invented ratios or a live badge", async t => {
  const app = next({ dev: false });
  await app.prepare();
  const server = http.createServer(app.getRequestHandler());
  t.after(async () => {
    server.closeAllConnections();
    server.close();
    await app.close();
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const get = async path => {
    const res = await fetch("http://127.0.0.1:" + server.address().port + path);
    assert.equal(res.status, 200);
    return res;
  };

  const html = await (await get("/assets/NIFTY50")).text();
  assert.match(html, /Signal unavailable/);
  assert.doesNotMatch(html, /BUY OUTLOOK|82%|LIVE FEED|28\.4x|25,790\.25/);

  const signal = await (await get("/api/v1/ensemble/NIFTY50")).json();
  if (signal.analysis) {
    assert.equal(signal.analysis.horizon, 5);
    assert.equal(signal.analysis.inputs.length, 8);
    assert.ok(signal.analysis.active >= 5 && signal.analysis.active <= 7);
  } else assert.equal(signal.data_status, "UNAVAILABLE");
  assert.equal(signal.models_breakdown, undefined);
  const fundamentals = await (await get("/api/v1/fundamentals/NIFTY50")).json();
  assert.equal(fundamentals.data_status, "NOT_APPLICABLE");
  assert.equal(fundamentals.metrics, null);
  const archive = await (await get("/api/v1/backtest/ALL")).json();
  assert.equal(archive.runs.length, 16);
  for (const run of archive.runs) {
    const { results } = await (await get("/api/v1/backtest/" + run.ticker)).json();
    const full = results.filter(row => row.active === 8);
    assert.equal(run.full.n, full.length);
    assert.equal(run.full.correct, full.filter(r => r.higher === r.predictedHigher).length);
    assert.equal(run.full.alwaysHigher, full.filter(r => r.higher).length / full.length);
    assert.equal(run.full.previousCorrect, full.filter(r => r.higher === (r.previousScore >= .5)).length);
    assert.equal(run.full.previousHigher, full.filter(r => r.previousHigher).length);
    assert.equal(run.full.trueHigher, full.filter(r => r.predictedHigher && r.higher).length);
    assert.equal(run.falling.n, full.filter(r => r.marketDown === true).length);
    assert.equal(run.falling.n + run.rising.n, full.length);
    assert.equal(run.stressed?.n ?? 0, full.filter(r => r.drawdown >= .05).length);
    assert.ok(results.every(r => r.drawdown != null && r.previousScore > r.score && r.predictedHigher === (r.score >= .5)));
    assert.equal(run.december?.n ?? 0, full.filter(r => r.date >= "2026-12-01").length);
    assert.equal(archive.calibratedThrough, "2026-06-30");
    assert.ok(results.every(row => row.date > archive.calibratedThrough && row.end > row.date));
  }
});
