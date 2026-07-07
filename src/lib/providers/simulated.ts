import type {
  Candle,
  CandleInterval,
  IndexQuote,
  Snapshot,
  SymbolMeta,
} from "../types";
import type { MarketDataProvider } from "./provider";
import { etParts, msSinceOpen } from "../marketClock";

/**
 * Simulated market data provider — DEMO MODE ONLY.
 *
 * Generates a deterministic, seeded intraday tape for a realistic universe of
 * liquid U.S. equities so the entire platform can be exercised without API
 * keys or an open market. Every quote it emits is tagged `source:"simulated"`
 * and the dashboard displays a persistent SIMULATED DATA banner. It is never
 * used when a real provider is configured.
 *
 * Design notes:
 * - Price paths are seeded per (symbol, trading day) so refreshes are stable.
 * - A subset of symbols is assigned a daily "scenario" (gap-up momentum,
 *   breakout, VWAP reclaim, fade…) so the scanner has genuine structure to
 *   detect rather than pure noise.
 * - When the real market is closed, the simulator replays a full synthetic
 *   session so the app remains demonstrable at any hour.
 */

// ── Deterministic PRNG ────────────────────────────────────────────────────────

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── Universe ──────────────────────────────────────────────────────────────────

interface UniverseEntry {
  symbol: string;
  name: string;
  sector: string;
  industry: string;
  basePrice: number;
  marketCapB: number; // billions
  floatM: number; // millions of shares
  avgDailyVolume: number;
  shortInterestPct: number | null;
}

const U = (
  symbol: string, name: string, sector: string, industry: string,
  basePrice: number, marketCapB: number, floatM: number,
  avgDailyVolume: number, shortInterestPct: number | null = null
): UniverseEntry => ({
  symbol, name, sector, industry, basePrice, marketCapB, floatM,
  avgDailyVolume, shortInterestPct,
});

const UNIVERSE: UniverseEntry[] = [
  U("AAPL", "Apple Inc.", "Technology", "Consumer Electronics", 232, 3550, 15300, 55_000_000, 0.7),
  U("MSFT", "Microsoft Corp.", "Technology", "Software", 448, 3330, 7430, 22_000_000, 0.6),
  U("NVDA", "NVIDIA Corp.", "Technology", "Semiconductors", 141, 3480, 23500, 210_000_000, 1.1),
  U("AMD", "Advanced Micro Devices", "Technology", "Semiconductors", 162, 262, 1610, 48_000_000, 2.4),
  U("TSLA", "Tesla Inc.", "Consumer Cyclical", "Auto Manufacturers", 262, 836, 2790, 95_000_000, 2.8),
  U("META", "Meta Platforms", "Technology", "Internet Content", 585, 1480, 2190, 12_000_000, 1.0),
  U("GOOGL", "Alphabet Inc.", "Technology", "Internet Content", 178, 2180, 5840, 25_000_000, 0.8),
  U("AMZN", "Amazon.com Inc.", "Consumer Cyclical", "Internet Retail", 208, 2180, 9080, 35_000_000, 0.9),
  U("AVGO", "Broadcom Inc.", "Technology", "Semiconductors", 172, 800, 4650, 20_000_000, 1.2),
  U("SMCI", "Super Micro Computer", "Technology", "Computer Hardware", 38, 22, 520, 60_000_000, 15.8),
  U("PLTR", "Palantir Technologies", "Technology", "Software", 78, 178, 2010, 55_000_000, 3.9),
  U("COIN", "Coinbase Global", "Financial Services", "Capital Markets", 265, 65, 205, 9_000_000, 8.2),
  U("MARA", "Marathon Digital", "Financial Services", "Capital Markets", 19, 6, 320, 42_000_000, 22.5),
  U("SOFI", "SoFi Technologies", "Financial Services", "Credit Services", 15, 16, 1010, 45_000_000, 12.6),
  U("JPM", "JPMorgan Chase", "Financial Services", "Banks", 245, 690, 2860, 8_500_000, 0.9),
  U("BAC", "Bank of America", "Financial Services", "Banks", 46, 355, 7680, 32_000_000, 1.0),
  U("GS", "Goldman Sachs", "Financial Services", "Capital Markets", 585, 185, 315, 2_100_000, 1.4),
  U("XOM", "Exxon Mobil", "Energy", "Oil & Gas Integrated", 118, 522, 4400, 15_000_000, 1.1),
  U("CVX", "Chevron Corp.", "Energy", "Oil & Gas Integrated", 158, 289, 1810, 7_500_000, 1.0),
  U("OXY", "Occidental Petroleum", "Energy", "Oil & Gas E&P", 52, 49, 750, 14_000_000, 3.2),
  U("PFE", "Pfizer Inc.", "Healthcare", "Drug Manufacturers", 27, 153, 5660, 40_000_000, 1.5),
  U("MRNA", "Moderna Inc.", "Healthcare", "Biotechnology", 42, 16, 350, 8_500_000, 9.7),
  U("LLY", "Eli Lilly", "Healthcare", "Drug Manufacturers", 785, 745, 800, 3_000_000, 0.8),
  U("UNH", "UnitedHealth Group", "Healthcare", "Healthcare Plans", 520, 480, 910, 3_500_000, 0.9),
  U("BA", "Boeing Co.", "Industrials", "Aerospace & Defense", 178, 110, 615, 8_000_000, 2.1),
  U("CAT", "Caterpillar Inc.", "Industrials", "Farm & Heavy Machinery", 365, 178, 485, 2_600_000, 1.6),
  U("DE", "Deere & Co.", "Industrials", "Farm & Heavy Machinery", 442, 121, 250, 1_400_000, 1.7),
  U("F", "Ford Motor Co.", "Consumer Cyclical", "Auto Manufacturers", 11, 44, 3900, 55_000_000, 3.0),
  U("GM", "General Motors", "Consumer Cyclical", "Auto Manufacturers", 48, 53, 1080, 14_000_000, 2.9),
  U("NKE", "Nike Inc.", "Consumer Cyclical", "Footwear", 78, 116, 1180, 10_000_000, 2.7),
  U("SBUX", "Starbucks Corp.", "Consumer Cyclical", "Restaurants", 92, 104, 1130, 9_000_000, 2.0),
  U("DIS", "Walt Disney Co.", "Communication Services", "Entertainment", 112, 203, 1810, 12_000_000, 1.3),
  U("NFLX", "Netflix Inc.", "Communication Services", "Entertainment", 890, 380, 425, 3_200_000, 1.7),
  U("T", "AT&T Inc.", "Communication Services", "Telecom", 22, 160, 7150, 35_000_000, 1.4),
  U("WMT", "Walmart Inc.", "Consumer Defensive", "Discount Stores", 92, 740, 4300, 18_000_000, 0.7),
  U("COST", "Costco Wholesale", "Consumer Defensive", "Discount Stores", 925, 410, 442, 1_800_000, 0.8),
  U("KO", "Coca-Cola Co.", "Consumer Defensive", "Beverages", 63, 271, 3880, 14_000_000, 0.7),
  U("PEP", "PepsiCo Inc.", "Consumer Defensive", "Beverages", 152, 209, 1370, 6_500_000, 1.0),
  U("CRM", "Salesforce Inc.", "Technology", "Software", 335, 322, 955, 6_000_000, 1.4),
  U("ORCL", "Oracle Corp.", "Technology", "Software", 178, 495, 1650, 9_500_000, 1.1),
  U("INTC", "Intel Corp.", "Technology", "Semiconductors", 21, 90, 4260, 75_000_000, 2.6),
  U("MU", "Micron Technology", "Technology", "Semiconductors", 105, 116, 1110, 22_000_000, 3.1),
  U("QCOM", "Qualcomm Inc.", "Technology", "Semiconductors", 165, 184, 1110, 8_500_000, 1.5),
  U("SHOP", "Shopify Inc.", "Technology", "Software", 108, 139, 1160, 8_000_000, 2.2),
  U("SQ", "Block Inc.", "Technology", "Software", 88, 54, 555, 11_000_000, 5.4),
  U("UBER", "Uber Technologies", "Technology", "Software", 72, 150, 2060, 18_000_000, 2.3),
  U("ABNB", "Airbnb Inc.", "Consumer Cyclical", "Travel Services", 138, 87, 430, 4_500_000, 4.6),
  U("RIVN", "Rivian Automotive", "Consumer Cyclical", "Auto Manufacturers", 13, 13, 900, 30_000_000, 17.3),
  U("LCID", "Lucid Group", "Consumer Cyclical", "Auto Manufacturers", 6, 7, 1400, 32_000_000, 25.1),
  U("RBLX", "Roblox Corp.", "Communication Services", "Electronic Gaming", 42, 27, 560, 10_000_000, 6.8),
  U("HOOD", "Robinhood Markets", "Financial Services", "Capital Markets", 34, 30, 760, 20_000_000, 6.1),
  U("DKNG", "DraftKings Inc.", "Consumer Cyclical", "Gambling", 41, 20, 450, 12_000_000, 7.2),
];

const INDEX_DEFS = [
  { symbol: "SPX", name: "S&P 500", base: 6050 },
  { symbol: "IXIC", name: "NASDAQ", base: 19800 },
  { symbol: "DJI", name: "Dow Jones", base: 44300 },
  { symbol: "RUT", name: "Russell 2000", base: 2280 },
  { symbol: "VIX", name: "VIX", base: 15.5 },
];

// ── Daily scenarios (what the scanner should be able to find) ────────────────

type Scenario =
  | "gap_up_momentum"
  | "gap_down_fade"
  | "breakout"
  | "vwap_reclaim"
  | "trend_down"
  | "choppy"
  | "quiet";

function scenarioFor(rng: () => number): Scenario {
  const r = rng();
  if (r < 0.08) return "gap_up_momentum";
  if (r < 0.14) return "gap_down_fade";
  if (r < 0.24) return "breakout";
  if (r < 0.32) return "vwap_reclaim";
  if (r < 0.42) return "trend_down";
  if (r < 0.72) return "choppy";
  return "quiet";
}

const SESSION_MINUTES = 390; // 9:30 → 16:00

interface DayTape {
  candles: Candle[]; // full session of 1m candles
  gapPct: number;
  scenario: Scenario;
  volumeMultiplier: number;
  prevClose: number;
}

/** Generate a full synthetic session for (symbol, day). Deterministic. */
function generateDay(entry: UniverseEntry, day: string): DayTape {
  const rng = mulberry32(hashSeed(`${entry.symbol}:${day}`));
  const scenario = scenarioFor(rng);

  const prevClose = entry.basePrice * (0.9 + rng() * 0.2);

  let gapPct = (rng() - 0.5) * 0.006;
  let drift = 0; // per-minute drift
  let volMult = 0.9 + rng() * 0.3;
  const noise = 0.0009 + rng() * 0.0009; // per-minute volatility

  switch (scenario) {
    case "gap_up_momentum":
      gapPct = 0.03 + rng() * 0.05;
      drift = 0.00035;
      volMult = 2.5 + rng() * 2.5;
      break;
    case "gap_down_fade":
      gapPct = -(0.03 + rng() * 0.04);
      drift = -0.0002;
      volMult = 2.2 + rng() * 2;
      break;
    case "breakout":
      gapPct = 0.002 + rng() * 0.01;
      drift = 0.00012; // consolidates then breaks (handled below)
      volMult = 1.8 + rng() * 1.5;
      break;
    case "vwap_reclaim":
      gapPct = -(0.005 + rng() * 0.015);
      drift = 0.00018;
      volMult = 1.6 + rng() * 1.2;
      break;
    case "trend_down":
      gapPct = -(0.002 + rng() * 0.01);
      drift = -0.00028;
      volMult = 1.7 + rng() * 1.3;
      break;
    case "choppy":
      volMult = 0.9 + rng() * 0.6;
      break;
    case "quiet":
      volMult = 0.5 + rng() * 0.4;
      break;
  }

  const open = prevClose * (1 + gapPct);
  const breakoutMinute = 45 + Math.floor(rng() * 120);
  const candles: Candle[] = [];
  let price = open;
  const avgMinuteVol = (entry.avgDailyVolume / SESSION_MINUTES) * volMult;

  for (let m = 0; m < SESSION_MINUTES; m++) {
    let minuteDrift = drift;
    if (scenario === "breakout") {
      // flat consolidation, then impulse after the breakout minute
      minuteDrift = m < breakoutMinute ? 0 : 0.0006 * Math.exp(-(m - breakoutMinute) / 60);
    }
    if (scenario === "vwap_reclaim" && m < 60) minuteDrift = -0.0002; // early flush
    if (scenario === "gap_down_fade" && m > 90) minuteDrift = 0.00015; // afternoon recovery

    const shock = (rng() - 0.5) * 2 * noise;
    const ret = minuteDrift + shock;
    const o = price;
    const c = price * (1 + ret);
    const wick = price * noise * (0.5 + rng());
    const h = Math.max(o, c) + wick;
    const l = Math.min(o, c) - wick;

    // U-shaped intraday volume with spikes on impulse bars
    const shape = 1.6 - 1.2 * Math.sin((Math.PI * m) / SESSION_MINUTES);
    const impulse = Math.abs(ret) > noise * 1.6 ? 2.2 : 1;
    const volume = Math.max(500, Math.round(avgMinuteVol * shape * impulse * (0.6 + rng() * 0.8)));

    candles.push({ time: 0, open: o, high: h, low: l, close: c, volume }); // time filled by caller
    price = c;
  }

  return { candles, gapPct, scenario, volumeMultiplier: volMult, prevClose };
}

// ── Provider ──────────────────────────────────────────────────────────────────

export class SimulatedProvider implements MarketDataProvider {
  readonly name = "simulated";
  private tapes = new Map<string, DayTape>();
  private day = "";

  private tape(entry: UniverseEntry): DayTape {
    const { date } = etParts();
    if (date !== this.day) {
      this.tapes.clear();
      this.day = date;
    }
    let t = this.tapes.get(entry.symbol);
    if (!t) {
      t = generateDay(entry, this.day);
      this.tapes.set(entry.symbol, t);
    }
    return t;
  }

  /**
   * Minutes of the synthetic session that have "elapsed". During real market
   * hours this tracks the actual clock; when the market is closed we replay
   * the session on a rolling 390-minute loop so the demo is always alive.
   */
  private elapsedMinutes(): number {
    const since = msSinceOpen();
    const mins = Math.floor(since / 60_000);
    if (mins >= 1 && mins <= SESSION_MINUTES) return mins;
    // Closed / pre-open: replay, advancing one sim-minute every 5 real seconds.
    return 30 + (Math.floor(Date.now() / 5_000) % (SESSION_MINUTES - 30));
  }

  async universe(): Promise<string[]> {
    return UNIVERSE.map((u) => u.symbol);
  }

  async snapshots(symbols: string[]): Promise<Map<string, Snapshot>> {
    const out = new Map<string, Snapshot>();
    const elapsed = this.elapsedMinutes();
    const now = Date.now();

    for (const symbol of symbols) {
      const entry = UNIVERSE.find((u) => u.symbol === symbol);
      if (!entry) continue;
      const tape = this.tape(entry);
      const visible = tape.candles.slice(0, elapsed).map((c, i) => ({
        ...c,
        time: now - (elapsed - i) * 60_000,
      }));
      if (visible.length === 0) continue;

      const lastBar = visible[visible.length - 1];
      const last = lastBar.close;
      const spread = Math.max(0.01, last * 0.0004);
      const dayVolume = visible.reduce((a, c) => a + c.volume, 0);

      let pv = 0;
      let vv = 0;
      for (const c of visible) {
        pv += ((c.high + c.low + c.close) / 3) * c.volume;
        vv += c.volume;
      }

      const meta: SymbolMeta = {
        symbol: entry.symbol,
        name: entry.name,
        sector: entry.sector,
        industry: entry.industry,
        marketCap: entry.marketCapB * 1e9,
        float: entry.floatM * 1e6,
        shortInterestPct: entry.shortInterestPct,
        avgDailyVolume: entry.avgDailyVolume,
      };

      out.set(symbol, {
        meta,
        quote: {
          symbol,
          last,
          bid: last - spread / 2,
          ask: last + spread / 2,
          bidSize: 100 + Math.round((dayVolume % 900)),
          askSize: 100 + Math.round((dayVolume % 700)),
          timestamp: now,
          source: "simulated",
        },
        dayOpen: visible[0].open,
        dayHigh: Math.max(...visible.map((c) => c.high)),
        dayLow: Math.min(...visible.map((c) => c.low)),
        prevClose: tape.prevClose,
        dayVolume,
        vwap: vv > 0 ? pv / vv : last,
        halted: false,
        candles1m: visible,
      });
    }
    return out;
  }

  async candles(symbol: string, interval: CandleInterval, limit: number): Promise<Candle[]> {
    const entry = UNIVERSE.find((u) => u.symbol === symbol);
    if (!entry) return [];

    if (interval === "1d") {
      // Deterministic daily history ending at prevClose.
      const rng = mulberry32(hashSeed(`${symbol}:daily`));
      const tape = this.tape(entry);
      const out: Candle[] = [];
      let close = tape.prevClose;
      const dayMs = 86_400_000;
      const today = Date.now();
      for (let i = 0; i < limit; i++) {
        const ret = (rng() - 0.5) * 0.04;
        const open = close / (1 + ret);
        const high = Math.max(open, close) * (1 + rng() * 0.01);
        const low = Math.min(open, close) * (1 - rng() * 0.01);
        out.unshift({
          time: today - (i + 1) * dayMs,
          open, high, low, close,
          volume: Math.round(entry.avgDailyVolume * (0.7 + rng() * 0.6)),
        });
        close = open;
      }
      return out;
    }

    const snap = (await this.snapshots([symbol])).get(symbol);
    if (!snap) return [];
    const oneMin = snap.candles1m;
    if (interval === "1m") return oneMin.slice(-limit);

    const group = interval === "5m" ? 5 : 15;
    const out: Candle[] = [];
    for (let i = 0; i < oneMin.length; i += group) {
      const chunk = oneMin.slice(i, i + group);
      out.push({
        time: chunk[0].time,
        open: chunk[0].open,
        high: Math.max(...chunk.map((c) => c.high)),
        low: Math.min(...chunk.map((c) => c.low)),
        close: chunk[chunk.length - 1].close,
        volume: chunk.reduce((a, c) => a + c.volume, 0),
      });
    }
    return out.slice(-limit);
  }

  async indexQuotes(): Promise<IndexQuote[]> {
    const { date } = etParts();
    const elapsed = this.elapsedMinutes();
    return INDEX_DEFS.map((idx) => {
      const rng = mulberry32(hashSeed(`${idx.symbol}:${date}`));
      const dayRet = (rng() - 0.45) * 0.02; // slight bullish skew
      const progress = elapsed / SESSION_MINUTES;
      const wobble = Math.sin(elapsed / 23 + rng() * 6) * 0.003;
      const changePct =
        idx.symbol === "VIX"
          ? -(dayRet * 6 + wobble * 4) * 100
          : (dayRet * progress + wobble) * 100;
      return {
        symbol: idx.symbol,
        name: idx.name,
        value: +(idx.base * (1 + changePct / 100)).toFixed(2),
        changePct: +changePct.toFixed(2),
      };
    });
  }
}
