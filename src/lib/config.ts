import type { DataSource, ScannerFilters, UserSettings } from "./types";

/**
 * Platform configuration and hard safety constants.
 *
 * SAFETY: this platform is paper-trading only. The values below are
 * compile-time constants — there is no configuration path to a live broker.
 */

/** The only broker endpoint this application will ever talk to. */
export const ALPACA_PAPER_BASE_URL = "https://paper-api.alpaca.markets";

/** Hosts that must never be contacted. Checked defensively at runtime. */
export const FORBIDDEN_BROKER_HOSTS = ["api.alpaca.markets"];

export const DEFAULT_SCAN_INTERVAL_MS = 10_000; // 5–15s band per spec
export const MIN_SCAN_INTERVAL_MS = 5_000;
export const MAX_SCAN_INTERVAL_MS = 15_000;

export const DEFAULT_FILTERS: ScannerFilters = {
  minPrice: 5,
  minAvgDailyVolume: 500_000,
  minRelativeVolume: 2,
  maxSpreadPct: 0.5,
};

export const DEFAULT_SETTINGS: UserSettings = {
  risk: {
    accountSize: 100_000,
    riskPerTradePct: 1,
    maxDailyLossPct: 2,
    maxTradesPerDay: 3,
    maxOpenPositions: 2,
  },
  filters: DEFAULT_FILTERS,
  minConfidence: 75,
  autoTrade: true,
  notifications: {
    setups: true,
    news: true,
    fills: true,
    stops: true,
    targets: true,
    riskAlerts: true,
  },
  theme: "dark",
  timeZone: "America/New_York",
};

export function configuredDataSource(): DataSource {
  const v = (process.env.MARKET_DATA_PROVIDER ?? "simulated").toLowerCase();
  if (v === "polygon" || v === "alpaca" || v === "finnhub") return v;
  return "simulated";
}

export function configuredBroker(): "simulated" | "alpaca_paper" {
  const v = (process.env.BROKER ?? "simulated").toLowerCase();
  return v === "alpaca_paper" ? "alpaca_paper" : "simulated";
}

export function dataDir(): string {
  return process.env.DATA_DIR || "./data";
}
