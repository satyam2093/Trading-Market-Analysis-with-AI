import { z } from "zod";

const fraction = z.number().min(0).max(1);
const response = z.object({
  asset_id: z.string(),
  trading_style: z.string(),
  timeframe: z.string(),
  data_status: z.enum(["LIVE", "DELAYED", "MARKET_CLOSED"]),
  analysis: z.object({
    signal: z.enum(["BUY", "SELL", "HOLD", "NO_TRADE"]),
    regime: z.enum(["BULLISH", "BEARISH", "SIDEWAYS"]),
    risk_level: z.enum(["LOW", "MEDIUM", "HIGH", "EXTREME"]),
    confidence: fraction,
    bullish_probability: fraction,
    bearish_probability: fraction,
    sideways_probability: fraction,
    explanation: z.array(z.string()).optional(),
  }),
});

export function readOutlook(payload: unknown, symbol: string, style: string, timeframe: string) {
  const result = response.safeParse(payload);
  if (!result.success) return null;
  const data = result.data;
  if (data.asset_id.toUpperCase() !== symbol || data.trading_style !== style || data.timeframe !== timeframe) return null;
  const a = data.analysis;
  const sum = a.bullish_probability + a.bearish_probability + a.sideways_probability;
  if (Math.abs(sum - 1) > 0.001) return null;
  return { ...a, confidence: Math.round(a.confidence * 100), status: data.data_status };
}
