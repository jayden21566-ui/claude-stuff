import { describe, expect, it } from "vitest";
import { atr, computeIndicators, ema, macd, openingRange, rsi, vwap } from "@/lib/indicators";
import type { Candle } from "@/lib/types";

const bar = (close: number, volume = 1000, spread = 0.5): Candle => ({
  time: 0,
  open: close - 0.1,
  high: close + spread,
  low: close - spread,
  close,
  volume,
});

describe("ema", () => {
  it("returns the seed for a single value", () => {
    expect(ema([10], 9)).toEqual([10]);
  });
  it("converges toward a constant series", () => {
    const series = ema(Array(100).fill(50), 9);
    expect(series.at(-1)).toBeCloseTo(50, 6);
  });
  it("lags a trending series from below", () => {
    const values = Array.from({ length: 50 }, (_, i) => 100 + i);
    const e = ema(values, 9).at(-1)!;
    expect(e).toBeLessThan(149);
    expect(e).toBeGreaterThan(140);
  });
});

describe("rsi", () => {
  it("is 100 for a pure uptrend", () => {
    const closes = Array.from({ length: 20 }, (_, i) => 100 + i);
    expect(rsi(closes)).toBe(100);
  });
  it("is 0 for a pure downtrend", () => {
    const closes = Array.from({ length: 20 }, (_, i) => 100 - i);
    expect(rsi(closes)).toBe(0);
  });
  it("is 50 for no movement", () => {
    expect(rsi(Array(20).fill(100))).toBe(50);
  });
});

describe("macd", () => {
  it("has positive histogram in an accelerating uptrend", () => {
    const closes = Array.from({ length: 60 }, (_, i) => 100 * Math.pow(1.004, i));
    expect(macd(closes).macd).toBeGreaterThan(0);
  });
});

describe("atr", () => {
  it("reflects bar ranges", () => {
    const candles = Array.from({ length: 20 }, () => bar(100, 1000, 1)); // range = 2
    expect(atr(candles)).toBeCloseTo(2, 1);
  });
});

describe("vwap", () => {
  it("equals typical price for uniform bars", () => {
    const candles = [bar(100, 500), bar(100, 500)];
    expect(vwap(candles)).toBeCloseTo(100, 5);
  });
  it("weights by volume", () => {
    const candles = [bar(100, 100), bar(200, 900)];
    expect(vwap(candles)).toBeGreaterThan(180);
  });
});

describe("openingRange", () => {
  it("detects an upside break after the first 15 bars", () => {
    const or = Array.from({ length: 15 }, () => bar(100));
    const breakout = [...or, bar(102)];
    expect(openingRange(breakout).broken).toBe("up");
  });
  it("reports no break inside the range", () => {
    const flat = Array.from({ length: 20 }, () => bar(100));
    expect(openingRange(flat).broken).toBeNull();
  });
});

describe("computeIndicators", () => {
  it("computes a full, finite indicator set", () => {
    const candles = Array.from({ length: 120 }, (_, i) => bar(100 + i * 0.05, 2000));
    const daily = Array.from({ length: 30 }, (_, i) => bar(95 + i * 0.2, 1_000_000));
    const ind = computeIndicators(candles, daily, 1_000_000, 500_000, 0.5);
    for (const v of [ind.vwap, ind.ema9, ind.ema20, ind.ema50, ind.ema200, ind.rsi14,
                     ind.atr14, ind.relativeVolume, ind.support, ind.resistance,
                     ind.momentumScore, ind.volatilityScore]) {
      expect(Number.isFinite(v)).toBe(true);
    }
    expect(ind.trend).toBe("up");
    expect(ind.maAligned).toBe("bullish");
    expect(ind.relativeVolume).toBeCloseTo(1, 5); // 500k of 1M at half the day
  });
});
