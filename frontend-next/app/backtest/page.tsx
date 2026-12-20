"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Activity } from "lucide-react";

type Stats = { previousCorrect: number; previousHigher: number; trueHigher: number; previousTrueHigher: number; n: number; correct: number; alwaysHigher: number; calledHigher: number };
const modes = { full: "All eight active", falling: "SPY fell over next five sessions", rising: "SPY flat or up over next five sessions", stressed: "SPY already down at least 5%", december: "December · all eight", all: "All forecasts", nonOverlapping: "Every fifth session" };
type Mode = keyof typeof modes;
type Archive = {
  runs: ({ ticker: string } & Record<Mode, Stats>)[];
  available: string[];
  trainedThrough: string;
  calibratedThrough: string;
  start: string;
  end: string;
  results: { marketDown: boolean | null; drawdown: number | null; date: string; end: string; score: number; active: number; previousHigher: boolean; predictedHigher: boolean; higher: boolean; correct: boolean }[];
};
const pct = (n: number) => (100*n).toFixed(2) + "%";

export default function BacktestPage() {
  const [symbol, select] = useState("ALL");
  const [mode, setMode] = useState<Mode>("full");
  const [data, setData] = useState<Archive | null>();
  useEffect(() => {
    const controller = new AbortController();
    setData(undefined);
    fetch("/api/v1/backtest/" + symbol, { signal: controller.signal })
      .then(r => r.ok ? r.json() : null)
      .then(result => { if (!controller.signal.aborted) setData(result); })
      .catch(() => { if (!controller.signal.aborted) setData(null); });
    return () => controller.abort();
  }, [symbol]);
  const rows = data?.runs.filter(r => r[mode]).map(r => ({ ticker: r.ticker, ...r[mode] })) ?? [];
  const n = rows.reduce((s,r) => s + r.n, 0);
  const correct = rows.reduce((s,r) => s + r.correct, 0);
  const baseline = rows.reduce((s,r) => s + Math.round(r.alwaysHigher*r.n), 0);
  const higher = rows.reduce((s,r) => s + r.calledHigher, 0);
  const old = rows.reduce((s,r) => s+r.previousCorrect,0);
  const oldHigher = rows.reduce((s,r) => s+r.previousHigher,0);
  function balanced(previous: boolean) {
    if (!baseline || baseline === n) return "—";
    const tp = rows.reduce((s,r) => s+(previous ? r.previousTrueHigher : r.trueHigher),0);
    return pct((tp/baseline + ((previous ? old : correct)-tp)/(n-baseline))/2);
  }
  const rate = (hits: number, count: number) => count ? pct(hits/count) : "—";
  const tp = rows.reduce((s,r) => s+r.trueHigher,0);
  const oldTp = rows.reduce((s,r) => s+r.previousTrueHigher,0);
  const recent = data?.results.filter((r,i) => {
    if (mode === "all") return true;
    if (mode === "nonOverlapping") return i%5 === 0;
    if (r.active !== 8) return false;
    if (mode === "falling") return r.marketDown === true;
    if (mode === "rising") return r.marketDown === false;
    if (mode === "stressed") return r.drawdown != null && r.drawdown >= .05;
    return mode === "full" || r.date >= "2026-12-01";
  }).slice(-12).reverse();
  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-8 py-10 space-y-7">
      <header className="space-y-2">
        <p className="flex items-center gap-2 text-xs font-mono text-accent"><Activity size={16} /> ENSEMBLE BACKTEST</p>
        <h1 className="text-3xl font-semibold tracking-tight">Five-session direction accuracy</h1>
        <p className="text-sm text-muted-foreground">Did the price close higher five trading sessions later? Compare the ensemble with predicting a rise every time.</p>
      </header>
      {!data ? <p role="status">{data === null ? "Backtest unavailable" : "Loading backtest…"}</p> : (
        <>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <select aria-label="Stock" className="bg-surface rounded-lg border border-border p-2" value={symbol} onChange={e => select(e.target.value)}>
              <option value="ALL">All stocks</option>
              {data.available.map(s => <option key={s}>{s}</option>)}
            </select>
            <select aria-label="Coverage" className="bg-surface rounded-lg border border-border p-2" value={mode} onChange={e => setMode(e.target.value as Mode)}>
              {Object.entries(modes).map(([k,v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <span className="text-muted-foreground font-mono text-xs">{mode === "december" ? "2026-12-01" : data.start} – {data.end}</span>
          </div>
          {!n ? <p>No eligible forecasts.</p> : <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[["Prior accuracy",pct(old/n)],["Revised accuracy",pct(correct/n)],["Always higher",pct(baseline/n)],["Correct calls",correct+" / "+n],["Prior balanced",balanced(true)],["Revised balanced",balanced(false)],["Prior higher calls",pct(oldHigher/n)],["Revised higher calls",pct(higher/n)],
              ["Prior flat or lower recall",rate(old-oldTp,n-baseline)],["Revised flat or lower recall",rate(correct-tp,n-baseline)],
              ["Prior rise recall",rate(oldTp,baseline)],["Revised rise recall",rate(tp,baseline)]].map(([label,value]) =>
              <div key={label} className="p-4 bg-surface border border-border rounded-xl">
                <p className="text-xs text-muted-foreground">{label}</p>
                <p className="mt-2 font-mono text-lg md:text-xl">{value}</p>
              </div>)}
          </div>
          <p className="text-sm border-l-2 border-accent pl-4">
            The revision made {Math.abs(correct-old)} {correct < old ? "fewer" : "more"} correct calls than the prior version.
            {" "}Always predicting flat or lower scored {pct(1-baseline/n)}.
            {" "}The share of higher calls was {(100*Math.abs(higher-baseline)/n).toFixed(2)} percentage points {higher >= baseline ? "above" : "below"} the actual share of rises. Accuracy does not measure trading returns.
          </p>
          <div className="rounded-xl border border-border overflow-x-auto bg-surface">
            <table className="w-full text-sm text-right whitespace-nowrap">
              <thead className="text-muted-foreground"><tr>{["Stock","Forecasts","Prior","Revised","Always higher","Prior ↑","Revised ↑"].map(label => <th key={label} className="p-4 first:text-left font-normal">{label}</th>)}</tr></thead>
              <tbody>{rows.map(r => <tr key={r.ticker} className="border-t border-border font-mono">
                <td className="p-4 text-left"><Link className="text-accent hover:underline" href={"/assets/"+r.ticker}>{r.ticker}</Link></td>
                <td className="p-4">{r.n}</td><td className="p-4">{pct(r.previousCorrect/r.n)}</td><td className="p-4">{pct(r.correct/r.n)}</td><td className="p-4">{pct(r.alwaysHigher)}</td><td className="p-4">{pct(r.previousHigher/r.n)}</td><td className="p-4">{pct(r.calledHigher/r.n)}</td>
              </tr>)}</tbody>
            </table>
          </div>
          {!!recent?.length && <details className="text-sm">
            <summary className="cursor-pointer">Latest scored forecasts for {symbol}</summary>
            {recent.map(row => <p key={row.date} className="mt-2 font-mono text-xs">{row.date} → {row.end} · Prior {row.previousHigher ? "higher" : "flat or lower"} · Revised {row.predictedHigher ? "higher" : "flat or lower"} · Actual {row.higher ? "higher" : "flat or lower"} · {row.active}/8 active</p>)}
            <a className="text-accent block mt-4" href={"/api/v1/backtest/"+symbol}>View all observations as JSON</a>
          </details>}
          </>}
          <section className="text-sm text-muted-foreground leading-relaxed space-y-2">
            <h2 className="font-medium text-foreground">How to read this test</h2>
            <p>Frozen daily models trained through {data.trainedThrough}. The revised blend was fitted through {data.calibratedThrough}. The comparison uses 16 new US stocks on dates already studied with other stocks. Both versions use the same eight inputs. The revision raises the bar for a higher call as SPY falls below its 40-session high.</p>
            <p>The SPY outcome filters group forecasts by what happened afterward. The 5% filter uses the drawdown already visible at the forecast close. All three require eight active inputs. Recall measures how often each actual outcome was correctly predicted.</p>
            <p>Balanced accuracy averages the hit rates for higher and flat or lower outcomes. The always-higher accuracy equals the actual share of rises. Each forecast uses the closing bar and earlier data. A score of 50 or more predicts a higher close. These results cover the five-session ensemble only.</p>
            <p>All eight active excludes missing inputs. All forecasts includes partial coverage. Every fifth session uses a non-overlapping subset of all forecasts. Daily windows otherwise overlap, and stocks can move together.</p>
            <p>This retrospective sample uses Yahoo Finance closing prices and annual figures plus dated Google News headlines. Statements enter after 120 days and headlines after their publication day. Restatements, incomplete archives and stock selection can affect the results.</p>
          </section>
        </>
      )}
    </main>
  );
}
