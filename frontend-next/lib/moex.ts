import { get } from "node:https";
import root from "./moexRoot.json";

// The exchange uses the Russian NCA. Scope that root to this one HTTPS request.
// No redirects, custom hostnames or process-wide changes to TLS trust.
type Bar = { open: number; high: number; low: number; close: number; volume: number; time: number };
let pending: Promise<Bar[]> | undefined;
let expires = 0;

export function moexBars(): Promise<Bar[]> {
  if (pending && expires > Date.now()) return pending;
  expires = Date.now() + 30000;
  const from = new Date(Date.now() - 210 * 86400000).toISOString().slice(0, 10);
  const url = "https://iss.moex.com/iss/engines/stock/markets/index/securities/IMOEX/candles.json?interval=24&iss.meta=off&from=" + from;
  pending = new Promise<Bar[]>((resolve, reject) => {
    get(url, { ca: root.pem, signal: AbortSignal.timeout(5000) }, res => {
      if (res.statusCode !== 200) {
        res.resume();
        reject(Error("MOEX status " + res.statusCode));
        return;
      }
      let body = "";
      res.setEncoding("utf8");
      res.on("error", reject);
      res.on("data", chunk => { body += chunk; });
      res.on("end", () => {
        try {
          const { columns, data } = JSON.parse(body).candles;
          const bars: Bar[] = data.map((row: unknown[]) => {
            const field = (key: string) => row[columns.indexOf(key)];
            return { open: field("open"), high: field("high"), low: field("low"), close: field("close"),
              volume: field("volume"), time: Date.parse(String(field("begin")).replace(" ", "T") + "Z") / 1000 };
          });
          resolve(bars.filter(b => [b.open,b.high,b.low,b.close,b.time].every(n => Number.isFinite(n) && n > 0)));
        } catch (error) { reject(error); }
      });
    }).on("error", reject);
  }).catch(error => {
    console.warn("IMOEX history unavailable", error.message);
    expires = 0;
    return [];
  });
  return pending;
}

export async function moexChart() {
  const bars = await moexBars();
  if (!bars.length) return null;
  return {
    timestamp: bars.map(b => b.time),
    indicators: { quote: [{
      open: bars.map(b => b.open), close: bars.map(b => b.close),
      high: bars.map(b => b.high), low: bars.map(b => b.low), volume: bars.map(b => b.volume),
    }] },
  };
}
