import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    status: "UNKNOWN",
    models: [],
    database: "UNKNOWN",
    data_freshness: "UNKNOWN",
  });
}
