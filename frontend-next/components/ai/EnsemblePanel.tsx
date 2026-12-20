"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { fetchEnsembleSignal } from "@/lib/api";
import type { EnsembleResponse } from "@/types/market";

export default function EnsemblePanel({ symbol, priceAvailable }: { symbol: string; priceAvailable: boolean }) {
  const [result, setResult] = useState<EnsembleResponse["analysis"]>();
  useEffect(() => {
    let active = true;
    async function update() {
      const response = await fetchEnsembleSignal(symbol);
      if (active) setResult(response?.asset_id === symbol ? response.analysis : null);
    }
    update();
    const timer = setInterval(update, 120000);
    return () => { active = false; clearInterval(timer); };
  }, [symbol]);
  return (
    <section className="p-6 rounded-xl bg-surface border border-border space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Five-session ensemble</h2>
        <Link className="text-sm text-accent hover:underline" href="/backtest">Check historical accuracy →</Link>
      </div>
      {!result || !priceAvailable ? (
        <p className="text-muted-foreground text-sm" role="status">
          {result === undefined ? "Checking model inputs…" : "Ensemble unavailable"}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <strong className="text-xl">{result.direction}</strong>
            <span className="font-mono text-sm">Score {(100 * result.score).toFixed(1)} / 100</span>
            <span className="rounded-lg bg-background border border-border p-2 text-xs">{result.active} of 8 active · {result.date}</span>
          </div>
          <p className="text-xs text-muted-foreground">
            A score of 50 or more points to a higher close. The score is not a probability.
            The revised score requires more evidence for a rise.
            {" "}{result.drawdown == null ? "SPY history unavailable. Only the base adjustment applies." :
              "SPY is " + (result.drawdown*100).toFixed(2) + "% below its 40-session high. The adjustment caps at an 8% drawdown."}
          </p>
          <p className="text-xs text-muted-foreground">
            Prior blend for comparison · {result.previousScore >= .5 ? "Higher" : "Flat or lower"} · {(100 * result.previousScore).toFixed(1)} / 100
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {result.inputs.map((input, i) => (
              <div key={input.name} className="bg-background border border-border rounded-lg p-3 space-y-1">
                <p className="text-xs text-muted-foreground">{input.name}</p>
                <p className="font-mono text-sm">{input.value == null ? "Unavailable" :
                  (100 * input.value).toFixed(1) + (i === 2 ? "% annualized" : " / 100")}</p>
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Six trained price models plus two rules for financial trends and headline sentiment. The revised blend gives higher and flat-or-lower outcomes equal weight during fitting.
            Missing inputs use their training averages. {result.statementPeriod && "Fiscal year ended " + result.statementPeriod + ". "}
            {result.headlines} dated headlines. Daily bars may still change.
          </p>
        </>
      )}
    </section>
  );
}
