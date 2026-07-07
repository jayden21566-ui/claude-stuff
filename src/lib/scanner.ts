import type {
  Indicators,
  ScannerFilters,
  ScannerResult,
  ScannerSignal,
  SignalType,
  Snapshot,
} from "./types";
import { computeIndicators } from "./indicators";

/**
 * Continuous Market Scanner.
 *
 * Applies liquidity filters to the tradable universe, computes the full
 * indicator set per symbol, detects setup signals, and ranks candidates.
 * Pure function of the snapshot batch — the engine calls it every tick.
 */

function sig(
  symbol: string,
  type: SignalType,
  direction: "long" | "short",
  strength: number,
  description: string
): ScannerSignal {
  return {
    symbol,
    type,
    direction,
    strength: Math.round(Math.min(100, Math.max(0, strength))),
    description,
    detectedAt: Date.now(),
  };
}

export function passesFilters(snap: Snapshot, filters: ScannerFilters, relVol: number): boolean {
  const { quote, meta } = snap;
  if (quote.last < filters.minPrice) return false;
  if (meta.avgDailyVolume > 0 && meta.avgDailyVolume < filters.minAvgDailyVolume) return false;
  if (relVol < filters.minRelativeVolume) return false;
  const spreadPct = quote.last > 0 ? ((quote.ask - quote.bid) / quote.last) * 100 : 100;
  if (spreadPct > filters.maxSpreadPct) return false;
  if (snap.halted) return false;
  if (quote.bid <= 0 || quote.ask <= 0) return false;
  return true;
}

export function detectSignals(snap: Snapshot, ind: Indicators): ScannerSignal[] {
  const s: ScannerSignal[] = [];
  const { symbol } = snap.quote;
  const last = snap.quote.last;
  const gapPct = snap.prevClose > 0 ? ((snap.dayOpen - snap.prevClose) / snap.prevClose) * 100 : 0;
  const dayChangePct = snap.prevClose > 0 ? ((last - snap.prevClose) / snap.prevClose) * 100 : 0;
  const atrPct = last > 0 ? (ind.atr14 / last) * 100 : 0;
  const bars = snap.candles1m;
  const lastBar = bars.at(-1);
  const prevBar = bars.at(-2);

  // Gaps
  if (gapPct >= 2) {
    s.push(sig(symbol, "gap_up", "long", 40 + gapPct * 6,
      `Gapped up ${gapPct.toFixed(1)}% over prior close with ${ind.relativeVolume.toFixed(1)}x relative volume`));
  } else if (gapPct <= -2) {
    s.push(sig(symbol, "gap_down", "short", 40 + Math.abs(gapPct) * 6,
      `Gapped down ${Math.abs(gapPct).toFixed(1)}% below prior close`));
  }

  // Breakout / breakdown vs. structure
  if (ind.atr14 > 0 && last > ind.resistance && ind.breakoutStrength > 40) {
    s.push(sig(symbol, "breakout", "long", ind.breakoutStrength,
      `Trading above resistance ${ind.resistance.toFixed(2)} with breakout strength ${ind.breakoutStrength.toFixed(0)}/100`));
  }
  if (ind.atr14 > 0 && last < ind.support && ind.breakoutStrength > 40) {
    s.push(sig(symbol, "breakdown", "short", ind.breakoutStrength,
      `Trading below support ${ind.support.toFixed(2)} on expanding range`));
  }

  // Opening range breakout
  if (ind.openingRange.broken === "up" && bars.length >= 16) {
    s.push(sig(symbol, "opening_range_breakout", "long", 55 + ind.momentumScore * 0.3,
      `Broke above the 15-minute opening range high ${ind.openingRange.high.toFixed(2)}`));
  } else if (ind.openingRange.broken === "down" && bars.length >= 16) {
    s.push(sig(symbol, "opening_range_breakout", "short", 55 + (100 - ind.momentumScore) * 0.3,
      `Broke below the 15-minute opening range low ${ind.openingRange.low.toFixed(2)}`));
  }

  // VWAP reclaim / rejection (cross within recent bars)
  if (lastBar && prevBar) {
    if (prevBar.close < ind.vwap && lastBar.close > ind.vwap && ind.trend !== "down") {
      s.push(sig(symbol, "vwap_reclaim", "long", 50 + ind.momentumScore * 0.35,
        `Reclaimed VWAP ${ind.vwap.toFixed(2)} from below on rising momentum`));
    }
    if (prevBar.close > ind.vwap && lastBar.close < ind.vwap && ind.trend !== "up") {
      s.push(sig(symbol, "vwap_rejection", "short", 50 + (100 - ind.momentumScore) * 0.35,
        `Rejected at VWAP ${ind.vwap.toFixed(2)} and rolled over`));
    }
  }

  // MA crossover (9 over/under 20, fresh)
  if (bars.length > 25) {
    const closes = bars.map((b) => b.close);
    const e9now = ind.ema9;
    const e20now = ind.ema20;
    // approximate prior relationship using bars minus the last three
    const prior = closes.slice(0, -3);
    if (prior.length > 20) {
      const k9 = 2 / 10, k20 = 2 / 21;
      let p9 = prior[0], p20 = prior[0];
      for (let i = 1; i < prior.length; i++) {
        p9 = prior[i] * k9 + p9 * (1 - k9);
        p20 = prior[i] * k20 + p20 * (1 - k20);
      }
      if (p9 <= p20 && e9now > e20now) {
        s.push(sig(symbol, "ma_crossover", "long", 45 + ind.momentumScore * 0.4,
          `EMA9 crossed above EMA20 (${e9now.toFixed(2)} > ${e20now.toFixed(2)})`));
      } else if (p9 >= p20 && e9now < e20now) {
        s.push(sig(symbol, "ma_crossover", "short", 45 + (100 - ind.momentumScore) * 0.4,
          `EMA9 crossed below EMA20`));
      }
    }
  }

  // Momentum reversal (RSI extremes turning)
  if (ind.rsi14 < 28 && lastBar && prevBar && lastBar.close > prevBar.close) {
    s.push(sig(symbol, "momentum_reversal", "long", 45 + (30 - ind.rsi14) * 2,
      `Oversold reversal: RSI ${ind.rsi14.toFixed(0)} turning up`));
  } else if (ind.rsi14 > 72 && lastBar && prevBar && lastBar.close < prevBar.close) {
    s.push(sig(symbol, "momentum_reversal", "short", 45 + (ind.rsi14 - 70) * 2,
      `Overbought reversal: RSI ${ind.rsi14.toFixed(0)} turning down`));
  }

  // Volume spike (last bars vs session average)
  if (bars.length > 10 && lastBar) {
    const avgVol = bars.slice(0, -3).reduce((a, b) => a + b.volume, 0) / Math.max(1, bars.length - 3);
    const recentVol = bars.slice(-3).reduce((a, b) => a + b.volume, 0) / 3;
    if (avgVol > 0 && recentVol / avgVol > 3) {
      const dir = lastBar.close >= lastBar.open ? "long" : "short";
      s.push(sig(symbol, "volume_spike", dir, 40 + Math.min(50, (recentVol / avgVol) * 8),
        `Volume spike: last 3 bars running ${(recentVol / avgVol).toFixed(1)}x the session average`));
    }
  }

  // Unusual activity: relative volume way out of band
  if (ind.relativeVolume > 4) {
    s.push(sig(symbol, "unusual_activity", dayChangePct >= 0 ? "long" : "short",
      35 + Math.min(55, ind.relativeVolume * 8),
      `Unusual activity: ${ind.relativeVolume.toFixed(1)}x normal volume pace`));
  }

  // New intraday high/low
  if (lastBar && bars.length > 30) {
    const priorHigh = Math.max(...bars.slice(0, -1).map((b) => b.high));
    const priorLow = Math.min(...bars.slice(0, -1).map((b) => b.low));
    if (lastBar.close > priorHigh) {
      s.push(sig(symbol, "new_intraday_high", "long", 45 + ind.momentumScore * 0.35,
        `Printing new intraday highs at ${lastBar.close.toFixed(2)}`));
    } else if (lastBar.close < priorLow) {
      s.push(sig(symbol, "new_intraday_low", "short", 45 + (100 - ind.momentumScore) * 0.35,
        `Printing new intraday lows at ${lastBar.close.toFixed(2)}`));
    }
  }

  // Consolidation breakout: tight range then range expansion
  if (bars.length > 40 && lastBar && ind.atr14 > 0) {
    const window = bars.slice(-20, -2);
    const rangeHigh = Math.max(...window.map((b) => b.high));
    const rangeLow = Math.min(...window.map((b) => b.low));
    const rangePct = ((rangeHigh - rangeLow) / last) * 100;
    if (rangePct < Math.max(0.5, atrPct * 2)) {
      if (lastBar.close > rangeHigh) {
        s.push(sig(symbol, "consolidation_breakout", "long", 55 + ind.relativeVolume * 5,
          `Broke out of a ${rangePct.toFixed(1)}% consolidation range to the upside`));
      } else if (lastBar.close < rangeLow) {
        s.push(sig(symbol, "consolidation_breakout", "short", 55 + ind.relativeVolume * 5,
          `Broke down out of a tight ${rangePct.toFixed(1)}% consolidation`));
      }
    }
  }

  // Pullback in trend
  if (ind.pullbackQuality > 60) {
    const dir = ind.maAligned === "bullish" ? "long" : "short";
    s.push(sig(symbol, "pullback", dir, ind.pullbackQuality,
      `Orderly pullback to EMA20 in a ${ind.maAligned} trend (quality ${ind.pullbackQuality.toFixed(0)}/100)`));
  }

  // Trend continuation
  if (ind.trend === "up" && ind.momentumScore > 62 && last > ind.vwap && ind.maAligned === "bullish") {
    s.push(sig(symbol, "trend_continuation", "long", ind.momentumScore,
      `Uptrend intact above VWAP with aligned EMAs and momentum ${ind.momentumScore.toFixed(0)}/100`));
  } else if (ind.trend === "down" && ind.momentumScore < 38 && last < ind.vwap && ind.maAligned === "bearish") {
    s.push(sig(symbol, "trend_continuation", "short", 100 - ind.momentumScore,
      `Downtrend intact below VWAP with aligned EMAs`));
  }

  return s;
}

export interface ScanInput {
  snapshots: Map<string, Snapshot>;
  dailyCandles: Map<string, { close: number; time: number; open: number; high: number; low: number; volume: number }[]>;
  filters: ScannerFilters;
  sessionProgress: number; // 0..1
}

export function runScan(input: ScanInput): ScannerResult[] {
  const results: ScannerResult[] = [];

  for (const snap of input.snapshots.values()) {
    const daily = input.dailyCandles.get(snap.quote.symbol) ?? [];
    const avgVol =
      snap.meta.avgDailyVolume ||
      (daily.length ? daily.reduce((a, c) => a + c.volume, 0) / daily.length : 0);

    // Derive session progress from the bars actually present: quotes can lag
    // the wall clock (provider delays, simulator replay), and relative volume
    // must compare day volume against the average pace at the *data's* point
    // in the session, not the wall clock's.
    const progress = snap.candles1m.length
      ? Math.min(1, snap.candles1m.length / 390)
      : input.sessionProgress;

    const ind = computeIndicators(
      snap.candles1m,
      daily,
      avgVol,
      snap.dayVolume,
      progress
    );

    if (!passesFilters(snap, input.filters, ind.relativeVolume)) continue;

    const signals = detectSignals(snap, ind);
    if (signals.length === 0) continue;

    const best = Math.max(...signals.map((x) => x.strength));
    const rank =
      best * 0.6 +
      Math.min(100, ind.relativeVolume * 12) * 0.25 +
      ind.momentumScore * 0.15;

    results.push({
      symbol: snap.quote.symbol,
      signals: signals.sort((a, b) => b.strength - a.strength),
      indicators: ind,
      snapshot: snap,
      rank: Math.round(rank * 10) / 10,
    });
  }

  return results.sort((a, b) => b.rank - a.rank);
}
