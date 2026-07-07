import { mkdirSync, readFileSync, writeFileSync, existsSync, renameSync } from "node:fs";
import { join } from "node:path";
import { dataDir, DEFAULT_SETTINGS } from "./config";
import type {
  AppNotification,
  ClosedTrade,
  EodReview,
  JournalEntry,
  Order,
  UserSettings,
} from "./types";

/**
 * Persistence layer.
 *
 * Default implementation is an atomic JSON file store so the platform runs
 * with zero infrastructure. The same `Store` interface maps 1:1 onto the
 * PostgreSQL schema in db/schema.sql for production deployments.
 */

interface StoreShape {
  settings: UserSettings;
  watchlist: { symbol: string; pinned: boolean; addedAt: number }[];
  orders: Order[];
  closedTrades: ClosedTrade[];
  journal: JournalEntry[];
  notifications: AppNotification[];
  eodReviews: EodReview[];
}

const EMPTY: StoreShape = {
  settings: DEFAULT_SETTINGS,
  watchlist: [
    { symbol: "AAPL", pinned: true, addedAt: 0 },
    { symbol: "NVDA", pinned: true, addedAt: 0 },
    { symbol: "TSLA", pinned: false, addedAt: 0 },
    { symbol: "AMD", pinned: false, addedAt: 0 },
    { symbol: "MSFT", pinned: false, addedAt: 0 },
  ],
  orders: [],
  closedTrades: [],
  journal: [],
  notifications: [],
  eodReviews: [],
};

export class FileStore {
  private state: StoreShape;
  private path: string;
  private writeTimer: NodeJS.Timeout | null = null;

  constructor() {
    const dir = dataDir();
    mkdirSync(dir, { recursive: true });
    this.path = join(dir, "store.json");
    this.state = this.load();
  }

  private load(): StoreShape {
    if (!existsSync(this.path)) return structuredClone(EMPTY);
    try {
      const raw = JSON.parse(readFileSync(this.path, "utf8"));
      return { ...structuredClone(EMPTY), ...raw };
    } catch {
      return structuredClone(EMPTY);
    }
  }

  /** Debounced atomic write (temp file + rename). */
  private persist(): void {
    if (this.writeTimer) return;
    this.writeTimer = setTimeout(() => {
      this.writeTimer = null;
      try {
        const tmp = `${this.path}.tmp`;
        writeFileSync(tmp, JSON.stringify(this.state, null, 2));
        renameSync(tmp, this.path);
      } catch (err) {
        console.error("[store] persist failed:", err);
      }
    }, 200);
  }

  // ── Settings ──
  getSettings(): UserSettings {
    return this.state.settings;
  }
  updateSettings(patch: Partial<UserSettings>): UserSettings {
    this.state.settings = {
      ...this.state.settings,
      ...patch,
      risk: { ...this.state.settings.risk, ...(patch.risk ?? {}) },
      filters: { ...this.state.settings.filters, ...(patch.filters ?? {}) },
      notifications: {
        ...this.state.settings.notifications,
        ...(patch.notifications ?? {}),
      },
    };
    this.persist();
    return this.state.settings;
  }

  // ── Watchlist ──
  getWatchlist() {
    return this.state.watchlist;
  }
  addToWatchlist(symbol: string) {
    const sym = symbol.toUpperCase();
    if (!this.state.watchlist.some((w) => w.symbol === sym)) {
      this.state.watchlist.push({ symbol: sym, pinned: false, addedAt: Date.now() });
      this.persist();
    }
    return this.state.watchlist;
  }
  removeFromWatchlist(symbol: string) {
    this.state.watchlist = this.state.watchlist.filter((w) => w.symbol !== symbol.toUpperCase());
    this.persist();
    return this.state.watchlist;
  }
  togglePin(symbol: string) {
    const item = this.state.watchlist.find((w) => w.symbol === symbol.toUpperCase());
    if (item) {
      item.pinned = !item.pinned;
      this.persist();
    }
    return this.state.watchlist;
  }

  // ── Orders ──
  getOrders(): Order[] {
    return this.state.orders;
  }
  saveOrder(order: Order): void {
    const i = this.state.orders.findIndex((o) => o.id === order.id);
    if (i >= 0) this.state.orders[i] = order;
    else this.state.orders.push(order);
    this.persist();
  }

  // ── Closed trades ──
  getClosedTrades(): ClosedTrade[] {
    return this.state.closedTrades;
  }
  saveClosedTrade(trade: ClosedTrade): void {
    this.state.closedTrades.push(trade);
    this.persist();
  }

  // ── Journal ──
  getJournal(): JournalEntry[] {
    return this.state.journal;
  }
  saveJournalEntry(entry: JournalEntry): void {
    const i = this.state.journal.findIndex((j) => j.id === entry.id);
    if (i >= 0) this.state.journal[i] = entry;
    else this.state.journal.push(entry);
    this.persist();
  }
  updateJournalNotes(id: string, notes: string): JournalEntry | null {
    const entry = this.state.journal.find((j) => j.id === id);
    if (!entry) return null;
    entry.userNotes = notes;
    this.persist();
    return entry;
  }

  // ── Notifications ──
  getNotifications(limit = 100): AppNotification[] {
    return this.state.notifications.slice(-limit).reverse();
  }
  saveNotification(n: AppNotification): void {
    this.state.notifications.push(n);
    if (this.state.notifications.length > 500) {
      this.state.notifications = this.state.notifications.slice(-500);
    }
    this.persist();
  }
  markNotificationsRead(): void {
    for (const n of this.state.notifications) n.read = true;
    this.persist();
  }

  // ── EOD reviews ──
  getEodReviews(): EodReview[] {
    return this.state.eodReviews;
  }
  saveEodReview(review: EodReview): void {
    const i = this.state.eodReviews.findIndex((r) => r.date === review.date);
    if (i >= 0) this.state.eodReviews[i] = review;
    else this.state.eodReviews.push(review);
    this.persist();
  }
}

const globalStore = globalThis as unknown as { __fileStore?: FileStore };
export function getStore(): FileStore {
  if (!globalStore.__fileStore) globalStore.__fileStore = new FileStore();
  return globalStore.__fileStore;
}
