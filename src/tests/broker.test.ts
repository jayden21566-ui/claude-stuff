import { describe, expect, it } from "vitest";
import { AlpacaPaperBroker, SimulatedBroker } from "@/lib/broker";
import type { Quote } from "@/lib/types";

const quote = (symbol: string, last: number): Quote => ({
  symbol,
  last,
  bid: last - 0.01,
  ask: last + 0.01,
  bidSize: 100,
  askSize: 100,
  timestamp: Date.now(),
  source: "simulated",
});

describe("AlpacaPaperBroker safety lock", () => {
  it("refuses any endpoint that is not the paper API", () => {
    expect(() => new AlpacaPaperBroker("k", "s", "https://api.alpaca.markets")).toThrow(/SAFETY/);
    expect(() => new AlpacaPaperBroker("k", "s", "https://example.com")).toThrow(/SAFETY/);
  });
  it("accepts only the paper endpoint", () => {
    expect(() => new AlpacaPaperBroker("k", "s", "https://paper-api.alpaca.markets")).not.toThrow();
  });
  it("requires credentials", () => {
    expect(() => new AlpacaPaperBroker("", "")).toThrow(/requires/);
  });
});

describe("SimulatedBroker", () => {
  it("fills a market buy and opens a tracked long position", async () => {
    const b = new SimulatedBroker(100_000);
    await b.submitOrder({
      symbol: "TEST", side: "buy", type: "market", qty: 100,
      direction: "long", stopLoss: 95, takeProfit: 110, confidence: 80,
    });
    const events = await b.onQuotes(new Map([["TEST", quote("TEST", 100)]]));
    expect(events).toHaveLength(1);
    expect(events[0].position?.direction).toBe("long");
    expect(events[0].order.status).toBe("filled");
    expect(events[0].order.filledPrice).toBeCloseTo(100.01, 2); // buys at the ask
    const positions = await b.positions();
    expect(positions).toHaveLength(1);
  });

  it("respects limit prices", async () => {
    const b = new SimulatedBroker(100_000);
    await b.submitOrder({ symbol: "TEST", side: "buy", type: "limit", qty: 10, limitPrice: 99 });
    let events = await b.onQuotes(new Map([["TEST", quote("TEST", 100)]]));
    expect(events).toHaveLength(0); // ask 100.01 > limit 99
    events = await b.onQuotes(new Map([["TEST", quote("TEST", 98.5)]]));
    expect(events).toHaveLength(1);
  });

  it("realizes P/L when closing a position", async () => {
    const b = new SimulatedBroker(100_000);
    await b.submitOrder({
      symbol: "TEST", side: "buy", type: "market", qty: 100,
      direction: "long", stopLoss: 95, takeProfit: 110,
    });
    const [fill] = await b.onQuotes(new Map([["TEST", quote("TEST", 100)]]));
    await b.onQuotes(new Map([["TEST", quote("TEST", 105)]]));
    await b.closePosition(fill.position!.id, "take_profit");
    const events = await b.onQuotes(new Map([["TEST", quote("TEST", 105)]]));
    const closed = events.find((e) => e.closed);
    expect(closed?.closed?.pnl).toBeGreaterThan(480); // ~$5 × 100 minus spread
    const account = await b.account();
    expect(account.realizedPnlToday).toBeGreaterThan(480);
    expect(await b.positions()).toHaveLength(0);
    // Equity is conserved: 100k + pnl
    expect(account.equity).toBeCloseTo(100_000 + closed!.closed!.pnl, 0);
  });

  it("counts trades per day and resets on startNewDay", async () => {
    const b = new SimulatedBroker(100_000);
    await b.submitOrder({ symbol: "A", side: "buy", type: "market", qty: 1, direction: "long" });
    await b.onQuotes(new Map([["A", quote("A", 10)]]));
    expect((await b.account()).tradesToday).toBe(1);
    b.startNewDay();
    expect((await b.account()).tradesToday).toBe(0);
  });

  it("cancels pending orders", async () => {
    const b = new SimulatedBroker(100_000);
    const o = await b.submitOrder({ symbol: "A", side: "buy", type: "limit", qty: 1, limitPrice: 1 });
    const cancelled = await b.cancelOrder(o.id);
    expect(cancelled?.status).toBe("cancelled");
    expect(await b.openOrders()).toHaveLength(0);
  });
});
