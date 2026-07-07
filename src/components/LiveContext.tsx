"use client";

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type {
  AccountState,
  AppNotification,
  EngineStatus,
  MarketOverview,
  NewsAnalysis,
  Opportunity,
  Order,
  Position,
} from "@/lib/types";

export interface ScannerRow {
  symbol: string;
  rank: number;
  price: number;
  changePct: number;
  relVol: number;
  signals: { type: string; direction: string; strength: number; description: string }[];
}

interface LiveState {
  status: EngineStatus | null;
  overview: MarketOverview | null;
  opportunities: Opportunity[];
  scanner: ScannerRow[];
  positions: Position[];
  orders: Order[];
  account: AccountState | null;
  notifications: AppNotification[];
  news: NewsAnalysis[];
  connected: boolean;
}

const LiveContext = createContext<LiveState>({
  status: null,
  overview: null,
  opportunities: [],
  scanner: [],
  positions: [],
  orders: [],
  account: null,
  notifications: [],
  news: [],
  connected: false,
});

export function useLive(): LiveState {
  return useContext(LiveContext);
}

/**
 * Subscribes to the engine's SSE stream and keeps a live snapshot of platform
 * state for every page. Falls back to REST bootstrap on mount so pages render
 * data immediately, then updates in place as events arrive.
 */
export function LiveProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<LiveState>({
    status: null,
    overview: null,
    opportunities: [],
    scanner: [],
    positions: [],
    orders: [],
    account: null,
    notifications: [],
    news: [],
    connected: false,
  });
  const esRef = useRef<EventSource | null>(null);

  useEffect(() => {
    // REST bootstrap.
    const load = async <T,>(url: string): Promise<T | null> =>
      fetch(url).then((r) => (r.ok ? (r.json() as Promise<T>) : null)).catch(() => null);

    void (async () => {
      const [status, overview, opportunities, scanner, positions, orders, account, notifications, news] =
        await Promise.all([
          load<EngineStatus>("/api/status"),
          load<MarketOverview>("/api/overview"),
          load<Opportunity[]>("/api/opportunities"),
          load<ScannerRow[]>("/api/scanner"),
          load<Position[]>("/api/positions"),
          load<Order[]>("/api/orders"),
          load<AccountState>("/api/account"),
          load<AppNotification[]>("/api/notifications"),
          load<NewsAnalysis[]>("/api/news"),
        ]);
      setState((s) => ({
        ...s,
        status: status ?? s.status,
        overview: overview ?? s.overview,
        opportunities: opportunities ?? s.opportunities,
        scanner: scanner ?? s.scanner,
        positions: positions ?? s.positions,
        orders: orders ?? s.orders,
        account: account ?? s.account,
        notifications: notifications ?? s.notifications,
        news: news ?? s.news,
      }));
    })();

    // SSE live updates.
    const es = new EventSource("/api/stream");
    esRef.current = es;
    es.onopen = () => setState((s) => ({ ...s, connected: true }));
    es.onerror = () => setState((s) => ({ ...s, connected: false }));

    const on = <T,>(event: string, apply: (s: LiveState, payload: T) => Partial<LiveState>) => {
      es.addEventListener(event, (e) => {
        try {
          const payload = JSON.parse((e as MessageEvent).data) as T;
          setState((s) => ({ ...s, ...apply(s, payload) }));
        } catch {
          // Ignore malformed frames.
        }
      });
    };

    on<EngineStatus>("status", (_s, p) => ({ status: p }));
    on<MarketOverview>("overview", (_s, p) => ({ overview: p }));
    on<Opportunity[]>("opportunities", (_s, p) => ({ opportunities: p }));
    on<ScannerRow[]>("scanner", (_s, p) => ({ scanner: p }));
    on<Position[]>("positions", (_s, p) => ({ positions: p }));
    on<Order[]>("orders", (s, p) => {
      // open orders replace pending entries; keep history rows
      const openIds = new Set(p.map((o) => o.id));
      const history = s.orders.filter((o) => !openIds.has(o.id) && o.status !== "pending");
      return { orders: [...p, ...history].slice(0, 200) };
    });
    on<AccountState>("account", (_s, p) => ({ account: p }));
    on<NewsAnalysis[]>("news", (_s, p) => ({ news: p }));
    on<AppNotification>("notification", (s, p) => ({
      notifications: [p, ...s.notifications].slice(0, 100),
    }));

    return () => {
      es.close();
      esRef.current = null;
    };
  }, []);

  return <LiveContext.Provider value={state}>{children}</LiveContext.Provider>;
}
