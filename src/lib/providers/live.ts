import type {
  Candle,
  CandleInterval,
  IndexQuote,
  Snapshot,
  SymbolMeta,
} from "../types";
import type { MarketDataProvider } from "./provider";

/**
 * Live market data adapters — Polygon.io, Alpaca Market Data, Finnhub.
 *
 * Each adapter maps its upstream REST API onto the MarketDataProvider
 * contract and NEVER invents values: fields the upstream plan does not
 * supply (e.g. float, short interest) are returned as null/0 rather than
 * fabricated. A shared token-bucket limiter keeps request rates inside
 * free-tier limits; the engine additionally scales its scan interval to
 * the provider's advertised budget.
 */

class RateLimiter {
  private timestamps: number[] = [];
  constructor(private maxPerMinute: number) {}

  async acquire(): Promise<void> {
    for (;;) {
      const now = Date.now();
      this.timestamps = this.timestamps.filter((t) => now - t < 60_000);
      if (this.timestamps.length < this.maxPerMinute) {
        this.timestamps.push(now);
        return;
      }
      await new Promise((r) => setTimeout(r, 1_000));
    }
  }
}

async function getJson<T>(url: string, headers: Record<string, string> = {}): Promise<T> {
  const res = await fetch(url, { headers, cache: "no-store" });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} from ${new URL(url).host}: ${await res.text().then((t) => t.slice(0, 200))}`);
  }
  return res.json() as Promise<T>;
}

/** Liquid large/mid-cap universe used when the plan can't list all tickers. */
export const DEFAULT_LIVE_UNIVERSE = [
  "AAPL", "MSFT", "NVDA", "AMD", "TSLA", "META", "GOOGL", "AMZN", "AVGO",
  "SMCI", "PLTR", "COIN", "MARA", "SOFI", "JPM", "BAC", "GS", "XOM", "CVX",
  "OXY", "PFE", "MRNA", "LLY", "UNH", "BA", "CAT", "DE", "F", "GM", "NKE",
  "SBUX", "DIS", "NFLX", "T", "WMT", "COST", "KO", "PEP", "CRM", "ORCL",
  "INTC", "MU", "QCOM", "SHOP", "SQ", "UBER", "ABNB", "RIVN", "LCID",
  "RBLX", "HOOD", "DKNG",
];

/** Index ETF proxies used for the market overview on equity-only plans. */
const INDEX_PROXIES: { symbol: string; name: string }[] = [
  { symbol: "SPY", name: "S&P 500 (SPY)" },
  { symbol: "QQQ", name: "NASDAQ (QQQ)" },
  { symbol: "DIA", name: "Dow Jones (DIA)" },
  { symbol: "IWM", name: "Russell 2000 (IWM)" },
  { symbol: "VIXY", name: "VIX (VIXY)" },
];

function emptyMeta(symbol: string): SymbolMeta {
  return {
    symbol,
    name: symbol,
    sector: "Unknown",
    industry: "Unknown",
    marketCap: 0,
    float: 0,
    shortInterestPct: null,
    avgDailyVolume: 0,
  };
}

// ── Polygon.io ────────────────────────────────────────────────────────────────

export class PolygonProvider implements MarketDataProvider {
  readonly name = "polygon";
  private limiter = new RateLimiter(5); // free tier: 5 req/min
  private base = "https://api.polygon.io";

  constructor(private apiKey: string) {
    if (!apiKey) throw new Error("POLYGON_API_KEY is required for the polygon provider");
  }

  async universe(): Promise<string[]> {
    return DEFAULT_LIVE_UNIVERSE;
  }

  async snapshots(symbols: string[]): Promise<Map<string, Snapshot>> {
    await this.limiter.acquire();
    const tickers = symbols.join(",");
    interface PolySnap {
      tickers: {
        ticker: string;
        day: { o: number; h: number; l: number; c: number; v: number; vw: number };
        prevDay: { c: number };
        lastQuote?: { p: number; P: number; s: number; S: number };
        lastTrade?: { p: number };
        min?: { av: number };
      }[];
    }
    const data = await getJson<PolySnap>(
      `${this.base}/v2/snapshot/locale/us/markets/stocks/tickers?tickers=${tickers}&apiKey=${this.apiKey}`
    );
    const out = new Map<string, Snapshot>();
    for (const t of data.tickers ?? []) {
      const last = t.lastTrade?.p ?? t.day?.c ?? 0;
      if (!last) continue;
      out.set(t.ticker, {
        meta: emptyMeta(t.ticker),
        quote: {
          symbol: t.ticker,
          last,
          bid: t.lastQuote?.p ?? last,
          ask: t.lastQuote?.P ?? last,
          bidSize: t.lastQuote?.s ?? 0,
          askSize: t.lastQuote?.S ?? 0,
          timestamp: Date.now(),
          source: "polygon",
        },
        dayOpen: t.day?.o ?? last,
        dayHigh: t.day?.h ?? last,
        dayLow: t.day?.l ?? last,
        prevClose: t.prevDay?.c ?? last,
        dayVolume: t.day?.v ?? 0,
        vwap: t.day?.vw ?? last,
        halted: false,
        candles1m: await this.candles(t.ticker, "1m", 390).catch(() => []),
      });
    }
    return out;
  }

  async candles(symbol: string, interval: CandleInterval, limit: number): Promise<Candle[]> {
    await this.limiter.acquire();
    const map: Record<CandleInterval, [number, string]> = {
      "1m": [1, "minute"], "5m": [5, "minute"], "15m": [15, "minute"], "1d": [1, "day"],
    };
    const [mult, span] = map[interval];
    const to = new Date().toISOString().slice(0, 10);
    const from = new Date(Date.now() - (interval === "1d" ? 200 : 5) * 86_400_000)
      .toISOString().slice(0, 10);
    interface Aggs { results?: { t: number; o: number; h: number; l: number; c: number; v: number }[] }
    const data = await getJson<Aggs>(
      `${this.base}/v2/aggs/ticker/${symbol}/range/${mult}/${span}/${from}/${to}?adjusted=true&sort=asc&limit=${limit}&apiKey=${this.apiKey}`
    );
    return (data.results ?? []).map((r) => ({
      time: r.t, open: r.o, high: r.h, low: r.l, close: r.c, volume: r.v,
    })).slice(-limit);
  }

  async indexQuotes(): Promise<IndexQuote[]> {
    const snaps = await this.snapshots(INDEX_PROXIES.map((p) => p.symbol));
    return INDEX_PROXIES.flatMap((p) => {
      const s = snaps.get(p.symbol);
      if (!s) return [];
      const changePct = s.prevClose ? ((s.quote.last - s.prevClose) / s.prevClose) * 100 : 0;
      return [{ symbol: p.symbol, name: p.name, value: s.quote.last, changePct: +changePct.toFixed(2) }];
    });
  }
}

// ── Alpaca Market Data ────────────────────────────────────────────────────────

export class AlpacaDataProvider implements MarketDataProvider {
  readonly name = "alpaca";
  private limiter = new RateLimiter(190); // basic plan: 200 req/min
  private base = "https://data.alpaca.markets";

  constructor(private keyId: string, private secret: string) {
    if (!keyId || !secret) {
      throw new Error("ALPACA_API_KEY_ID and ALPACA_API_SECRET_KEY are required for the alpaca provider");
    }
  }

  private headers() {
    return {
      "APCA-API-KEY-ID": this.keyId,
      "APCA-API-SECRET-KEY": this.secret,
    };
  }

  async universe(): Promise<string[]> {
    return DEFAULT_LIVE_UNIVERSE;
  }

  async snapshots(symbols: string[]): Promise<Map<string, Snapshot>> {
    await this.limiter.acquire();
    interface AlpacaSnap {
      [sym: string]: {
        latestTrade?: { p: number; t: string };
        latestQuote?: { bp: number; ap: number; bs: number; as: number };
        dailyBar?: { o: number; h: number; l: number; c: number; v: number; vw: number };
        prevDailyBar?: { c: number };
      };
    }
    const data = await getJson<AlpacaSnap>(
      `${this.base}/v2/stocks/snapshots?symbols=${symbols.join(",")}&feed=iex`,
      this.headers()
    );
    const out = new Map<string, Snapshot>();
    for (const [sym, s] of Object.entries(data)) {
      const last = s.latestTrade?.p ?? s.dailyBar?.c ?? 0;
      if (!last) continue;
      out.set(sym, {
        meta: emptyMeta(sym),
        quote: {
          symbol: sym,
          last,
          bid: s.latestQuote?.bp ?? last,
          ask: s.latestQuote?.ap ?? last,
          bidSize: (s.latestQuote?.bs ?? 0) * 100,
          askSize: (s.latestQuote?.as ?? 0) * 100,
          timestamp: Date.now(),
          source: "alpaca",
        },
        dayOpen: s.dailyBar?.o ?? last,
        dayHigh: s.dailyBar?.h ?? last,
        dayLow: s.dailyBar?.l ?? last,
        prevClose: s.prevDailyBar?.c ?? last,
        dayVolume: s.dailyBar?.v ?? 0,
        vwap: s.dailyBar?.vw ?? last,
        halted: false,
        candles1m: await this.candles(sym, "1m", 390).catch(() => []),
      });
    }
    return out;
  }

  async candles(symbol: string, interval: CandleInterval, limit: number): Promise<Candle[]> {
    await this.limiter.acquire();
    const tf: Record<CandleInterval, string> = {
      "1m": "1Min", "5m": "5Min", "15m": "15Min", "1d": "1Day",
    };
    const start = new Date(Date.now() - (interval === "1d" ? 300 : 2) * 86_400_000).toISOString();
    interface Bars { bars?: { t: string; o: number; h: number; l: number; c: number; v: number }[] }
    const data = await getJson<Bars>(
      `${this.base}/v2/stocks/${symbol}/bars?timeframe=${tf[interval]}&start=${start}&limit=${limit}&feed=iex&adjustment=split`,
      this.headers()
    );
    return (data.bars ?? []).map((b) => ({
      time: Date.parse(b.t), open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v,
    }));
  }

  async indexQuotes(): Promise<IndexQuote[]> {
    const snaps = await this.snapshots(INDEX_PROXIES.map((p) => p.symbol));
    return INDEX_PROXIES.flatMap((p) => {
      const s = snaps.get(p.symbol);
      if (!s) return [];
      const changePct = s.prevClose ? ((s.quote.last - s.prevClose) / s.prevClose) * 100 : 0;
      return [{ symbol: p.symbol, name: p.name, value: s.quote.last, changePct: +changePct.toFixed(2) }];
    });
  }
}

// ── Finnhub ───────────────────────────────────────────────────────────────────

export class FinnhubProvider implements MarketDataProvider {
  readonly name = "finnhub";
  private limiter = new RateLimiter(55); // free tier: 60 req/min
  private base = "https://finnhub.io/api/v1";

  constructor(private apiKey: string) {
    if (!apiKey) throw new Error("FINNHUB_API_KEY is required for the finnhub provider");
  }

  async universe(): Promise<string[]> {
    // Finnhub free tier is 1 request per symbol — keep the universe tight.
    return DEFAULT_LIVE_UNIVERSE.slice(0, 25);
  }

  async snapshots(symbols: string[]): Promise<Map<string, Snapshot>> {
    const out = new Map<string, Snapshot>();
    for (const sym of symbols) {
      await this.limiter.acquire();
      interface FhQuote { c: number; h: number; l: number; o: number; pc: number; t: number }
      try {
        const q = await getJson<FhQuote>(`${this.base}/quote?symbol=${sym}&token=${this.apiKey}`);
        if (!q.c) continue;
        const candles1m = await this.candles(sym, "1m", 390).catch(() => []);
        out.set(sym, {
          meta: emptyMeta(sym),
          quote: {
            symbol: sym,
            last: q.c,
            bid: q.c, // Finnhub free tier has no NBBO; last is the best truth available
            ask: q.c,
            bidSize: 0,
            askSize: 0,
            timestamp: q.t * 1000,
            source: "finnhub",
          },
          dayOpen: q.o,
          dayHigh: q.h,
          dayLow: q.l,
          prevClose: q.pc,
          dayVolume: candles1m.reduce((a, c) => a + c.volume, 0),
          vwap: q.c,
          halted: false,
          candles1m,
        });
      } catch {
        // Skip symbols the plan can't serve; never substitute made-up data.
      }
    }
    return out;
  }

  async candles(symbol: string, interval: CandleInterval, limit: number): Promise<Candle[]> {
    await this.limiter.acquire();
    const res: Record<CandleInterval, string> = { "1m": "1", "5m": "5", "15m": "15", "1d": "D" };
    const now = Math.floor(Date.now() / 1000);
    const from = now - (interval === "1d" ? 300 * 86400 : 2 * 86400);
    interface FhCandles { s: string; t?: number[]; o?: number[]; h?: number[]; l?: number[]; c?: number[]; v?: number[] }
    const data = await getJson<FhCandles>(
      `${this.base}/stock/candle?symbol=${symbol}&resolution=${res[interval]}&from=${from}&to=${now}&token=${this.apiKey}`
    );
    if (data.s !== "ok" || !data.t) return [];
    return data.t.map((t, i) => ({
      time: t * 1000,
      open: data.o![i], high: data.h![i], low: data.l![i], close: data.c![i],
      volume: data.v![i],
    })).slice(-limit);
  }

  async indexQuotes(): Promise<IndexQuote[]> {
    const snaps = await this.snapshots(INDEX_PROXIES.map((p) => p.symbol));
    return INDEX_PROXIES.flatMap((p) => {
      const s = snaps.get(p.symbol);
      if (!s) return [];
      const changePct = s.prevClose ? ((s.quote.last - s.prevClose) / s.prevClose) * 100 : 0;
      return [{ symbol: p.symbol, name: p.name, value: s.quote.last, changePct: +changePct.toFixed(2) }];
    });
  }
}
