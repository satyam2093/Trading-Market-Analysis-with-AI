import { fetchLiveQuoteFromServer, resolveAssetMetadata } from "./serverMarketService";
import { validPrice } from "./quote";

const fields = ["annualNetIncome", "annualTotalRevenue", "annualOperatingRevenue",
  "annualStockholdersEquity", "annualTotalDebt", "annualOrdinarySharesNumber",
  "annualDilutedEPS", "annualNetIncomeCommonStockholders", "annualFreeCashFlow"];

export function annualHistory(series: any[], symbol: string, currency: string) {
  const years = new Map<string, Record<string, number>>();
  for (const entry of series) {
    const name = entry?.meta?.type?.[0];
    if (!fields.includes(name) || entry.meta.symbol?.[0] !== symbol) continue;
    for (const item of entry[name] ?? []) {
      const day = item?.asOfDate, value = item?.reportedValue?.raw;
      if (!Number.isFinite(value) || !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
          item.periodType !== "12M" || item.currencyCode !== currency || Date.parse(day) > Date.now()) continue;
      const year = years.get(day) ?? {};
      year[name] = value;
      years.set(day, year);
    }
  }
  return Array.from(years.keys()).sort().reverse().map(date => ({ date, year: years.get(date)! }))
    .filter(({ year }) => year.annualNetIncome != null && (year.annualStockholdersEquity != null ||
        year.annualTotalRevenue != null || year.annualOperatingRevenue != null));
}

export function extractAnnual(series: any[], symbol: string, currency: string) {
  return annualHistory(series, symbol, currency)[0] ?? null;
}

export async function annual(symbol: string, currency: string) {
  const end = Math.ceil(Date.now() / 86400000) * 86400;
  const params = new URLSearchParams({ symbol, type: fields.join(","),
    period1: String(end - 4 * 366 * 86400), period2: String(end) });
  for (const domain of ["query1", "query2"]) {
    try {
      const url = "https://" + domain + ".finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/" + encodeURIComponent(symbol) + "?" + params;
      const response = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" },
        signal: AbortSignal.timeout(3200), next: { revalidate: 21600 } });
      if (!response.ok) continue;
      const result = annualHistory((await response.json()).timeseries?.result ?? [], symbol, currency);
      if (result.length) return result;
    } catch { /* retry the other Yahoo host */ }
  }
  return [];
}

export async function statements(symbol: string) {
  const meta = resolveAssetMetadata(symbol);
  if (meta.asset_type !== "STOCK") return null;
  const [reports, quote] = await Promise.all([annual(meta.provider_symbol, meta.currency), fetchLiveQuoteFromServer(symbol)]);
  const report = reports[0];
  if (!report) return null;
  const { date, year: y } = report;
  const revenue = y.annualTotalRevenue ?? y.annualOperatingRevenue;
  const equity = y.annualStockholdersEquity;
  const earnings = y.annualNetIncome;
  const shares = y.annualOrdinarySharesNumber;
  const price = quote.currency === meta.currency && validPrice(quote.price) ? quote.price : undefined;
  const cap = price && validPrice(shares) ? price * shares : undefined;
  const common = y.annualNetIncomeCommonStockholders ?? earnings;
  const ratio = (numerator?: number, denominator?: number) =>
    numerator != null && validPrice(denominator) ? Number((numerator / denominator).toFixed(4)) : undefined;
  const money = new Intl.NumberFormat("en", { style: "currency", currency: meta.currency, notation: "compact", maximumFractionDigits: 2 });
  const summary = ["Yahoo Finance · Fiscal year ended " + date,
    revenue != null ? (y.annualTotalRevenue != null ? "Revenue " : "Operating revenue ") + money.format(revenue) : null,
    "Net income " + money.format(earnings), equity != null ? "Equity " + money.format(equity) : null].filter(Boolean).join(" · ");
  return {
    source: "Yahoo Finance", reporting_period: date, currency: meta.currency,
    metrics: { revenue, net_income: earnings, equity, total_debt: y.annualTotalDebt,
      pe_ratio: ratio(price, y.annualDilutedEPS) ?? ratio(cap, common),
      pb_ratio: ratio(cap, equity), roe: ratio(earnings, equity),
      debt_to_equity: ratio(y.annualTotalDebt, equity), net_margin: ratio(earnings, revenue) },
    nlp_summary: { financial_summary: summary },
  };
}
