import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(
  _request: NextRequest,
  { params }: { params: { symbol: string } }
) {
  // The local quote provider has no inference or financial statement feed.
  return NextResponse.json({
    asset_id: params.symbol,
    data_status: "UNAVAILABLE",
    signal: "NO_TRADE", analysis: null,
  });
}
