import type { Candle, CandleInterval, IndexQuote, Snapshot } from "../types";

/**
 * Market Data Service contract.
 *
 * Implementations must return only genuine data from their upstream API —
 * or, for the simulated provider, data explicitly tagged `source:"simulated"`
 * that the UI labels as demo output. Fabricating values while claiming a
 * live source is forbidden (see Safety Rules).
 */
export interface MarketDataProvider {
  readonly name: string;

  /** Symbols this provider can serve snapshots for (the scan universe). */
  universe(): Promise<string[]>;

  /** Real-time snapshots for a batch of symbols. Missing symbols are omitted. */
  snapshots(symbols: string[]): Promise<Map<string, Snapshot>>;

  /** Historical/intraday candles, oldest first. */
  candles(symbol: string, interval: CandleInterval, limit: number): Promise<Candle[]>;

  /** Broad-market index quotes (S&P 500, NASDAQ, Dow, Russell 2000, VIX). */
  indexQuotes(): Promise<IndexQuote[]>;
}
