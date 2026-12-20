// Compact CPU inference for scripts/train_production.py. No client-side model download.
import raw from "./ensembleWeights.json";
type Vector = number[];
type Matrix = Vector[];
type Tree = number | [number, number, Tree, Tree];
type Params = Record<string, Matrix | Vector>;
const weights = raw as unknown as {
  lstm: Params; transformer: Params; graph: Params;
  direction: Tree[]; regime: Tree[]; volatility: Tree[];
};
export const trainedThrough = raw.cutoff;
const sum = (x: Vector) => x.reduce((a, b) => a + b, 0);
const mean = (x: Vector) => sum(x) / x.length;
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));
const relu = (x: number) => Math.max(x, 0);
const add = (x: Vector, y: Vector) => x.map((v, i) => v + y[i]);
const dot = (x: Vector, y: Vector) => x.reduce((s, v, i) => s + v * y[i], 0);
const softmax = (x: Vector) => {
  const max = Math.max(...x), exps = x.map(v => Math.exp(v - max)), total = sum(exps);
  return exps.map(v => v / total);
};
const mix = (coeff: Vector, rows: Matrix) => rows[0].map((_, i) =>
  coeff.reduce((s, v, j) => s + v * rows[j][i], 0));

function linear(w: Params, name: string, x: Vector, suffix = "") {
  const matrix = w[name + ".weight" + suffix] as Matrix;
  const bias = w[name + ".bias" + suffix] as Vector;
  return matrix.map((row, i) => dot(row, x) + bias[i]);
}

function leaf(t: Tree, x: Vector): number {
  while (typeof t !== "number") {
    t = Math.fround(x[t[0]]) < Math.fround(t[1]) ? t[2] : t[3];
  }
  return t;
}

function recurrent(seq: Matrix) {
  const w = weights.lstm;
  let h: Vector = Array(12).fill(0), c = h.slice();
  for (const x of seq) {
    const gates = add(linear(w, "cell", x, "_ih_l0"), linear(w, "cell", h, "_hh_l0"));
    c = c.map((v, i) => sigmoid(gates[i+12]) * v + sigmoid(gates[i]) * Math.tanh(gates[i+24]));
    h = c.map((v, i) => sigmoid(gates[i+36]) * Math.tanh(v));
  }
  return softmax(linear(w, "head", h))[1];
}

function attention(seq: Matrix) {
  const w = weights.transformer;
  const norm = (x: Vector, name: string) => {
    const avg = mean(x), sd = Math.sqrt(mean(x.map(v => (v-avg)**2)) + 1e-5);
    const scale = w[name+".weight"] as Vector, bias = w[name+".bias"] as Vector;
    return x.map((v, i) => (v-avg)/sd * scale[i] + bias[i]);
  };
  const tokens = seq.map((x, i) => add(linear(w, "embed", x), (w.pos as Matrix)[i]));
  const matrix = w["block.self_attn.in_proj_weight"] as Matrix;
  const bias = w["block.self_attn.in_proj_bias"] as Vector;
  const qkv = tokens.map(x => matrix.map((row, i) => dot(row, x) + bias[i]));
  // Single encoder layer. Only the final token feeds the classifier.
  const heads = [0, 6].flatMap(offset => {
    const q = qkv.at(-1)!.slice(offset, offset+6);
    const scores = qkv.map(row => dot(q, row.slice(12+offset, 18+offset)) / Math.sqrt(6));
    return mix(softmax(scores), qkv.map(row => row.slice(24+offset, 30+offset)));
  });
  const x = norm(add(tokens.at(-1)!, linear(w, "block.self_attn.out_proj", heads)), "block.norm1");
  const ff = linear(w, "block.linear2", linear(w, "block.linear1", x).map(relu));
  return softmax(linear(w, "head", norm(add(x, ff), "block.norm2")))[1];
}

export function graphModel(nodes: Matrix, adjacency: Matrix) {
  for (const layer of ["layer1.linear", "layer2.linear"]) {
    const support = nodes.map(x => linear(weights.graph, layer, x));
    nodes = adjacency.map(row => mix(row, support).map(relu));
  }
  return softmax(linear(weights.graph, "classifier", nodes[0]));
}

export function infer(seq: Matrix) {
  const x = seq.at(-1)!;
  const logits = [0, 0, 0];
  weights.regime.forEach((tree, i) => { logits[i%3] += leaf(tree, x); });
  return {
    regime: softmax(logits),
    direction: sigmoid(sum(weights.direction.map(tree => leaf(tree, x)))),
    volatility: .5 + sum(weights.volatility.map(tree => leaf(tree, x))),
    lstm: recurrent(seq), transformer: attention(seq),
  };
}

export type Bar = [string, number];
const returns = (bars: Bar[]) => bars.slice(1).map((b, i) => Math.log(b[1] / bars[i][1]));
function features(bars: Bar[]) {
  const changes = returns(bars.slice(-21));
  const avg = mean(changes), last = bars.at(-1)![1];
  return [changes.at(-1)! * 50, sum(changes.slice(-5)) * 20, sum(changes) * 10,
    Math.sqrt(mean(changes.map(r => (r-avg)**2))) * 50,
    (last / mean(bars.slice(-20).map(b => b[1])) - 1) * 20].map(x => Math.min(5, Math.max(-5, x)));
}

export function numerical(bars: Bar[], peers: Bar[][]) {
  if (bars.length < 40 || bars.some(([d, c], i) => !Number.isFinite(c) || c <= 0 || (i && d <= bars[i-1][0]))) return null;
  const seq = Array.from({ length: 12 }, (_, i) => features(bars.slice(i-32, bars.length-11+i)));
  const local = infer(seq);
  if (peers.length !== 2) return { ...local, graph: null };
  const maps = peers.map(peer => new Map(peer));
  const aligned = bars.filter(([date]) => maps.every(m => (m.get(date) ?? 0) > 0)).slice(-21);
  if (aligned.length < 21 || Date.parse(bars.at(-1)![0]) - Date.parse(aligned.at(-1)![0]) > 5*86400000)
    return { ...local, graph: null };
  const panel = [aligned, ...maps.map(m => aligned.map(([d]): Bar => [d, m.get(d)!]))];
  const centered = panel.map(series => {
    const r = returns(series), avg = mean(r);
    return r.map(v => v - avg);
  });
  const adj = centered.map((a, i) => {
    const row = centered.map((b, j) => {
      const corr = Math.abs(dot(a,b)) / Math.sqrt(dot(a,a) * dot(b,b));
      return i === j ? 1 : corr >= .3 ? corr : 0;
    });
    const total = sum(row);
    return row.map(v => v / total);
  });
  return { ...local, graph: graphModel(panel.map(features), adj) };
}
