export interface Quote {
  price?: number | null;
  previous_close?: number | null;
  provider_timestamp?: string | null;
  data_status?: string;
  market_status?: string;
}

export function validPrice(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

export function quoteStatus(quote?: Quote | null, now = Date.now()) {
  if (!validPrice(quote?.price) || quote?.data_status === "UNAVAILABLE") return "UNAVAILABLE";
  if (quote.data_status === "MARKET_CLOSED" || ["CLOSED", "MARKET_CLOSED"].includes(quote.market_status ?? "")) return "MARKET_CLOSED";
  const age = now - Date.parse(quote.provider_timestamp ?? "");
  return quote.data_status === "LIVE" && quote.market_status !== "DELAYED" && age >= 0 && age <= 60000
    ? "LIVE" : "DELAYED";
}

export function priceRule(quote: Quote, style: string) {
  if (!validPrice(quote.price) || !validPrice(quote.previous_close) || quoteStatus(quote) === "UNAVAILABLE") return null;
  const threshold = style === "SCALPER" ? 0.2 : style === "INTRADAY" ? 0.4 : style === "INVESTOR" ? 1 : 0.5;
  const change = (quote.price - quote.previous_close) / quote.previous_close * 100;
  if (!Number.isFinite(change)) return null;
  return { change, threshold, direction: change >= threshold ? "Up" : change <= -threshold ? "Down" : "Within threshold" };
}
