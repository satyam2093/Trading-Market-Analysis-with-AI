import { numerical, trainedThrough, type Bar } from "./ensembleInference";
import calibration from "./calibration.json";

export type Report = { date: string; year: Record<string, number> };
export type Headline = [string, string];
const DAY = 86400000;

// Frozen, class-balanced logistic stack. Center missing inputs at their
// training means and clip extremes to limit their effect on the decision.
export function calibratedScore(values: (number | null)[]) {
  if (values.length !== calibration.means.length) throw Error("Unexpected feature count");
  const logit = values.reduce<number>((s, v, i) => {
    if (v == null) return s;
    const z = (v - calibration.means[i]) / calibration.scales[i];
    return s + calibration.coefficients[i] * Math.max(-3, Math.min(3, z));
  }, calibration.offset);
  return 1 / (1 + Math.exp(-logit));
}

function financial(reports: Report[], asOf: number) {
  // Reject recent periods without reliable public filing timestamps.
  const eligible = reports.filter(r => Date.parse(r.date) + 120 * DAY <= asOf)
    .sort((a,b) => b.date.localeCompare(a.date));
  const [recent, prior] = eligible;
  if (!prior || asOf - Date.parse(recent.date) > 550 * DAY) return null;
  const gap = (Date.parse(recent.date) - Date.parse(prior.date)) / DAY;
  if (gap < 330 || gap > 400) return null;
  const a = recent.year, b = prior.year;
  const points = [
    a.annualOperatingRevenue - b.annualOperatingRevenue,
    a.annualNetIncome - b.annualNetIncome,
    b.annualTotalDebt - a.annualTotalDebt,
    a.annualFreeCashFlow,
  ].filter(Number.isFinite);
  if (points.length < 3) return null;
  return { score: points.reduce((s,x) => s + (x > 0 ? 1 : x === 0 ? .5 : 0), 0) / points.length, period: recent.date };
}

export function sentiment(headlines: Headline[], asOf: number) {
  let total = 0, weight = 0;
  const seen = new Set<string>();
  for (const [date, title] of headlines) {
    const time = Date.parse(date), age = asOf - time;
    // Exclude the entire forecast day because archive timestamps can be date-only.
    if (!Number.isFinite(age) || age <= 0 || age > 10 * DAY || !title) continue;
    const text = title.toLowerCase().split(" - ")[0].replace(/[^a-z0-9 ]/g, " ").trim();
    if (seen.has(text)) continue;
    seen.add(text);
    const pos = text.match(/\b(gains?|beats?|rises?|rally|rallies|surges?|upgrades?|record|growth|strong|jumps?|bullish|outperforms?|soars?|boosts?)\b/g)?.length ?? 0;
    const neg = text.match(/\b(loss(es)?|miss(es)?|falls?|drops?|slumps?|downgrades?|cuts?|weak|tumbles?|bearish|crash|declines?|slides?|plunges?|warning)\b/g)?.length ?? 0;
    const w = Math.pow(.5, age / (3 * DAY));
    total += Math.sign(pos - neg) * w;
    weight += w;
  }
  return weight ? { score: .5 + .5 * total / weight, count: seen.size } : null;
}

export function ensemble(bars: Bar[], peers: Bar[][], reports: Report[], headlines: Headline[]) {
  const date = bars.at(-1)?.[0];
  if (!date || date <= trainedThrough || !Number.isFinite(Date.parse(date))) return null;
  const prices = numerical(bars.slice(-60), peers);
  if (!prices) return null;
  const statement = financial(reports, Date.parse(date));
  const news = sentiment(headlines, Date.parse(date));
  const directional = (p: number[]) => p[1] + p[0] / 2;
  // Original benchmark weights in src/models/trading_style.py. Volatility attenuates conviction
  // toward neutral. It has no intrinsic upward or downward direction.
  const inputs = [
    { name: "Market regime · XGBoost", weight: .20, value: directional(prices.regime) },
    { name: "Direction · XGBoost", weight: .15, value: prices.direction },
    { name: "Volatility · XGBoost", weight: .10, value: Math.max(0, prices.volatility) },
    { name: "LSTM", weight: .12, value: prices.lstm },
    { name: "Temporal Transformer", weight: .15, value: prices.transformer },
    { name: "Market graph · GCN", weight: .08, value: prices.graph && directional(prices.graph) },
    { name: "Statement trends", weight: .10, value: statement?.score ?? null },
    { name: "Headline sentiment", weight: .10, value: news?.score ?? null },
  ];
  if (inputs.some(i => i.value != null && !Number.isFinite(i.value))) return null;
  const voters = inputs.filter((item,i) => i !== 2 && item.value != null);
  const total = voters.reduce((s,v) => s + v.weight, 0);
  const mean = voters.reduce((s,v) => s + v.weight * v.value!, 0) / total;
  const previousScore = .5 + (mean - .5) * (1 - inputs[2].weight * Math.min(1, inputs[2].value!));
  const score = calibratedScore(inputs.map(v => v.value));
  if (!Number.isFinite(score)) return null;
  return { date, trainedThrough, calibratedThrough: calibration.cutoff, horizon: 5, score, previousScore,
    direction: score >= .5 ? "Higher" : "Flat or lower", active: voters.length + 1,
    inputs: inputs.map(({name,value},i) => ({name, value, coefficient: calibration.coefficients[i]})),
    statementPeriod: statement?.period ?? null, headlines: news?.count ?? 0 };
}

export function backtest(bars: Bar[], peers: Bar[][], reports: Report[], headlines: Headline[]) {
  const results: { date: string; end: string; active: number; score: number; previousScore: number; previousHigher: boolean; predictedHigher: boolean; higher: boolean; correct: boolean }[] = [];
  for (let i = 39; i + 5 < bars.length; i++) {
    if (bars[i][0] <= calibration.cutoff) continue;
    const pred = ensemble(bars.slice(Math.max(0, i-59), i+1), peers, reports, headlines);
    if (!pred) continue;
    const higher = bars[i+5][1] > bars[i][1];
    results.push({ date: pred.date, end: bars[i+5][0], active: pred.active,
      previousHigher: pred.previousScore >= .5, previousScore: pred.previousScore,
      score: pred.score, predictedHigher: pred.score >= .5, higher, correct: (pred.score >= .5) === higher });
  }
  function stats(rows: typeof results) {
    if (!rows.length) return null;
    const correct = rows.filter(r => r.correct).length;
    return { n: rows.length, correct, accuracy: correct / rows.length,
      previousCorrect: rows.filter(r => r.previousHigher === r.higher).length,
      previousHigher: rows.filter(r => r.previousHigher).length,
      trueHigher: rows.filter(r => r.higher && r.predictedHigher).length,
      previousTrueHigher: rows.filter(r => r.higher && r.previousHigher).length,
      alwaysHigher: rows.filter(r => r.higher).length / rows.length,
      calledHigher: rows.filter(r => r.predictedHigher).length };
  }
  const full = results.filter(r => r.active === 8);
  return { trainedThrough, calibratedThrough: calibration.cutoff, start: results[0]?.date, end: results.at(-1)?.end,
    all: stats(results), full: stats(full), nonOverlapping: stats(results.filter((_,i) => i % 5 === 0)),
    december: stats(full.filter(r => r.date >= "2026-12-01")), results };
}
