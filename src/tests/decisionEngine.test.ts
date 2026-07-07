import { describe, expect, it } from "vitest";
import { evaluateOpportunity } from "@/lib/decisionEngine";
import { DEFAULT_SETTINGS } from "@/lib/config";
import { computeIndicators } from "@/lib/indicators";
import type { Candle, ScannerResult, Snapshot } from "@/lib/types";

function trendingSnapshot(): Snapshot {
  const candles: Candle[] = [];
  let price = 100;
  for (let i = 0; i < 180; i++) {
    const drift = 0.0006;
    const close = price * (1 + drift);
    candles.push({
      time: Date.now() - (180 - i) * 60_000,
      open: price,
      high: Math.max(price, close) * 1.001,
      low: Math.min(price, close) * 0.999,
      close,
      volume: 50_000,
    });
    price = close;
  }
  const last = candles.at(-1)!.close;
  return {
    meta: {
      symbol: "TREND", name: "Trend Co", sector: "Technology", industry: "Software",
      marketCap: 5e10, float: 5e8, shortInterestPct: 2, avgDailyVolume: 2_000_000,
    },
    quote: {
      symbol: "TREND", last, bid: last - 0.02, ask: last + 0.02,
      bidSize: 500, askSize: 500, timestamp: Date.now(), source: "simulated",
    },
    dayOpen: candles[0].open,
    dayHigh: Math.max(...candles.map((c) => c.high)),
    dayLow: Math.min(...candles.map((c) => c.low)),
    prevClose: 98,
    dayVolume: candles.reduce((a, c) => a + c.volume, 0),
    vwap: last * 0.995,
    halted: false,
    candles1m: candles,
  };
}

function makeCandidate(): ScannerResult {
  const snap = trendingSnapshot();
  const indicators = computeIndicators(snap.candles1m, [], snap.meta.avgDailyVolume, snap.dayVolume, 0.46);
  return {
    symbol: snap.quote.symbol,
    signals: [{
      symbol: snap.quote.symbol,
      type: "trend_continuation",
      direction: "long",
      strength: 85,
      description: "Uptrend intact above VWAP",
      detectedAt: Date.now(),
    }],
    indicators,
    snapshot: snap,
    rank: 80,
  };
}

describe("evaluateOpportunity", () => {
  const base = {
    overview: null,
    news: [],
    sectorStrength: 20,
    risk: DEFAULT_SETTINGS.risk,
    minConfidence: 75,
    equity: 100_000,
  };

  it("produces a fully-explained recommendation", () => {
    const opp = evaluateOpportunity({ ...base, candidate: makeCandidate() });
    expect(opp.confidence).toBeGreaterThanOrEqual(0);
    expect(opp.confidence).toBeLessThanOrEqual(100);
    expect(opp.reasonsFor.length).toBeGreaterThan(0);
    expect(opp.invalidatingConditions.length).toBeGreaterThan(0);
    expect(opp.explanation.length).toBeGreaterThan(20);
    expect(opp.technicalReasoning).toContain("VWAP");
    expect(opp.plan).not.toBeNull();
    expect(Object.keys(opp.factors).length).toBeGreaterThanOrEqual(8);
  });

  it("rejects below the confidence threshold as no_trade", () => {
    const opp = evaluateOpportunity({ ...base, minConfidence: 101, candidate: makeCandidate() });
    expect(opp.recommendation).toBe("no_trade");
    expect(opp.explanation).toMatch(/NO TRADE/);
  });

  it("keeps stops below entry for longs and targets at >= 1.5R when tradeable", () => {
    const opp = evaluateOpportunity({ ...base, candidate: makeCandidate() });
    const plan = opp.plan!;
    expect(plan.stopLoss).toBeLessThan(plan.entry);
    expect(plan.takeProfit).toBeGreaterThan(plan.entry);
    if (opp.recommendation === "trade") {
      expect(plan.riskRewardRatio).toBeGreaterThanOrEqual(1.5);
    }
  });

  it("estimated probability stays calibrated (0.35–0.70)", () => {
    const opp = evaluateOpportunity({ ...base, candidate: makeCandidate() });
    expect(opp.estimatedProbability).toBeGreaterThanOrEqual(0.35);
    expect(opp.estimatedProbability).toBeLessThanOrEqual(0.7);
  });
});
