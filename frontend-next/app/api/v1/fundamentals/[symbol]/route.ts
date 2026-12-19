import { NextRequest, NextResponse } from "next/server";
import { statements } from "@/lib/statements";
import { resolveAssetMetadata } from "@/lib/serverMarketService";

export const dynamic = "force-dynamic";

export async function GET(_request: NextRequest, { params }: { params: { symbol: string } }) {
  const symbol = params.symbol.toUpperCase();
  const report = await statements(symbol);
  const applicable = resolveAssetMetadata(symbol).asset_type === "STOCK";
  return NextResponse.json({
    asset_id: symbol,
    data_status: report ? "AVAILABLE" : applicable ? "UNAVAILABLE" : "NOT_APPLICABLE",
    ...(report ?? { metrics: null, nlp_summary: null }),
  }, { headers: { "Cache-Control": "public, s-maxage=" + (report ? 300 : 30) } });
}
