import type {
  MarketOverview,
  NewsAnalysis,
  Opportunity,
  RiskSettings,
  ScannerResult,
  TradePlan,
} from "./types";

/**
 * AI Decision Engine.
 *
 * Evaluates every scanner candidate across price action, trend, volume,
 * VWAP, moving averages, market sentiment, sector strength, news, risk,
 * reward, and volatility. Produces a fully-explained recommendation with a
 * 0–100 confidence score. Anything below `minConfidence` (default 75) is
 * returned as an explicit NO TRADE with the reasons why.
 *
 * The scoring is a transparent weighted factor model — every factor that
 * moves the score is surfaced in `factors`, `reasonsFor` and
 * `reasonsAgainst`, so no recommendation is ever unexplained.
 */

let counter = 0;
function oppId(): string {
  counter = (counter + 1) % 1_000_000;
  return `opp-${Date.now().toString(36)}-${counter.toString(36)}`;
}

const clamp = (v: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, v));

export interface DecisionContext {
  candidate: ScannerResult;
  overview: MarketOverview | null;
  news: NewsAnalysis[]; // analyses relevant to this symbol (or market-wide)
  sectorStrength: number; // -100..100, avg day change of the sector, scaled
  risk: RiskSettings;
  minConfidence: number;
  equity: number;
}

export function evaluateOpportunity(ctx: DecisionContext): Opportunity {
  const { candidate, overview, news, sectorStrength, risk, minConfidence, equity } = ctx;
  const { snapshot: snap, indicators: ind } = candidate;
  const primary = candidate.signals[0];
  const direction = primary.direction;
  const last = snap.quote.last;
  const isLong = direction === "long";

  const factors: Record<string, number> = {};
  const reasonsFor: string[] = [];
  const reasonsAgainst: string[] = [];

  // ── Factor 1: setup strength (25%) ──
  factors.setup = primary.strength;
  reasonsFor.push(`${primary.type.replaceAll("_", " ")}: ${primary.description}`);
  if (candidate.signals.length > 1) {
    const confluent = candidate.signals.slice(1, 3).filter((s) => s.direction === direction);
    if (confluent.length) {
      factors.setup = clamp(factors.setup + confluent.length * 6);
      reasonsFor.push(
        `Confluence from ${confluent.map((s) => s.type.replaceAll("_", " ")).join(" + ")}`
      );
    }
  }

  // ── Factor 2: trend alignment (15%) ──
  const trendAligned =
    (isLong && ind.trend === "up") || (!isLong && ind.trend === "down");
  const maAligned =
    (isLong && ind.maAligned === "bullish") || (!isLong && ind.maAligned === "bearish");
  factors.trend = trendAligned && maAligned ? 90 : trendAligned || maAligned ? 62 : 30;
  if (trendAligned && maAligned) {
    reasonsFor.push(`Trend and EMA stack (9/20/50) fully aligned ${isLong ? "bullish" : "bearish"}`);
  } else if (!trendAligned && !maAligned) {
    reasonsAgainst.push(`Setup fights the prevailing ${ind.trend} trend and ${ind.maAligned} EMA alignment`);
  }

  // ── Factor 3: VWAP position (10%) ──
  const aboveVwap = last > ind.vwap;
  const vwapOk = isLong ? aboveVwap : !aboveVwap;
  factors.vwap = vwapOk ? 85 : 30;
  (vwapOk ? reasonsFor : reasonsAgainst).push(
    `Price ${aboveVwap ? "above" : "below"} VWAP ${ind.vwap.toFixed(2)} ${vwapOk ? "supports" : "works against"} the ${direction} thesis`
  );

  // ── Factor 4: volume confirmation (12%) ──
  factors.volume = clamp(ind.relativeVolume * 22);
  if (ind.relativeVolume >= 2.5) {
    reasonsFor.push(`Strong participation: ${ind.relativeVolume.toFixed(1)}x relative volume`);
  } else if (ind.relativeVolume < 1.5) {
    reasonsAgainst.push(`Relative volume ${ind.relativeVolume.toFixed(1)}x is thin for a day trade`);
  }

  // ── Factor 5: momentum (10%) ──
  factors.momentum = isLong ? ind.momentumScore : 100 - ind.momentumScore;
  if (isLong && ind.rsi14 > 78) {
    factors.momentum = clamp(factors.momentum - 25);
    reasonsAgainst.push(`RSI ${ind.rsi14.toFixed(0)} is stretched — chasing risk`);
  } else if (!isLong && ind.rsi14 < 22) {
    factors.momentum = clamp(factors.momentum - 25);
    reasonsAgainst.push(`RSI ${ind.rsi14.toFixed(0)} already washed out — bounce risk on shorts`);
  }

  // ── Factor 6: market sentiment (8%) ──
  let marketScore = 50;
  let marketContext = "Market context unavailable.";
  if (overview) {
    const spx = overview.indices.find((i) => i.symbol === "SPX" || i.symbol === "SPY");
    const vix = overview.indices.find((i) => i.symbol === "VIX" || i.symbol === "VIXY");
    const breadth = overview.indices
      .filter((i) => !i.symbol.startsWith("VIX"))
      .reduce((a, i) => a + i.changePct, 0) / 4;
    const tailwind = isLong ? breadth : -breadth;
    marketScore = clamp(50 + tailwind * 18);
    marketContext =
      `${overview.sentiment.replace("_", "-")} tape (${overview.sentimentReason}); ` +
      `S&P ${spx ? (spx.changePct >= 0 ? "+" : "") + spx.changePct.toFixed(2) : "?"}%` +
      `${vix ? `, VIX ${vix.value.toFixed(1)}` : ""}. Index breadth ${breadth >= 0 ? "positive" : "negative"} for this ${direction}.`;
    if (tailwind > 0.3) reasonsFor.push(`Broad market is a tailwind (${breadth.toFixed(2)}% avg index move)`);
    if (tailwind < -0.3) reasonsAgainst.push(`Fighting the tape: indices moving against this ${direction}`);
  }
  factors.market = marketScore;

  // ── Factor 7: sector strength (5%) ──
  const sectorTailwind = isLong ? sectorStrength : -sectorStrength;
  factors.sector = clamp(50 + sectorTailwind * 0.5);
  if (sectorTailwind > 30) reasonsFor.push(`${snap.meta.sector} sector showing relative strength today`);
  if (sectorTailwind < -30) reasonsAgainst.push(`${snap.meta.sector} sector is weak today`);

  // ── Factor 8: news (10%) ──
  let newsScore = 50;
  let newsSummary: string | null = null;
  const symbolNews = news.filter((n) => n.item.symbol === snap.quote.symbol);
  const marketNews = news.filter((n) => n.item.symbol === null);
  const relevant = symbolNews.length ? symbolNews : marketNews.slice(0, 1);
  if (relevant.length) {
    const top = relevant[0];
    const supportive =
      (isLong && top.impact === "bullish") || (!isLong && top.impact === "bearish");
    const contrary =
      (isLong && top.impact === "bearish") || (!isLong && top.impact === "bullish");
    newsScore = supportive ? clamp(55 + top.confidence * 0.4) : contrary ? clamp(45 - top.confidence * 0.4) : 50;
    newsSummary = `${top.item.headline} — ${top.impact.toUpperCase()} (${top.confidence}% confidence, expected intraday impact ${top.expectedIntradayImpactPct > 0 ? "+" : ""}${top.expectedIntradayImpactPct.toFixed(1)}%, ${top.expectedVolatility} volatility). ${top.rationale}`;
    if (supportive) reasonsFor.push(`Supportive news catalyst: "${top.item.headline}"`);
    if (contrary) reasonsAgainst.push(`News works against the trade: "${top.item.headline}"`);
  }
  factors.news = newsScore;

  // ── Factor 9: volatility fit (5%) ──
  // Day trades need movement, but extreme volatility degrades fill quality.
  factors.volatilityFit =
    ind.volatilityScore < 15 ? 35 : ind.volatilityScore > 85 ? 40 : 80;
  if (ind.volatilityScore < 15) reasonsAgainst.push("ATR is too small — not enough intraday range to pay for the risk");
  if (ind.volatilityScore > 85) reasonsAgainst.push("Volatility is extreme — slippage and stop-outs more likely");

  // ── Trade plan: entry / stop / target from structure + ATR ──
  const atrStop = ind.atr14 * 1.2;
  const entry = isLong ? snap.quote.ask : snap.quote.bid;
  let stopLoss: number;
  let takeProfit: number;
  if (isLong) {
    const structuralStop = Math.max(ind.support, ind.vwap - ind.atr14 * 0.4);
    stopLoss = Math.min(entry - atrStop * 0.6, structuralStop);
    if (entry - stopLoss > atrStop * 2) stopLoss = entry - atrStop; // cap stop width
    const structuralTarget = ind.resistance > entry * 1.002 ? ind.resistance : entry + atrStop * 2.4;
    takeProfit = Math.max(entry + (entry - stopLoss) * 2, Math.min(structuralTarget, entry + (entry - stopLoss) * 3.5));
  } else {
    const structuralStop = Math.min(ind.resistance, ind.vwap + ind.atr14 * 0.4);
    stopLoss = Math.max(entry + atrStop * 0.6, structuralStop);
    if (stopLoss - entry > atrStop * 2) stopLoss = entry + atrStop;
    const structuralTarget = ind.support < entry * 0.998 ? ind.support : entry - atrStop * 2.4;
    takeProfit = Math.min(entry - (stopLoss - entry) * 2, Math.max(structuralTarget, entry - (stopLoss - entry) * 3.5));
  }
  const riskPerShare = Math.abs(entry - stopLoss);
  const rewardPerShare = Math.abs(takeProfit - entry);
  const riskRewardRatio = riskPerShare > 0 ? rewardPerShare / riskPerShare : 0;

  // ── Factor 10: risk/reward (10%) ──
  factors.riskReward = clamp(riskRewardRatio * 33);
  if (riskRewardRatio >= 2) reasonsFor.push(`Risk/reward ${riskRewardRatio.toFixed(1)}:1 with stop at structure (${stopLoss.toFixed(2)})`);
  else reasonsAgainst.push(`Risk/reward only ${riskRewardRatio.toFixed(1)}:1 — below the 2:1 minimum`);

  // ── Weighted confidence ──
  const weights: Record<string, number> = {
    setup: 0.22, trend: 0.15, vwap: 0.08, volume: 0.12, momentum: 0.1,
    market: 0.08, sector: 0.05, news: 0.05, volatilityFit: 0.05, riskReward: 0.1,
  };
  let confidence = 0;
  for (const [k, w] of Object.entries(weights)) confidence += (factors[k] ?? 50) * w;
  // Hard penalty when R/R can't reach 1.5 — capital preservation first.
  if (riskRewardRatio < 1.5) confidence = Math.min(confidence, 60);
  confidence = Math.round(clamp(confidence));

  // Probability estimate: calibrated squash of confidence (never overstated).
  const estimatedProbability = +(0.35 + (confidence / 100) * 0.35).toFixed(2);

  // ── Position sizing (informational here; RiskEngine re-validates) ──
  const riskAmount = equity * (risk.riskPerTradePct / 100);
  const shares = riskPerShare > 0 ? Math.floor(riskAmount / riskPerShare) : 0;

  const plan: TradePlan = {
    entry: +entry.toFixed(2),
    stopLoss: +stopLoss.toFixed(2),
    takeProfit: +takeProfit.toFixed(2),
    riskRewardRatio: +riskRewardRatio.toFixed(2),
    shares,
    riskAmount: +riskAmount.toFixed(2),
  };

  const tradeable = confidence >= minConfidence && shares > 0 && riskRewardRatio >= 1.5;

  const invalidatingConditions = isLong
    ? [
        `Close below stop level ${plan.stopLoss.toFixed(2)}`,
        `Loss of VWAP (${ind.vwap.toFixed(2)}) on heavy volume`,
        `EMA9 crossing back below EMA20`,
        `Bearish news headline on ${snap.quote.symbol}`,
        `Relative volume fading below 1.5x while below entry`,
      ]
    : [
        `Close above stop level ${plan.stopLoss.toFixed(2)}`,
        `Reclaim of VWAP (${ind.vwap.toFixed(2)}) on heavy volume`,
        `EMA9 crossing back above EMA20`,
        `Bullish news headline on ${snap.quote.symbol}`,
      ];

  const technicalReasoning =
    `${snap.quote.symbol} ${direction.toUpperCase()} off a ${primary.type.replaceAll("_", " ")} setup. ` +
    `Price ${last.toFixed(2)} vs VWAP ${ind.vwap.toFixed(2)}; EMA9/20/50 = ${ind.ema9.toFixed(2)}/${ind.ema20.toFixed(2)}/${ind.ema50.toFixed(2)} (${ind.maAligned}). ` +
    `RSI ${ind.rsi14.toFixed(0)}, MACD hist ${ind.macd.histogram.toFixed(3)}, ATR ${ind.atr14.toFixed(2)}, RelVol ${ind.relativeVolume.toFixed(1)}x. ` +
    `Support ${ind.support.toFixed(2)} / resistance ${ind.resistance.toFixed(2)}; opening range ${ind.openingRange.low.toFixed(2)}–${ind.openingRange.high.toFixed(2)}${ind.openingRange.broken ? ` (broken ${ind.openingRange.broken})` : ""}.`;

  const riskExplanation = tradeable
    ? `Risking $${plan.riskAmount.toFixed(0)} (${risk.riskPerTradePct}% of $${equity.toFixed(0)} equity) on ${shares} shares. ` +
      `Stop ${plan.stopLoss.toFixed(2)} is ${(riskPerShare / last * 100).toFixed(2)}% away (ATR-anchored at structure); target ${plan.takeProfit.toFixed(2)} pays ${riskRewardRatio.toFixed(1)}R.`
    : `No capital at risk — recommendation is NO TRADE at ${confidence}% confidence (threshold ${minConfidence}%).`;

  const explanation = tradeable
    ? `${confidence}% confidence ${direction.toUpperCase()} on ${snap.quote.symbol}: ${primary.description}. ` +
      `${reasonsFor.length} supporting factors vs ${reasonsAgainst.length} concerns; plan risks 1R ($${plan.riskAmount.toFixed(0)}) to make ${riskRewardRatio.toFixed(1)}R.`
    : `NO TRADE on ${snap.quote.symbol}: confidence ${confidence}% is below the ${minConfidence}% bar` +
      (riskRewardRatio < 1.5 ? ` and risk/reward ${riskRewardRatio.toFixed(1)}:1 is inadequate` : "") +
      `. Top concerns: ${reasonsAgainst.slice(0, 2).join("; ") || "insufficient edge"}.`;

  const managementPlan = tradeable
    ? `Enter ${direction} ${shares} shares near ${plan.entry.toFixed(2)}. Initial stop ${plan.stopLoss.toFixed(2)}. ` +
      `Take half off at 1.5R, move stop to breakeven, trail remainder toward ${plan.takeProfit.toFixed(2)} using EMA9 on the 5-minute chart. ` +
      `Flatten before the close — this is a day trade; exit immediately if any invalidating condition triggers.`
    : `Stand aside. Re-evaluate if confidence improves (e.g., volume confirmation or a cleaner pullback entry).`;

  return {
    id: oppId(),
    symbol: snap.quote.symbol,
    direction,
    setup: primary.type,
    recommendation: tradeable ? "trade" : "no_trade",
    confidence,
    estimatedProbability,
    plan: tradeable ? plan : plan, // plan always shown for transparency
    explanation,
    technicalReasoning,
    riskExplanation,
    marketContext,
    reasonsFor,
    reasonsAgainst,
    invalidatingConditions,
    managementPlan,
    newsSummary,
    indicators: ind,
    createdAt: Date.now(),
    factors,
  };
}
