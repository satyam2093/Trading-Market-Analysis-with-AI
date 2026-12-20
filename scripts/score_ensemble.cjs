// Run npm test in frontend-next first. Use the exact same compiled functions as the live API.
const fs = require("node:fs");
const path = require("node:path");
const root = path.join(__dirname, "../frontend-next");
const cache = path.join(root, "node_modules/.cache");
const { backtest } = require(path.join(cache, "nexquant-tests/ensemble"));
const { annualHistory } = require(path.join(cache, "nexquant-tests/statements"));
const load = name => JSON.parse(fs.readFileSync(path.join(cache, "market-test", name+".json"), "utf8"));
const peers = [load("SPY"),load("QQQ")];
const output = {};
for (const symbol of Object.keys(require(path.join(root,"lib/marketTestSymbols.json")))) {
  const reports = annualHistory(load(symbol+"-reports"),symbol,"USD");
  const headlines = [];
  for (let month=17;month<24;month++){
    const day = new Date(Date.UTC(2025,month,1)).toISOString().slice(0,10);
    headlines.push(...load(symbol+"-"+day));
  }
  const run = backtest(load(symbol),peers,reports,headlines);
  if(!run.full || !run.all) throw Error("Insufficient coverage: "+symbol);
  if (run.results.some(r => r.marketDown == null || r.drawdown == null)) throw Error("Missing SPY data: "+symbol);
  output[symbol] = run;
  console.log(symbol,run.start,run.end,run.full.n,run.december?.n);
}
fs.writeFileSync(path.join(root,"lib/ensembleResults.json"), JSON.stringify(output)+"\n");
