import { NextResponse } from "next/server";

export async function GET() {
  return NextResponse.json({
    status: "HEALTHY",
    timestamp: new Date().toISOString(),
    database: "UNKNOWN",
    market_data_service: "UNKNOWN",
    websocket_gateway: "UNKNOWN",
    runtime: "vercel-serverless",
  });
}
