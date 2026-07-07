import type { JournalEntry, PerformanceStats } from "./types";

/**
 * Analytics Service — performance statistics computed from the trade journal.
 */

function isoWeek(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3);
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const week =
    1 + Math.round(((d.getTime() - firstThursday.getTime()) / 86_400_000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

export function computeStats(journal: JournalEntry[], startingEquity: number): PerformanceStats {
  const trades = [...journal].sort((a, b) => a.createdAt - b.createdAt);
  const winners = trades.filter((t) => t.pnl > 0);
  const losers = trades.filter((t) => t.pnl < 0);

  const grossWin = winners.reduce((a, t) => a + t.pnl, 0);
  const grossLoss = Math.abs(losers.reduce((a, t) => a + t.pnl, 0));

  const byKey = (key: (t: JournalEntry) => string) => {
    const m = new Map<string, number>();
    for (const t of trades) m.set(key(t), (m.get(key(t)) ?? 0) + t.pnl);
    return [...m.entries()].map(([k, pnl]) => ({ key: k, pnl: +pnl.toFixed(2) }));
  };

  // Equity curve + max drawdown
  let equity = startingEquity;
  let peak = startingEquity;
  let maxDrawdown = 0;
  const equityCurve = [{ time: trades[0]?.createdAt ?? Date.now(), equity }];
  for (const t of trades) {
    equity += t.pnl;
    peak = Math.max(peak, equity);
    maxDrawdown = Math.max(maxDrawdown, peak - equity);
    equityCurve.push({ time: t.createdAt, equity: +equity.toFixed(2) });
  }

  const winRate = trades.length ? winners.length / trades.length : 0;
  const avgWinner = winners.length ? grossWin / winners.length : 0;
  const avgLoser = losers.length ? grossLoss / losers.length : 0;

  return {
    totalTrades: trades.length,
    winRate: +(winRate * 100).toFixed(1),
    avgWinner: +avgWinner.toFixed(2),
    avgLoser: +avgLoser.toFixed(2),
    profitFactor: grossLoss > 0 ? +(grossWin / grossLoss).toFixed(2) : grossWin > 0 ? Infinity : 0,
    expectancy: +(winRate * avgWinner - (1 - winRate) * avgLoser).toFixed(2),
    largestGain: trades.length ? Math.max(0, ...trades.map((t) => t.pnl)) : 0,
    largestLoss: trades.length ? Math.min(0, ...trades.map((t) => t.pnl)) : 0,
    maxDrawdown: +maxDrawdown.toFixed(2),
    avgHoldTimeMs: trades.length
      ? Math.round(trades.reduce((a, t) => a + t.holdTimeMs, 0) / trades.length)
      : 0,
    dailyPnl: byKey((t) => t.date).map(({ key, pnl }) => ({ date: key, pnl })),
    weeklyPnl: byKey((t) => isoWeek(t.date)).map(({ key, pnl }) => ({ week: key, pnl })),
    monthlyPnl: byKey((t) => t.date.slice(0, 7)).map(({ key, pnl }) => ({ month: key, pnl })),
    equityCurve,
  };
}
