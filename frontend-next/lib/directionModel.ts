import weights from "./direction.json";
import type { CandleDataPoint } from "./serverMarketService";

type Tree = number | [number, number, Tree, Tree];
type Forest = { bias: number; trees: Tree[] };
const models = weights.models as unknown as Record<string, Forest>;

function evaluate(tree: Tree, row: number[]): number {
  while (typeof tree !== "number") {
    const [column, threshold, left, right]: [number, number, Tree, Tree] = tree;
    tree = Math.fround(row[column]) < Math.fround(threshold) ? left : right;
  }
  return tree;
}

export function predictRow(row: number[]) {
  if (row.length !== weights.features.length || !row.every(Number.isFinite)) return null;
  return Object.entries(models).map(([days, forest]) => {
    const logit = forest.trees.reduce<number>((sum, tree) => sum + evaluate(tree, row), forest.bias);
    return { days: Number(days), up: 1 / (1 + Math.exp(-logit)) };
  });
}

// Mirror src/features/technical.py and ta's Wilder smoothing on daily bars.
export function features(bars: CandleDataPoint[]) {
  if (bars.length < 60) return null;
  let fast = bars[0].close, slow = fast, ema20 = fast, ema50 = fast;
  let signal = 0, gain = 0, loss = 0, plus = 0, minus = 0, tr = 0, adx = 0;
  for (let i = 1; i < bars.length; i++) {
    const { close, high, low } = bars[i], prev = bars[i - 1];
    const delta = close - prev.close;
    fast += (close - fast) * 2 / 13;
    slow += (close - slow) * 2 / 27;
    signal += (fast - slow - signal) / 5;
    ema20 += (close - ema20) * 2 / 21;
    ema50 += (close - ema50) * 2 / 51;
    gain = (gain * 13 + Math.max(delta, 0)) / 14;
    loss = (loss * 13 + Math.max(-delta, 0)) / 14;
    const u = high - prev.high, d = prev.low - low;
    const factor = i > 14 ? 13 / 14 : 1;
    plus = plus * factor + (u > d && u > 0 ? u : 0);
    minus = minus * factor + (d > u && d > 0 ? d : 0);
    tr = tr * factor + Math.max(high, prev.close) - Math.min(low, prev.close);
    if (i >= 14) {
      const dx = tr && plus + minus ? 100 * Math.abs(plus - minus) / (plus + minus) : 0;
      adx = i <= 27 ? adx + dx / 14 : (13 * adx + dx) / 14;
    }
  }
  const tail = bars.slice(-20), close = tail[19].close;
  const change = (n: number) => close / bars[bars.length - 1 - n].close - 1;
  const logs = tail.map((bar, i) => Math.log(bar.close / bars[bars.length - 21 + i].close));
  const meanLog = logs.reduce((s, x) => s + x, 0) / 20;
  const vol = Math.sqrt(logs.reduce((s, x) => s + (x - meanLog) ** 2, 0) * 252 / 19);
  const mean = tail.reduce((s, b) => s + b.close, 0) / 20;
  const sd = Math.sqrt(tail.reduce((s, b) => s + (b.close - mean) ** 2, 0) / 20);
  const avgVolume = tail.reduce((s, b) => s + b.volume, 0) / 20;
  if (!sd) return null;
  const macd = fast - slow;
  return [change(1), change(5), change(20), vol, loss ? 100 * gain / (gain + loss) : 100,
    macd, signal, macd - signal, adx, 0.5 + (close - mean) / (4 * sd),
    ema20 / (ema50 + 1e-8), tail[19].volume / (avgVolume + 1e-8)];
}

export function directionForecast(bars: CandleDataPoint[], now = Date.now()) {
  const latest = bars.at(-1);
  if (!latest || !Number.isFinite(latest.unix_time)) return null;
  const age = now - latest.unix_time * 1000;
  if (age < 0 || age > 7 * 86400000) return null;
  const row = features(bars);
  const horizons = row && predictRow(row);
  return horizons ? { model: "XGBoost", as_of: latest.timestamp, horizons } : null;
}
