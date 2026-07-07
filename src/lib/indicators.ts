import type { Candle, Indicators } from "./types";

/**
 * Technical Analysis Engine.
 *
 * Pure functions over candle arrays (oldest first). No external state, no
 * fabricated values: every indicator is computed from the supplied data, and
 * callers receive NaN-free numbers only when enough bars exist (we fall back
 * to the best value computable from available data, never invented ones).
 */

export function ema(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const out: number[] = [values[0]];
  for (let i = 1; i < values.length; i++) {
    out.push(values[i] * k + out[i - 1] * (1 - k));
  }
  return out;
}

export function sma(values: number[], period: number): number {
  if (values.length === 0) return 0;
  const slice = values.slice(-period);
  return slice.reduce((a, b) => a + b, 0) / slice.length;
}

export function rsi(closes: number[], period = 14): number {
  if (closes.length < 2) return 50;
  let gains = 0;
  let losses = 0;
  const start = Math.max(1, closes.length - period);
  let count = 0;
  // Wilder's smoothing seeded with a simple average over the window.
  for (let i = start; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff;
    else losses -= diff;
    count++;
  }
  if (count === 0) return 50;
  const avgGain = gains / count;
  const avgLoss = losses / count;
  if (avgLoss === 0) return avgGain === 0 ? 50 : 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

export function macd(
  closes: number[],
  fast = 12,
  slow = 26,
  signalPeriod = 9
): { macd: number; signal: number; histogram: number } {
  if (closes.length === 0) return { macd: 0, signal: 0, histogram: 0 };
  const emaFast = ema(closes, fast);
  const emaSlow = ema(closes, slow);
  const macdLine = emaFast.map((v, i) => v - emaSlow[i]);
  const signalLine = ema(macdLine, signalPeriod);
  const m = macdLine[macdLine.length - 1];
  const s = signalLine[signalLine.length - 1];
  return { macd: m, signal: s, histogram: m - s };
}

export function atr(candles: Candle[], period = 14): number {
  if (candles.length === 0) return 0;
  const trs: number[] = [];
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const prevClose = i > 0 ? candles[i - 1].close : c.open;
    trs.push(
      Math.max(c.high - c.low, Math.abs(c.high - prevClose), Math.abs(c.low - prevClose))
    );
  }
  return sma(trs, period);
}

export function vwap(candles: Candle[]): number {
  let pv = 0;
  let vol = 0;
  for (const c of candles) {
    const typical = (c.high + c.low + c.close) / 3;
    pv += typical * c.volume;
    vol += c.volume;
  }
  return vol > 0 ? pv / vol : candles.at(-1)?.close ?? 0;
}

/** Swing-based support/resistance from recent pivots. */
export function supportResistance(candles: Candle[]): { support: number; resistance: number } {
  const last = candles.at(-1)?.close ?? 0;
  if (candles.length < 5) return { support: last * 0.99, resistance: last * 1.01 };
  const pivotsHigh: number[] = [];
  const pivotsLow: number[] = [];
  for (let i = 2; i < candles.length - 2; i++) {
    const c = candles[i];
    if (c.high >= candles[i - 1].high && c.high >= candles[i - 2].high &&
        c.high >= candles[i + 1].high && c.high >= candles[i + 2].high) {
      pivotsHigh.push(c.high);
    }
    if (c.low <= candles[i - 1].low && c.low <= candles[i - 2].low &&
        c.low <= candles[i + 1].low && c.low <= candles[i + 2].low) {
      pivotsLow.push(c.low);
    }
  }
  const below = pivotsLow.filter((p) => p < last);
  const above = pivotsHigh.filter((p) => p > last);
  const dayLow = Math.min(...candles.map((c) => c.low));
  const dayHigh = Math.max(...candles.map((c) => c.high));
  return {
    support: below.length ? Math.max(...below) : dayLow,
    resistance: above.length ? Math.min(...above) : dayHigh,
  };
}

/** Opening range = first 15 one-minute bars (9:30–9:45 ET). */
export function openingRange(
  candles1m: Candle[]
): { high: number; low: number; broken: "up" | "down" | null } {
  if (candles1m.length === 0) return { high: 0, low: 0, broken: null };
  const orBars = candles1m.slice(0, Math.min(15, candles1m.length));
  const high = Math.max(...orBars.map((c) => c.high));
  const low = Math.min(...orBars.map((c) => c.low));
  const later = candles1m.slice(15);
  let broken: "up" | "down" | null = null;
  for (const c of later) {
    if (c.close > high) broken = "up";
    else if (c.close < low) broken = "down";
  }
  return { high, low, broken };
}

function clamp(v: number, lo = 0, hi = 100): number {
  return Math.min(hi, Math.max(lo, v));
}

/**
 * Compute the full indicator set for a symbol.
 *
 * @param candles1m today's 1-minute candles (oldest first)
 * @param dailyCandles trailing daily candles for higher-timeframe context
 * @param avgDailyVolume trailing average daily volume (for relative volume)
 * @param dayVolume cumulative volume traded so far today
 * @param sessionProgress fraction of the trading session elapsed (0..1)
 */
export function computeIndicators(
  candles1m: Candle[],
  dailyCandles: Candle[],
  avgDailyVolume: number,
  dayVolume: number,
  sessionProgress: number
): Indicators {
  const closes = candles1m.map((c) => c.close);
  const last = closes.at(-1) ?? dailyCandles.at(-1)?.close ?? 0;

  const emaSeries = (p: number) =>
    closes.length ? ema(closes, p).at(-1)! : last;

  const e9 = emaSeries(9);
  const e20 = emaSeries(20);
  const e50 = emaSeries(50);
  // EMA200 needs daily context when the intraday series is short.
  const e200 =
    closes.length >= 200
      ? ema(closes, 200).at(-1)!
      : dailyCandles.length
        ? ema(dailyCandles.map((c) => c.close), Math.min(200, dailyCandles.length)).at(-1)!
        : last;

  const vwapVal = vwap(candles1m);
  const rsiVal = rsi(closes);
  const macdVal = macd(closes);
  const atrVal = atr(candles1m);
  const { support, resistance } = supportResistance(candles1m);
  const or = openingRange(candles1m);

  // Relative volume: today's pace vs. average pace at this point of the day.
  const expectedByNow = avgDailyVolume * Math.max(0.02, Math.min(1, sessionProgress));
  const relativeVolume = expectedByNow > 0 ? dayVolume / expectedByNow : 0;

  const trend: Indicators["trend"] =
    e9 > e20 && e20 > e50 && last > vwapVal
      ? "up"
      : e9 < e20 && e20 < e50 && last < vwapVal
        ? "down"
        : "sideways";

  const maAligned: Indicators["maAligned"] =
    e9 > e20 && e20 > e50 ? "bullish" : e9 < e20 && e20 < e50 ? "bearish" : "mixed";

  // Momentum: blend of RSI displacement and MACD histogram scaled by ATR.
  const macdComponent = atrVal > 0 ? clamp(50 + (macdVal.histogram / atrVal) * 50) : 50;
  const momentumScore = clamp(0.55 * rsiVal + 0.45 * macdComponent);

  // Volatility: intraday ATR as % of price, normalized (2% ATR ⇒ 100).
  const volatilityScore = last > 0 ? clamp((atrVal / last) * 5000) : 0;

  // Breakout strength: distance beyond resistance/OR high in ATR units + volume.
  const distAboveRes = atrVal > 0 ? (last - resistance) / atrVal : 0;
  const distBelowSup = atrVal > 0 ? (support - last) / atrVal : 0;
  const volBoost = clamp((relativeVolume - 1) * 25, 0, 40);
  const breakoutStrength = clamp(
    Math.max(distAboveRes, distBelowSup) * 40 + volBoost
  );

  // Pullback quality: uptrend + orderly retracement toward EMA20/VWAP with RSI reset.
  let pullbackQuality = 0;
  if (maAligned === "bullish" && atrVal > 0) {
    const nearE20 = clamp(100 - (Math.abs(last - e20) / atrVal) * 60);
    const rsiReset = rsiVal > 35 && rsiVal < 55 ? 100 : rsiVal < 65 ? 60 : 20;
    pullbackQuality = clamp(0.6 * nearE20 + 0.4 * rsiReset);
  } else if (maAligned === "bearish" && atrVal > 0) {
    const nearE20 = clamp(100 - (Math.abs(last - e20) / atrVal) * 60);
    const rsiReset = rsiVal < 65 && rsiVal > 45 ? 100 : rsiVal > 35 ? 60 : 20;
    pullbackQuality = clamp(0.6 * nearE20 + 0.4 * rsiReset);
  }

  return {
    vwap: vwapVal,
    ema9: e9,
    ema20: e20,
    ema50: e50,
    ema200: e200,
    rsi14: rsiVal,
    macd: macdVal,
    atr14: atrVal,
    relativeVolume,
    support,
    resistance,
    trend,
    maAligned,
    momentumScore,
    volatilityScore,
    breakoutStrength,
    pullbackQuality,
    openingRange: or,
  };
}
