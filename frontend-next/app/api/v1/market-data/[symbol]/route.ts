import { NextRequest, NextResponse } from "next/server";
import { fetchOHLCVFromServer, fetchLiveQuoteFromServer } from "@/lib/serverMarketService";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  { params }: { params: { symbol: string } }
) {
  const symbol = params.symbol || "BTC";
  const { searchParams } = new URL(request.url);
  const limit = parseInt(searchParams.get("limit") || "100", 10);

  const [ohlcv, live] = await Promise.all([
    fetchOHLCVFromServer(symbol, limit),
    fetchLiveQuoteFromServer(symbol),
  ]);

  return NextResponse.json({
    asset_info: ohlcv.meta,
    timeframe: "1d",
    quote: live,
    data_status: ohlcv.data_status,
    market_status: live.data_status,
    last_updated: live.provider_timestamp ?? ohlcv.data.at(-1)?.timestamp ?? null,
    data: ohlcv.data,
  });
}
