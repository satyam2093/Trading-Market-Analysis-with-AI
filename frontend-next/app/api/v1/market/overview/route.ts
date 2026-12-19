import { NextResponse } from "next/server";
import { fetchGlobalMarketCenters, fetchLiveQuoteFromServer } from "@/lib/serverMarketService";

export const dynamic = "force-dynamic";

export async function GET() {

  // Unified ticker stream for the live bar
  const tickerSymbols = [
    "NIFTY50",
    "SENSEX",
    "BANKNIFTY",
    "SP500",
    "NASDAQ",
    "DOW",
    "SHANGHAI",
    "HANGSENG",
    "MOEX",
    "BTC",
    "ETH",
    "RELIANCE",
    "TCS",
    "NVDA",
  ];

  const [centers, extras] = await Promise.all([
    fetchGlobalMarketCenters(),
    Promise.all(["RELIANCE", "TCS", "NVDA"].map(sym => fetchLiveQuoteFromServer(sym))),
  ]);
  const bySymbol = new Map([...Object.values(centers).flat(), ...extras].map(q => [q.symbol, q]));
  const quotes = tickerSymbols.map(sym => bySymbol.get(sym)).filter(Boolean);

  return NextResponse.json({
    timestamp: new Date().toISOString(),
    indices: quotes,
    centers,
  }, { headers: { "Cache-Control": "public, s-maxage=10, stale-while-revalidate=15" } });
}
