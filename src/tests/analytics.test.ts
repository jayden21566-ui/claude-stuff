import { describe, expect, it } from "vitest";
import { computeStats } from "@/lib/analytics";
import type { JournalEntry } from "@/lib/types";

const entry = (pnl: number, date: string, holdMin = 30): JournalEntry => ({
  id: `j-${Math.random()}`,
  date,
  symbol: "TEST",
  direction: "long",
  entryPrice: 100,
  exitPrice: 100 + pnl / 100,
  shares: 100,
  stopLoss: 98,
  takeProfit: 104,
  pnl,
  pnlPct: pnl / 100,
  exitReason: pnl >= 0 ? "take_profit" : "stop_loss",
  confidence: 80,
  holdTimeMs: holdMin * 60_000,
  indicatorsAtEntry: null,
  newsSummary: null,
  aiReasoning: "test",
  userNotes: "",
  screenshotUrl: null,
  createdAt: Date.parse(`${date}T15:00:00Z`),
});

describe("computeStats", () => {
  it("handles an empty journal", () => {
    const s = computeStats([], 100_000);
    expect(s.totalTrades).toBe(0);
    expect(s.winRate).toBe(0);
    expect(s.maxDrawdown).toBe(0);
  });

  it("computes win rate, profit factor, and expectancy", () => {
    const journal = [
      entry(300, "2026-07-06"),
      entry(200, "2026-07-06"),
      entry(-100, "2026-07-07"),
      entry(-150, "2026-07-07"),
    ];
    const s = computeStats(journal, 100_000);
    expect(s.totalTrades).toBe(4);
    expect(s.winRate).toBe(50);
    expect(s.avgWinner).toBe(250);
    expect(s.avgLoser).toBe(125);
    expect(s.profitFactor).toBe(2); // 500 / 250
    expect(s.expectancy).toBeCloseTo(62.5, 1); // 0.5*250 - 0.5*125
    expect(s.largestGain).toBe(300);
    expect(s.largestLoss).toBe(-150);
    expect(s.dailyPnl).toHaveLength(2);
  });

  it("tracks max drawdown along the equity curve", () => {
    const journal = [
      entry(1000, "2026-07-01"),
      entry(-400, "2026-07-02"),
      entry(-300, "2026-07-03"),
      entry(900, "2026-07-04"),
    ];
    const s = computeStats(journal, 100_000);
    expect(s.maxDrawdown).toBe(700);
    expect(s.equityCurve.at(-1)?.equity).toBe(101_200);
  });
});
