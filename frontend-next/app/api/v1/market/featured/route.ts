import { NextResponse } from "next/server";
import { fetchLiveQuoteFromServer } from "@/lib/serverMarketService";

export const dynamic = "force-dynamic";

export async function GET() {
  const featuredSymbols = ["BTC", "NVDA", "RELIANCE", "ETH", "AAPL", "TCS"];

  const assets = await Promise.all(
    featuredSymbols.map((symbol) => fetchLiveQuoteFromServer(symbol))
  );

  return NextResponse.json({
    timestamp: new Date().toISOString(),
    assets,
  });
}
