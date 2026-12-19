import { directionForecast } from "@/lib/directionModel";
import { fetchOHLCVFromServer } from "@/lib/serverMarketService";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(
  _request: NextRequest,
  { params }: { params: { symbol: string } }
) {
  const { data } = await fetchOHLCVFromServer(params.symbol, 120);
  const forecast = directionForecast(data);
  return NextResponse.json({
    asset_id: params.symbol,
    timeframe: "1d",
    data_status: forecast ? "DELAYED" : "UNAVAILABLE",
    analysis: forecast,
  }, { headers: { "Cache-Control": "public, s-maxage=60" } });
}
