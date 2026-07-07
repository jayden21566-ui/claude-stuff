import { ALPACA_PAPER_BASE_URL, FORBIDDEN_BROKER_HOSTS } from "./config";
import type {
  AccountState,
  Order,
  OrderSide,
  OrderType,
  Position,
  Quote,
} from "./types";

/**
 * Paper Trading Service.
 *
 * SAFETY: every implementation in this file is paper-only by construction.
 * - SimulatedBroker keeps a fully in-memory simulated account.
 * - AlpacaPaperBroker is hard-locked to https://paper-api.alpaca.markets and
 *   throws if anything ever points it at a different host. There is no code
 *   path in this application that can reach a live brokerage endpoint.
 */

export interface SubmitOrderParams {
  symbol: string;
  side: OrderSide;
  type: OrderType;
  qty: number;
  limitPrice?: number;
  stopPrice?: number;
  opportunityId?: string;
  note?: string;
  // metadata used to open the tracked position on fill
  direction?: "long" | "short";
  stopLoss?: number;
  takeProfit?: number;
  confidence?: number;
}

export interface Broker {
  readonly kind: "simulated" | "alpaca_paper";
  account(): Promise<AccountState>;
  positions(): Promise<Position[]>;
  openOrders(): Promise<Order[]>;
  submitOrder(params: SubmitOrderParams): Promise<Order>;
  cancelOrder(id: string): Promise<Order | null>;
  replaceOrder(id: string, patch: { qty?: number; limitPrice?: number; stopPrice?: number }): Promise<Order | null>;
  /** Close a tracked position at market. Returns the exit order. */
  closePosition(positionId: string, reason: string): Promise<Order | null>;
  /** Feed fresh quotes so the simulator can fill orders / mark positions. */
  onQuotes(quotes: Map<string, Quote>): Promise<FillEvent[]>;
  /** Roll daily counters at the start of a new trading day. */
  startNewDay(): void;
}

export interface FillEvent {
  order: Order;
  position: Position | null; // position opened/affected by the fill
  closed: {
    position: Position;
    exitPrice: number;
    pnl: number;
    reason: "stop_loss" | "take_profit" | "manual" | "eod_close";
  } | null;
}

let seq = 0;
const nextId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(seq++ % 1e6).toString(36)}`;

// ── Simulated broker ──────────────────────────────────────────────────────────

export class SimulatedBroker implements Broker {
  readonly kind = "simulated" as const;

  private cash: number;
  private startOfDayEquity: number;
  private realizedToday = 0;
  private tradesToday = 0;
  private orders: Order[] = [];
  private posns: Position[] = [];
  private lastQuotes = new Map<string, Quote>();
  private pendingClose = new Map<string, { positionId: string; reason: FillEvent["closed"] extends null ? never : NonNullable<FillEvent["closed"]>["reason"] }>();

  constructor(initialEquity: number) {
    this.cash = initialEquity;
    this.startOfDayEquity = initialEquity;
  }

  startNewDay(): void {
    this.startOfDayEquity = this.equityNow();
    this.realizedToday = 0;
    this.tradesToday = 0;
  }

  private equityNow(): number {
    const unrealized = this.posns.reduce((a, p) => a + p.unrealizedPnl, 0);
    const positionValue = this.posns.reduce(
      (a, p) => a + (p.direction === "long" ? p.qty * p.entryPrice : 0),
      0
    );
    return this.cash + positionValue + unrealized;
  }

  async account(): Promise<AccountState> {
    const unrealized = this.posns.reduce((a, p) => a + p.unrealizedPnl, 0);
    return {
      equity: +this.equityNow().toFixed(2),
      cash: +this.cash.toFixed(2),
      buyingPower: +Math.max(0, this.cash * 2).toFixed(2), // 2x intraday margin, standard for pattern day traders
      startOfDayEquity: +this.startOfDayEquity.toFixed(2),
      realizedPnlToday: +this.realizedToday.toFixed(2),
      unrealizedPnl: +unrealized.toFixed(2),
      tradesToday: this.tradesToday,
      paper: true,
    };
  }

  async positions(): Promise<Position[]> {
    return this.posns;
  }

  async openOrders(): Promise<Order[]> {
    return this.orders.filter((o) => o.status === "pending");
  }

  async submitOrder(p: SubmitOrderParams): Promise<Order> {
    const order: Order = {
      id: nextId("ord"),
      symbol: p.symbol,
      side: p.side,
      type: p.type,
      qty: p.qty,
      limitPrice: p.limitPrice ?? null,
      stopPrice: p.stopPrice ?? null,
      status: "pending",
      filledPrice: null,
      filledAt: null,
      createdAt: Date.now(),
      cancelledAt: null,
      opportunityId: p.opportunityId ?? null,
      note: p.note ?? null,
      paper: true,
    };
    // Stash position metadata on the order for use at fill time.
    (order as Order & { __meta?: SubmitOrderParams }).__meta = p;
    this.orders.push(order);
    return order;
  }

  async cancelOrder(id: string): Promise<Order | null> {
    const order = this.orders.find((o) => o.id === id && o.status === "pending");
    if (!order) return null;
    order.status = "cancelled";
    order.cancelledAt = Date.now();
    return order;
  }

  async replaceOrder(
    id: string,
    patch: { qty?: number; limitPrice?: number; stopPrice?: number }
  ): Promise<Order | null> {
    const order = this.orders.find((o) => o.id === id && o.status === "pending");
    if (!order) return null;
    if (patch.qty !== undefined) order.qty = patch.qty;
    if (patch.limitPrice !== undefined) order.limitPrice = patch.limitPrice;
    if (patch.stopPrice !== undefined) order.stopPrice = patch.stopPrice;
    return order;
  }

  async closePosition(positionId: string, reason: string): Promise<Order | null> {
    const pos = this.posns.find((p) => p.id === positionId);
    if (!pos) return null;
    const exitReason = (["stop_loss", "take_profit", "manual", "eod_close"].includes(reason)
      ? reason
      : "manual") as NonNullable<FillEvent["closed"]>["reason"];
    const order = await this.submitOrder({
      symbol: pos.symbol,
      side: pos.direction === "long" ? "sell" : "buy",
      type: "market",
      qty: pos.qty,
      note: `close:${exitReason}:${positionId}`,
    });
    return order;
  }

  /** Marketable price for a fill, with a half-spread of slippage baked in. */
  private fillPrice(quote: Quote, side: OrderSide): number {
    return side === "buy" ? quote.ask : quote.bid;
  }

  private shouldFill(order: Order, quote: Quote): number | null {
    const buy = order.side === "buy";
    switch (order.type) {
      case "market":
        return this.fillPrice(quote, order.side);
      case "limit": {
        const lp = order.limitPrice!;
        if (buy && quote.ask <= lp) return Math.min(lp, quote.ask);
        if (!buy && quote.bid >= lp) return Math.max(lp, quote.bid);
        return null;
      }
      case "stop": {
        const sp = order.stopPrice!;
        if (buy && quote.last >= sp) return this.fillPrice(quote, order.side);
        if (!buy && quote.last <= sp) return this.fillPrice(quote, order.side);
        return null;
      }
      case "stop_limit": {
        const sp = order.stopPrice!;
        const lp = order.limitPrice!;
        const triggered = buy ? quote.last >= sp : quote.last <= sp;
        if (!triggered) return null;
        if (buy && quote.ask <= lp) return quote.ask;
        if (!buy && quote.bid >= lp) return quote.bid;
        return null;
      }
    }
  }

  async onQuotes(quotes: Map<string, Quote>): Promise<FillEvent[]> {
    for (const [sym, q] of quotes) this.lastQuotes.set(sym, q);
    const events: FillEvent[] = [];

    // 1. Try to fill pending orders.
    for (const order of this.orders.filter((o) => o.status === "pending")) {
      const quote = this.lastQuotes.get(order.symbol);
      if (!quote) continue;
      const px = this.shouldFill(order, quote);
      if (px === null) continue;

      order.status = "filled";
      order.filledPrice = +px.toFixed(2);
      order.filledAt = Date.now();

      const meta = (order as Order & { __meta?: SubmitOrderParams }).__meta;
      const closeTag = order.note?.startsWith("close:") ? order.note.split(":") : null;

      if (closeTag) {
        // Exit order: close the tracked position.
        const positionId = closeTag[2];
        const reason = closeTag[1] as NonNullable<FillEvent["closed"]>["reason"];
        const idx = this.posns.findIndex((p) => p.id === positionId);
        if (idx >= 0) {
          const pos = this.posns[idx];
          const pnl =
            pos.direction === "long"
              ? (px - pos.entryPrice) * pos.qty
              : (pos.entryPrice - px) * pos.qty;
          if (pos.direction === "long") this.cash += px * pos.qty;
          else this.cash += pos.entryPrice * pos.qty + pnl; // release short reserve + P/L
          this.realizedToday += pnl;
          this.posns.splice(idx, 1);
          events.push({
            order,
            position: null,
            closed: { position: pos, exitPrice: +px.toFixed(2), pnl: +pnl.toFixed(2), reason },
          });
          continue;
        }
      }

      // Entry order: open a tracked position.
      const direction = meta?.direction ?? (order.side === "buy" ? "long" : "short");
      const cost = px * order.qty;
      if (direction === "long") this.cash -= cost;
      else this.cash -= cost; // reserve cash against the short
      this.tradesToday += 1;

      const position: Position = {
        id: nextId("pos"),
        symbol: order.symbol,
        direction,
        qty: order.qty,
        entryPrice: +px.toFixed(2),
        stopLoss: meta?.stopLoss ?? 0,
        takeProfit: meta?.takeProfit ?? 0,
        openedAt: Date.now(),
        opportunityId: order.opportunityId,
        confidence: meta?.confidence ?? 0,
        currentPrice: +px.toFixed(2),
        unrealizedPnl: 0,
        unrealizedPnlPct: 0,
        riskLevel: "low",
        paper: true,
      };
      this.posns.push(position);
      events.push({ order, position, closed: null });
    }

    // 2. Mark open positions to market.
    for (const pos of this.posns) {
      const quote = this.lastQuotes.get(pos.symbol);
      if (!quote) continue;
      const px = pos.direction === "long" ? quote.bid : quote.ask;
      pos.currentPrice = +px.toFixed(2);
      pos.unrealizedPnl = +(
        (pos.direction === "long" ? px - pos.entryPrice : pos.entryPrice - px) * pos.qty
      ).toFixed(2);
      pos.unrealizedPnlPct = +(
        ((pos.direction === "long" ? px - pos.entryPrice : pos.entryPrice - px) /
          pos.entryPrice) * 100
      ).toFixed(2);
      const risk = Math.abs(pos.entryPrice - pos.stopLoss);
      const adverse =
        pos.direction === "long" ? pos.entryPrice - px : px - pos.entryPrice;
      pos.riskLevel =
        risk <= 0 ? "low" : adverse > risk * 0.66 ? "high" : adverse > risk * 0.33 ? "elevated" : "low";
    }

    return events;
  }
}

// ── Alpaca paper broker ───────────────────────────────────────────────────────

export class AlpacaPaperBroker implements Broker {
  readonly kind = "alpaca_paper" as const;
  private base: string;
  private meta = new Map<string, SubmitOrderParams>(); // orderId → plan metadata
  private tracked = new Map<string, Position>(); // symbol → tracked position overlay
  private dayTrades = 0;
  private sodEquity: number | null = null;
  private realizedToday = 0;

  constructor(private keyId: string, private secret: string, baseUrl: string = ALPACA_PAPER_BASE_URL) {
    if (!keyId || !secret) {
      throw new Error("Alpaca paper broker requires ALPACA_API_KEY_ID and ALPACA_API_SECRET_KEY");
    }
    const host = new URL(baseUrl).host;
    if (baseUrl !== ALPACA_PAPER_BASE_URL || FORBIDDEN_BROKER_HOSTS.includes(host)) {
      throw new Error(
        `SAFETY VIOLATION: broker endpoint must be ${ALPACA_PAPER_BASE_URL} (paper trading only). Refusing "${baseUrl}".`
      );
    }
    this.base = `${ALPACA_PAPER_BASE_URL}/v2`;
  }

  private async req<T>(path: string, init: RequestInit = {}): Promise<T> {
    const url = `${this.base}${path}`;
    // Defense in depth: re-verify the host on every single request.
    if (new URL(url).host !== new URL(ALPACA_PAPER_BASE_URL).host) {
      throw new Error("SAFETY VIOLATION: refusing non-paper endpoint");
    }
    const res = await fetch(url, {
      ...init,
      headers: {
        "APCA-API-KEY-ID": this.keyId,
        "APCA-API-SECRET-KEY": this.secret,
        "Content-Type": "application/json",
        ...(init.headers ?? {}),
      },
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`Alpaca ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return res.status === 204 ? (undefined as T) : (res.json() as Promise<T>);
  }

  startNewDay(): void {
    this.sodEquity = null;
    this.dayTrades = 0;
    this.realizedToday = 0;
  }

  async account(): Promise<AccountState> {
    interface A { equity: string; cash: string; buying_power: string; last_equity: string }
    const a = await this.req<A>("/account");
    const equity = parseFloat(a.equity);
    if (this.sodEquity === null) this.sodEquity = parseFloat(a.last_equity) || equity;
    const positions = await this.positions();
    const unrealized = positions.reduce((x, p) => x + p.unrealizedPnl, 0);
    return {
      equity,
      cash: parseFloat(a.cash),
      buyingPower: parseFloat(a.buying_power),
      startOfDayEquity: this.sodEquity,
      realizedPnlToday: +this.realizedToday.toFixed(2),
      unrealizedPnl: +unrealized.toFixed(2),
      tradesToday: this.dayTrades,
      paper: true,
    };
  }

  async positions(): Promise<Position[]> {
    interface P {
      symbol: string; qty: string; side: "long" | "short";
      avg_entry_price: string; current_price: string;
      unrealized_pl: string; unrealized_plpc: string;
    }
    const rows = await this.req<P[]>("/positions");
    return rows.map((r) => {
      const overlay = this.tracked.get(r.symbol);
      const entry = parseFloat(r.avg_entry_price);
      const current = parseFloat(r.current_price);
      const stop = overlay?.stopLoss ?? 0;
      const risk = Math.abs(entry - stop);
      const adverse = r.side === "long" ? entry - current : current - entry;
      return {
        id: overlay?.id ?? `alp-${r.symbol}`,
        symbol: r.symbol,
        direction: r.side,
        qty: Math.abs(parseFloat(r.qty)),
        entryPrice: entry,
        stopLoss: stop,
        takeProfit: overlay?.takeProfit ?? 0,
        openedAt: overlay?.openedAt ?? Date.now(),
        opportunityId: overlay?.opportunityId ?? null,
        confidence: overlay?.confidence ?? 0,
        currentPrice: current,
        unrealizedPnl: parseFloat(r.unrealized_pl),
        unrealizedPnlPct: parseFloat(r.unrealized_plpc) * 100,
        riskLevel:
          risk <= 0 ? "low" : adverse > risk * 0.66 ? "high" : adverse > risk * 0.33 ? "elevated" : "low",
        paper: true,
      } satisfies Position;
    });
  }

  async openOrders(): Promise<Order[]> {
    interface O {
      id: string; symbol: string; side: OrderSide; type: string; qty: string;
      limit_price: string | null; stop_price: string | null; status: string;
      filled_avg_price: string | null; filled_at: string | null;
      created_at: string; canceled_at: string | null;
    }
    const rows = await this.req<O[]>("/orders?status=open&limit=100");
    return rows.map((r) => this.mapOrder(r));
  }

  private mapOrder(r: {
    id: string; symbol: string; side: OrderSide; type: string; qty: string;
    limit_price: string | null; stop_price: string | null; status: string;
    filled_avg_price: string | null; filled_at: string | null;
    created_at: string; canceled_at: string | null;
  }): Order {
    const statusMap: Record<string, Order["status"]> = {
      new: "pending", accepted: "pending", pending_new: "pending",
      partially_filled: "pending", filled: "filled", canceled: "cancelled",
      expired: "cancelled", rejected: "rejected",
    };
    return {
      id: r.id,
      symbol: r.symbol,
      side: r.side,
      type: (r.type === "stop_limit" ? "stop_limit" : r.type) as Order["type"],
      qty: parseFloat(r.qty),
      limitPrice: r.limit_price ? parseFloat(r.limit_price) : null,
      stopPrice: r.stop_price ? parseFloat(r.stop_price) : null,
      status: statusMap[r.status] ?? "pending",
      filledPrice: r.filled_avg_price ? parseFloat(r.filled_avg_price) : null,
      filledAt: r.filled_at ? Date.parse(r.filled_at) : null,
      createdAt: Date.parse(r.created_at),
      cancelledAt: r.canceled_at ? Date.parse(r.canceled_at) : null,
      opportunityId: this.meta.get(r.id)?.opportunityId ?? null,
      note: this.meta.get(r.id)?.note ?? null,
      paper: true,
    };
  }

  async submitOrder(p: SubmitOrderParams): Promise<Order> {
    const body: Record<string, unknown> = {
      symbol: p.symbol,
      qty: String(p.qty),
      side: p.side,
      type: p.type === "stop_limit" ? "stop_limit" : p.type,
      time_in_force: "day",
    };
    if (p.limitPrice) body.limit_price = String(p.limitPrice);
    if (p.stopPrice) body.stop_price = String(p.stopPrice);
    const r = await this.req<Parameters<AlpacaPaperBroker["mapOrder"]>[0]>("/orders", {
      method: "POST",
      body: JSON.stringify(body),
    });
    this.meta.set(r.id, p);
    if (p.direction) {
      this.dayTrades += 1;
      this.tracked.set(p.symbol, {
        id: `alp-${p.symbol}-${Date.now().toString(36)}`,
        symbol: p.symbol,
        direction: p.direction,
        qty: p.qty,
        entryPrice: 0,
        stopLoss: p.stopLoss ?? 0,
        takeProfit: p.takeProfit ?? 0,
        openedAt: Date.now(),
        opportunityId: p.opportunityId ?? null,
        confidence: p.confidence ?? 0,
        currentPrice: 0,
        unrealizedPnl: 0,
        unrealizedPnlPct: 0,
        riskLevel: "low",
        paper: true,
      });
    }
    return this.mapOrder(r);
  }

  async cancelOrder(id: string): Promise<Order | null> {
    try {
      await this.req(`/orders/${id}`, { method: "DELETE" });
      return null;
    } catch {
      return null;
    }
  }

  async replaceOrder(
    id: string,
    patch: { qty?: number; limitPrice?: number; stopPrice?: number }
  ): Promise<Order | null> {
    const body: Record<string, string> = {};
    if (patch.qty) body.qty = String(patch.qty);
    if (patch.limitPrice) body.limit_price = String(patch.limitPrice);
    if (patch.stopPrice) body.stop_price = String(patch.stopPrice);
    try {
      const r = await this.req<Parameters<AlpacaPaperBroker["mapOrder"]>[0]>(`/orders/${id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      return this.mapOrder(r);
    } catch {
      return null;
    }
  }

  async closePosition(positionId: string, _reason: string): Promise<Order | null> {
    const positions = await this.positions();
    const pos = positions.find((p) => p.id === positionId || p.symbol === positionId);
    if (!pos) return null;
    this.realizedToday += pos.unrealizedPnl;
    this.tracked.delete(pos.symbol);
    try {
      const r = await this.req<Parameters<AlpacaPaperBroker["mapOrder"]>[0]>(
        `/positions/${pos.symbol}`,
        { method: "DELETE" }
      );
      return this.mapOrder(r);
    } catch {
      return null;
    }
  }

  async onQuotes(): Promise<FillEvent[]> {
    // Alpaca fills orders broker-side; the engine reconciles via polling.
    return [];
  }
}

export function createBroker(kind: "simulated" | "alpaca_paper", initialEquity: number): Broker {
  if (kind === "alpaca_paper") {
    try {
      return new AlpacaPaperBroker(
        process.env.ALPACA_API_KEY_ID ?? "",
        process.env.ALPACA_API_SECRET_KEY ?? ""
      );
    } catch (err) {
      console.warn(`[broker] alpaca_paper unavailable (${(err as Error).message}); using simulated broker`);
    }
  }
  return new SimulatedBroker(initialEquity);
}
