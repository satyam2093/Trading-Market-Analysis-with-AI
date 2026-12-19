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
  assert.equal(signal.data_status, "UNAVAILABLE");
  assert.equal(signal.analysis, null);
  assert.equal(signal.models_breakdown, undefined);
  const fundamentals = await (await get("/api/v1/fundamentals/NIFTY50")).json();
  assert.equal(fundamentals.data_status, "UNAVAILABLE");
  assert.equal(fundamentals.metrics, null);
});
