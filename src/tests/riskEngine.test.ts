import { describe, expect, it } from "vitest";
import { checkRisk } from "@/lib/riskEngine";
import type { AccountState, Opportunity, Position, RiskSettings } from "@/lib/types";

const settings: RiskSettings = {
  accountSize: 100_000,
  riskPerTradePct: 1,
  maxDailyLossPct: 2,
  maxTradesPerDay: 3,
  maxOpenPositions: 2,
};

const account = (over: Partial<AccountState> = {}): AccountState => ({
  equity: 100_000,
  cash: 100_000,
  buyingPower: 200_000,
  startOfDayEquity: 100_000,
  realizedPnlToday: 0,
  unrealizedPnl: 0,
  tradesToday: 0,
  paper: true,
  ...over,
});

const opp = (entry: number, stop: number): Opportunity =>
  ({
    id: "o1",
    symbol: "TEST",
    direction: "long",
    plan: { entry, stopLoss: stop, takeProfit: entry + (entry - stop) * 2, riskRewardRatio: 2, shares: 0, riskAmount: 0 },
  }) as unknown as Opportunity;

const pos = (symbol: string): Position => ({ symbol }) as unknown as Position;

describe("checkRisk", () => {
  it("sizes positions as riskAmount / (entry - stop)", () => {
    // 1% of 100k = $1000 risk; $2 stop distance → 500 shares.
    const check = checkRisk(opp(100, 98), settings, account(), []);
    expect(check.approved).toBe(true);
    expect(check.shares).toBe(500);
    expect(check.riskAmount).toBeCloseTo(1000, 0);
  });

  it("caps size by buying power", () => {
    const check = checkRisk(opp(100, 99.9), settings, account({ buyingPower: 5_000 }), []);
    // risk sizing alone would say 10,000 shares; buying power allows 50.
    expect(check.shares).toBe(50);
  });

  it("rejects when the daily loss limit is already hit", () => {
    const check = checkRisk(opp(100, 98), settings, account({ equity: 97_900 }), []);
    expect(check.approved).toBe(false);
    expect(check.reasons.join(" ")).toMatch(/daily loss/i);
  });

  it("rejects when a full stop-out would breach the daily limit", () => {
    // Down $1500 already; risking another $1000 would exceed the $2000 cap.
    const check = checkRisk(opp(100, 98), settings, account({ equity: 98_500 }), []);
    expect(check.approved).toBe(false);
  });

  it("rejects past the max trades per day", () => {
    const check = checkRisk(opp(100, 98), settings, account({ tradesToday: 3 }), []);
    expect(check.approved).toBe(false);
    expect(check.reasons.join(" ")).toMatch(/max trades/i);
  });

  it("rejects past the max open positions", () => {
    const check = checkRisk(opp(100, 98), settings, account(), [pos("A"), pos("B")]);
    expect(check.approved).toBe(false);
  });

  it("rejects duplicate symbols", () => {
    const check = checkRisk(opp(100, 98), settings, account(), [pos("TEST")]);
    expect(check.approved).toBe(false);
    expect(check.reasons.join(" ")).toMatch(/already holding/i);
  });

  it("rejects undefined risk (stop == entry)", () => {
    const check = checkRisk(opp(100, 100), settings, account(), []);
    expect(check.approved).toBe(false);
  });
});
