import marketTest from "./marketTestSymbols.json";
import heldOut from "./validationSymbols.json";
import { fetchOHLCVFromServer, resolveAssetMetadata } from "./serverMarketService";
import { annual } from "./statements";
import { ensemble, type Headline } from "./ensemble";
import type { Bar } from "./ensembleInference";

const queries: Record<string, string> = {
  ...heldOut, ...marketTest,
  AAPL: "Apple", MSFT: "Microsoft", NVDA: "Nvidia", JPM: "JPMorgan", XOM: "Exxon",
  KO: "Coca-Cola", WMT: "Walmart", JNJ: "Johnson Johnson",
};

async function news(symbol: string): Promise<Headline[]> {
  const asset = resolveAssetMetadata(symbol);
  const term = [queries[asset.symbol] ?? asset.name, asset.symbol, asset.asset_type === "STOCK" ? "stock" : ""].join(" ");
  const url = "https://news.google.com/rss/search?q=" + encodeURIComponent(term + " when:14d") + "&hl=en-US&gl=US&ceid=US:en";
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(3500), next: { revalidate: 1800 } });
    if (!res.ok) return [];
    const headlines: Headline[] = [];
    for (const item of (await res.text()).split("<item>").slice(1)) {
      const date = item.match(/<pubDate>(.*?)<\/pubDate>/)?.[1];
      const title = item.match(/<title>(.*?)<\/title>/)?.[1];
      if (date && title) headlines.push([date, title]);
    }
    return headlines;
  } catch { return []; }
}

export async function liveEnsemble(symbol: string) {
  const asset = resolveAssetMetadata(symbol);
  const peerSymbols = ["SPY","QQQ","DIA"].filter(s => s !== asset.symbol).slice(0,2);
  const [target, peers, reports, headlines] = await Promise.all([
    fetchOHLCVFromServer(symbol, 120),
    Promise.all(peerSymbols.map(s => fetchOHLCVFromServer(s, 120))),
    asset.asset_type === "STOCK" ? annual(asset.provider_symbol, asset.currency) : [],
    news(symbol),
  ]);
  const series = (response: typeof target) => response.data.map((bar): Bar => [bar.timestamp.slice(0,10), bar.close]);
  const bars = series(target);
  const day = bars.at(-1)?.[0];
  if (!day || Date.now() - Date.parse(day) > 7 * 86400000 || Date.parse(day) > Date.now()) return null;
  // Exclude the same US session for markets that close before New York.
  const sameSession = ["NYSE","NASDAQ","SNP","DJI"].includes(asset.exchange);
  const panel = peers.map(p => series(p).filter(([d]) => sameSession || d < day));
  const result = ensemble(bars, panel, reports, headlines, asset.symbol === "SPY" ? bars : panel[0]);
  return result && { ...result, peers: peerSymbols };
}
