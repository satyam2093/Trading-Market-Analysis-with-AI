// Fetch public inputs locally. No raw stories or price histories are shipped.
const fs = require("node:fs");
const path = require("node:path");
const marketTest = process.argv.includes("--market-test");
const validation = marketTest || process.argv.includes("--validation");
const holdout = validation || process.argv.includes("--holdout");
const dir = path.join(__dirname, "../frontend-next/node_modules/.cache",marketTest ? "market-test" : validation ? "validation" : holdout ? "unseen" : "ensemble");
fs.mkdirSync(dir, {recursive: true});
const names = marketTest ? require("../frontend-next/lib/marketTestSymbols.json") : validation ? require("../frontend-next/lib/validationSymbols.json") : holdout ? require("../frontend-next/lib/holdoutSymbols.json") : {AAPL:"Apple", MSFT:"Microsoft", NVDA:"Nvidia", JPM:"JPMorgan", XOM:"Exxon", KO:"Coca-Cola", WMT:"Walmart", JNJ:"Johnson Johnson"};
const symbols = [...Object.keys(names), "SPY","QQQ",...(holdout ? [] : ["GOOGL","AMZN","META","TSLA","TCS.NS","RELIANCE.NS","^NSEI","BTC-USD","ETH-USD"])];
async function download(file, url, parse) {
  const dest = path.join(dir, file+".json");
  if(fs.existsSync(dest)) return;
  const response = await fetch(url, {headers:{"User-Agent":"Mozilla/5.0"},signal:AbortSignal.timeout(15000)});
  if(!response.ok) throw Error(file+" HTTP "+response.status);
  const data = parse(await response.text());
  if(!data?.length) throw Error("No records for "+file);
  fs.writeFileSync(dest, JSON.stringify(data));
  console.log(file, data.length);
}
async function main() {
  for(const symbol of symbols) {
    const key = encodeURIComponent(symbol);
    const range = holdout ? "period1=1756684800&period2=1797638400" : "period1=1640995200&period2=1796083200";
    await download(symbol,"https://query1.finance.yahoo.com/v8/finance/chart/"+key+"?interval=1d&"+range, text=>{
      const chart = JSON.parse(text).chart.result[0];
      return chart.timestamp.map((t,i)=>[new Date(t*1000).toISOString().slice(0,10),chart.indicators.quote[0].close[i]]).filter(r=>r[1]>0);
    });
  }
  for(const [symbol,name] of Object.entries(names)) {
    const types = "annualNetIncome,annualOperatingRevenue,annualStockholdersEquity,annualTotalDebt,annualFreeCashFlow";
    await download(symbol+"-reports","https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/"+symbol+"?symbol="+symbol+"&type="+types+"&period1=1640995200&period2=1798000000",text=>JSON.parse(text).timeseries.result);
    for(let month=marketTest?17:holdout?11:6;month<(holdout?24:23);month++){
      const day = m=>new Date(Date.UTC(2025,m,1)).toISOString().slice(0,10);
      if(fs.existsSync(path.join(dir,symbol+"-"+day(month)+".json"))) continue;
      const q = encodeURIComponent(name+" "+symbol+" stock after:"+day(month)+" before:"+day(month+1));
      await download(symbol+"-"+day(month),"https://news.google.com/rss/search?q="+q+"&hl=en-US&gl=US&ceid=US:en",text=>
        text.split("<item>").slice(1).map(item=>[item.match(/<pubDate>(.*?)<\/pubDate>/)?.[1], item.match(/<title>(.*?)<\/title>/)?.[1]]).filter(([d,title])=>title && Number.isFinite(Date.parse(d)))
      ).catch(e=>console.warn(e.message));
      await new Promise(resolve=>setTimeout(resolve,400));
    }
  }
}
main().catch(e=>{console.error(e);process.exitCode=1});
