"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Sparkles, Activity, ShieldAlert, TrendingUp, TrendingDown } from "lucide-react";

import { fetchMarketData, fetchFundamentals } from "@/lib/api";
import { useMarketWebSocket } from "@/lib/useWebSocket";
import { useTradingStyle } from "@/context/TradingStyleContext";
import TradingStyleSelector from "@/components/trading/TradingStyleSelector";
import TradingViewChart from "@/components/charts/TradingViewChart";
import EnsemblePanel from "@/components/ai/EnsemblePanel";
import TechnicalSummary from "@/components/technical/TechnicalSummary";
import FundamentalsIntelligence from "@/components/fundamentals/FundamentalsIntelligence";
import { quoteStatus, priceRule, validPrice } from "@/lib/quote";
import type { MarketDataResponse, FundamentalsResponse } from "@/types/market";

export default function AssetTerminalPage() {
  const params = useParams();
  const rawSymbol = (params?.symbol as string) || "BTC";
  const symbol = decodeURIComponent(rawSymbol).toUpperCase();

  const [marketData, setMarketData] = useState<MarketDataResponse | null>(null);
  const [fundData, setFundData] = useState<FundamentalsResponse | null>(null);
  const [timeframe, setTimeframe] = useState("1d");
  const [loading, setLoading] = useState(true);

  // Real-time WebSocket streams for this exact symbol
  const { marketData: wsMarket, connectionState } = useMarketWebSocket(symbol, timeframe);

  const { style, styleInfo } = useTradingStyle();

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    setLoading(true);
    setMarketData(null);
    setFundData(null);
    fetchFundamentals(symbol).then(result => {
      if (active) setFundData(result);
    });
    async function refresh() {
      const result = await fetchMarketData(symbol, timeframe);
      if (!active) return;
      if (result) setMarketData(result);
      else setMarketData(previous => previous ? { ...previous, quote: undefined, forecast: null } : null);
      setLoading(false);
      timer = setTimeout(refresh, result ? 15000 : 2000);
    }
    refresh();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [symbol, timeframe]);

  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Determine market currency: Indian market assets should display INR as Rs, international assets stay in USD.
  const isIndian =
    symbol.includes(".NS") ||
    symbol.includes(".BO") ||
    symbol.includes("TATA") ||
    symbol.includes("RELIANCE") ||
    symbol.includes("INFY") ||
    symbol.includes("TCS") ||
    symbol.includes("NIFTY") ||
    symbol.includes("SENSEX") ||
    symbol.includes("BANKNIFTY") ||
    marketData?.asset_info?.currency === "INR" ||
    marketData?.asset_info?.exchange === "NSE" ||
    marketData?.asset_info?.exchange === "BSE";

  const marketCurrency = marketData?.asset_info?.currency ?? (isIndian ? "INR" : "USD");
  const currencySymbol = marketData?.asset_info?.currency_symbol ?? (isIndian ? "₹" : "$");

  const candleList = marketData?.data || [];
  const latestCandle = candleList.length > 0 ? candleList[candleList.length - 1] : null;

  const tick = connectionState === "CONNECTED" && wsMarket?.symbol?.toUpperCase() === symbol
    && quoteStatus(wsMarket, now) !== "UNAVAILABLE" ? wsMarket : null;
  const quote = quoteStatus(marketData?.quote, now) === "LIVE" ? marketData?.quote : (tick ?? marketData?.quote);
  const status = quoteStatus(quote, now);
  const price = status !== "UNAVAILABLE" && validPrice(quote?.price) ? quote.price
    : validPrice(latestCandle?.close) ? latestCandle.close : null;
  const dataStatus = status === "LIVE" ? "Live" : status === "MARKET_CLOSED" ? "Market Closed"
    : price ? "Delayed" : "Unavailable";
  const rule = quote ? priceRule(quote, style) : null;
  const forecast = price && !loading ? marketData?.forecast : null;
  const hasStatements = fundData?.asset_id === symbol && fundData.data_status !== "UNAVAILABLE"
    && marketData?.asset_info?.asset_type !== "CRYPTO";
  const metrics = hasStatements ? fundData?.metrics : null;

  let computedTrend, computedMomentum, computedVolatility, computedVolume;
  let supportPrice = 0;
  let resistancePrice = 0;
  let rsiValue;

  if (latestCandle) {
    if (latestCandle.rsi_14 != null && Number.isFinite(latestCandle.rsi_14)) {
      rsiValue = Math.round(latestCandle.rsi_14 * 10) / 10;
      computedMomentum = rsiValue > 50 ? "RSI above 50" : rsiValue < 50 ? "RSI below 50" : "Neutral";
    }
    if (candleList.length >= 21 && Number.isFinite(latestCandle.volume)) {
      const avg = candleList.slice(-21, -1).reduce((sum, bar) => sum + bar.volume, 0) / 20;
      if (avg > 0) computedVolume = (latestCandle.volume / avg).toFixed(2) + "× prior 20-bar average";
    }
    if (latestCandle.ema_20 && latestCandle.ema_50) {
      computedTrend = latestCandle.close >= latestCandle.ema_20 && latestCandle.ema_20 >= latestCandle.ema_50
        ? "Strong Bullish Uptrend"
        : latestCandle.close < latestCandle.ema_20 && latestCandle.ema_20 < latestCandle.ema_50
        ? "Bearish Downtrend"
        : "Consolidation / Sideways";
    }
    if (latestCandle.volatility_20 != null) {
      computedVolatility = `${latestCandle.volatility_20 > 0.3 ? "Elevated" : "Moderate"} (${(latestCandle.volatility_20 * 100).toFixed(1)}%)`;
    }
    if (candleList.length >= 5) {
      const lows = candleList.slice(-30).map((c) => c.low).filter((l) => l > 0);
      const highs = candleList.slice(-30).map((c) => c.high).filter((h) => h > 0);
      if (lows.length > 0) supportPrice = Math.round(Math.min(...lows) * 100) / 100;
      if (highs.length > 0) resistancePrice = Math.round(Math.max(...highs) * 100) / 100;
    }
  }

  const bullishTrigger = resistancePrice > 0 ? Math.round(resistancePrice * 1.012 * 100) / 100 : 0;
  const bearishTrigger = supportPrice > 0 ? Math.round(supportPrice * 0.988 * 100) / 100 : 0;

  return (
    <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      {/* Navigation Breadcrumb */}
      <div>
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-mono text-muted-foreground hover:text-foreground hover:text-accent transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Markets Overview
        </Link>
      </div>

      {/* Asset Header Banner */}
      <div className="p-6 sm:p-8 rounded-2xl bg-surface/90 glass-card border border-border/80 flex flex-col md:flex-row md:items-center justify-between gap-6 shadow-xl">
        <div className="space-y-1.5">
          <div className="flex items-center gap-3">
            <h1 className="text-3xl sm:text-4xl font-mono font-bold text-foreground tracking-tight text-gradient-hero">
              {symbol}
            </h1>
            <span className="px-3 py-1 rounded-full text-xs font-mono bg-background/90 border border-border/80 text-foreground font-semibold shadow-sm">
              {marketData?.asset_info?.asset_type || "ASSET"}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-muted-foreground font-normal">
            {marketData?.asset_info?.name || `${symbol} Quantitative Terminal`} • {marketData?.asset_info?.exchange || (isIndian ? "NSE" : "GLOBAL")}
          </p>
        </div>

        {/* Live Price & Real-Time Status */}
        <div className="flex items-center gap-6">
          <div className="text-left md:text-right">
            <span className="text-[10px] font-mono text-muted-foreground uppercase tracking-wider block">
              Latest available price
            </span>
            <span className="text-3xl sm:text-4xl font-mono font-bold text-foreground tabular-nums tracking-tight">
              {loading ? (
                <span className="text-sm font-normal text-muted-foreground animate-pulse">Loading price…</span>
              ) : price !== null && price > 0 ? (
                marketCurrency === "INR"
                  ? `₹${price.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                  : `${currencySymbol}${price.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
              ) : (
                <span className="text-sm font-normal text-muted-foreground">Price unavailable</span>
              )}
            </span>
          </div>

          <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-background border border-border text-xs font-mono shadow-sm">
            <span
              className={`w-2.5 h-2.5 rounded-full ${
                dataStatus === "Live"
                  ? "bg-bullish animate-pulse pulse-indicator-live"
                  : dataStatus === "Market Closed"
                  ? "bg-muted-foreground"
                  : dataStatus === "Delayed"
                  ? "bg-warning"
                  : "bg-bearish"
              }`}
            />
            <span className="text-foreground font-semibold">{dataStatus}</span>
          </div>
        </div>
      </div>

      {/* Active Trading Style Horizon Selector Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 rounded-2xl bg-surface/80 glass-card border border-border/80 shadow-md">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-accent" />
            <span className="text-xs font-mono font-bold text-foreground">ACTIVE TRADING HORIZON:</span>
            <span className="text-xs font-mono text-accent font-bold px-2 py-0.5 rounded-full bg-accent/15 border border-accent/30">
              {styleInfo.name} ({styleInfo.predictionHorizon})
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Style changes the price-change threshold. The trained models use daily bars.
          </p>
        </div>
        <TradingStyleSelector compact={true} />
      </div>

      <EnsemblePanel key={symbol} symbol={symbol} priceAvailable={!!price && !loading} />

      {forecast ? (
        <section className="p-6 rounded-xl bg-surface border border-border space-y-4">
          <h2 className="text-lg font-semibold">{forecast.model} direction forecast</h2>
          <p className="text-xs text-muted-foreground">Daily data through {forecast.as_of.slice(0, 10)} · Model estimates for the close relative to the latest daily bar. The current bar may still change.</p>
          <div className="grid gap-3 sm:grid-cols-3">
            {forecast.horizons.map(({ days, up }) => (
              <div key={days} className="p-4 rounded-lg bg-background border border-border space-y-2">
                <div className="text-xs text-muted-foreground">{days} trading {days === 1 ? "day" : "days"} ahead</div>
                <div className="font-mono text-sm">Higher {(100 * up).toFixed(1)}% · Flat or lower {(100 * (1 - up)).toFixed(1)}%</div>
                <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                  <div className="h-full bg-accent" style={{ width: (up * 100) + "%" }} />
                </div>
              </div>
            ))}
          </div>
          {rule && <p className="text-xs text-muted-foreground">Price-change rule · {rule.direction} ({rule.change.toFixed(2)}% vs. reference, ±{rule.threshold}% threshold)</p>}
          <p className="text-xs text-muted-foreground">These estimates are experimental. Their accuracy on future prices is unverified.</p>
        </section>
      ) : (
        <div role="status" className="p-6 rounded-xl bg-surface border border-border text-muted-foreground">
          <p>Signal unavailable</p>
          {rule && <p className="mt-2 text-sm">
            Price-change rule · {rule.direction} ({rule.change.toFixed(2)}% vs. reference, ±{rule.threshold}% threshold).
            This describes past price movement.
          </p>}
        </div>
      )}

      {/* Real-Time TradingView Candlestick Chart */}
      <TradingViewChart
        symbol={symbol}
        data={marketData?.data}
        liveTick={quote === tick ? tick : null}
        streamState={connectionState}
        currencySymbol={currencySymbol}
        timeframe={timeframe}
        onTimeframeChange={setTimeframe}
      />

      {/* Real-Time Technicals & Fundamentals Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <TechnicalSummary
          trend={computedTrend}
          momentum={computedMomentum}
          volatility={computedVolatility}
          volume={computedVolume}
          support={supportPrice}
          resistance={resistancePrice}
          bullishTrigger={bullishTrigger}
          bearishTrigger={bearishTrigger}
          rsi={rsiValue}
          currentPrice={price}
          currencySymbol={currencySymbol}
        />
        <FundamentalsIntelligence
          score={metrics?.fundamental_score ?? metrics?.score}
          peRatio={metrics?.pe_ratio}
          pbRatio={metrics?.pb_ratio}
          roe={metrics?.roe}
          debtToEquity={metrics?.debt_to_equity}
          netMargin={metrics?.net_margin}
          summary={fundData?.data_status === "NOT_APPLICABLE" ? "Company financial statements do not apply to this asset." : metrics ? fundData?.nlp_summary?.financial_summary : undefined}
        />
      </div>

    </div>
  );
}
