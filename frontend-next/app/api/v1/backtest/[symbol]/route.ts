import { NextRequest, NextResponse } from "next/server";
import archive from "@/lib/ensembleResults.json";

export function GET(_request: NextRequest, { params }: { params: { symbol: string } }) {
  const symbol = params.symbol.toUpperCase();
  const available = Object.keys(archive);
  if (symbol !== "ALL" && !Object.prototype.hasOwnProperty.call(archive, symbol)) {
    return NextResponse.json({ error: "No historical run for this asset", available }, { status: 404 });
  }
  const entries = Object.entries(archive).filter(([s]) => symbol === "ALL" || s === symbol);
  const runs = entries.map(([ticker, run]) => ({
    ticker, falling: run.falling, rising: run.rising, stressed: run.stressed, december: run.december, full: run.full, all: run.all, nonOverlapping: run.nonOverlapping,
  }));
  return NextResponse.json({
    runs, available, start: entries[0][1].start, end: entries[0][1].end,
    calibratedThrough: entries[0][1].calibratedThrough, trainedThrough: entries[0][1].trainedThrough, horizon: 5,
    results: symbol === "ALL" ? [] : entries[0][1].results,
  });
}
