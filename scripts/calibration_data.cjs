// Both development groups exclude the final validation stocks.
const fs = require("node:fs");
const path = require("node:path");
const cache = path.join(__dirname,"../frontend-next/node_modules/.cache");
for (const group of ["ensemble","unseen"]) {
  const load = name => JSON.parse(fs.readFileSync(path.join(cache,group,name+".json")));
  const { ensemble } = require(path.join(cache,"nexquant-tests/ensemble"));
  const { annualHistory } = require(path.join(cache,"nexquant-tests/statements"));
  const peers = [load("SPY"),load("QQQ")];
  const output = [];
  for (const symbol of group === "unseen" ? Object.keys(require("../frontend-next/lib/holdoutSymbols.json")) : ["AAPL","MSFT","NVDA","JPM","XOM","KO","WMT","JNJ"]) {
    const reports = annualHistory(load(symbol+"-reports"),symbol,"USD");
    const news = [];
    for(let m=group==="ensemble"?6:11;m<(group==="ensemble"?23:24);m++) news.push(...load(symbol+"-"+new Date(Date.UTC(2025,m,1)).toISOString().slice(0,10)));
    const bars = load(symbol);
    for(let i=60;i+5<bars.length;i++) {
      if(bars[i][0]<(group==="ensemble"?"2025-07-01":"2026-01-01") || bars[i+5][0]>"2026-11-30") continue;
      const history = bars.slice(i-59,i+1);
      const pred = ensemble(history,peers,reports,news);
      const x = pred.inputs.map(v=>v.value);
      output.push({symbol,date:bars[i][0],end:bars[i+5][0],x,y:Number(bars[i+5][1]>bars[i][1])});
    }
  }
  fs.writeFileSync(path.join(cache,group+"-dev.json"),JSON.stringify(output));
}
