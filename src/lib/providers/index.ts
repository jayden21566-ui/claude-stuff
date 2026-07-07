import { configuredDataSource } from "../config";
import type { MarketDataProvider } from "./provider";
import { SimulatedProvider } from "./simulated";
import { AlpacaDataProvider, FinnhubProvider, PolygonProvider } from "./live";

export type { MarketDataProvider } from "./provider";

/**
 * Provider factory. Falls back to the clearly-labeled simulated feed when a
 * live provider is requested but its credentials are missing — the engine
 * status and dashboard banner always show which source is actually active.
 */
export function createProvider(): MarketDataProvider {
  const source = configuredDataSource();
  try {
    switch (source) {
      case "polygon":
        return new PolygonProvider(process.env.POLYGON_API_KEY ?? "");
      case "alpaca":
        return new AlpacaDataProvider(
          process.env.ALPACA_API_KEY_ID ?? "",
          process.env.ALPACA_API_SECRET_KEY ?? ""
        );
      case "finnhub":
        return new FinnhubProvider(process.env.FINNHUB_API_KEY ?? "");
      default:
        return new SimulatedProvider();
    }
  } catch (err) {
    console.warn(
      `[providers] ${source} unavailable (${(err as Error).message}); using simulated demo feed`
    );
    return new SimulatedProvider();
  }
}
