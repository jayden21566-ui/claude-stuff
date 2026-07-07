import type { EodReview, JournalEntry, Opportunity, RiskSettings } from "./types";

/**
 * End-of-Day AI Review.
 *
 * After the close, grades the day: best/worst trades, rule-based mistake
 * detection, missed high-confidence opportunities, and 0–100 scores for risk
 * management and discipline, with concrete suggestions.
 */
export function buildEodReview(
  date: string,
  trades: JournalEntry[],
  missedOpps: Opportunity[],
  risk: RiskSettings,
  startOfDayEquity: number
): EodReview {
  const dayTrades = trades.filter((t) => t.date === date);
  const totalPnl = dayTrades.reduce((a, t) => a + t.pnl, 0);
  const winners = dayTrades.filter((t) => t.pnl > 0);
  const losers = dayTrades.filter((t) => t.pnl < 0);

  const best = [...dayTrades].sort((a, b) => b.pnl - a.pnl).slice(0, 3).filter((t) => t.pnl > 0);
  const worst = [...dayTrades].sort((a, b) => a.pnl - b.pnl).slice(0, 3).filter((t) => t.pnl < 0);

  // ── Mistake detection (rule-based, explainable) ──
  const mistakes: string[] = [];
  const maxRisk = startOfDayEquity * (risk.riskPerTradePct / 100);
  for (const t of dayTrades) {
    const planned = Math.abs(t.entryPrice - t.stopLoss) * t.shares;
    if (t.pnl < 0 && Math.abs(t.pnl) > planned * 1.25 && planned > 0) {
      mistakes.push(
        `${t.symbol}: lost $${Math.abs(t.pnl).toFixed(0)} vs planned risk $${planned.toFixed(0)} — stop was not honored cleanly (slippage or late exit).`
      );
    }
    if (planned > maxRisk * 1.15) {
      mistakes.push(
        `${t.symbol}: position risk $${planned.toFixed(0)} exceeded the ${risk.riskPerTradePct}% per-trade budget ($${maxRisk.toFixed(0)}).`
      );
    }
    if (t.confidence < 75) {
      mistakes.push(`${t.symbol}: entered at ${t.confidence}% confidence, below the 75% bar.`);
    }
    if (t.exitReason === "eod_close" && t.pnl < 0) {
      mistakes.push(`${t.symbol}: held a loser into the close instead of exiting at invalidation.`);
    }
  }
  if (dayTrades.length > risk.maxTradesPerDay) {
    mistakes.push(`Overtrading: ${dayTrades.length} trades vs the ${risk.maxTradesPerDay}/day limit.`);
  }
  const dayLossLimit = startOfDayEquity * (risk.maxDailyLossPct / 100);
  if (-totalPnl > dayLossLimit) {
    mistakes.push(`Daily loss $${Math.abs(totalPnl).toFixed(0)} breached the ${risk.maxDailyLossPct}% limit ($${dayLossLimit.toFixed(0)}).`);
  }

  // ── Scores ──
  let riskScore = 100;
  riskScore -= mistakes.filter((m) => m.includes("risk") || m.includes("loss") || m.includes("stop")).length * 20;
  riskScore = Math.max(0, Math.min(100, riskScore));

  let discipline = 100;
  discipline -= mistakes.length * 12;
  if (dayTrades.some((t) => t.confidence < 75)) discipline -= 10;
  discipline = Math.max(0, Math.min(100, discipline));

  // ── Missed opportunities ──
  const takenSymbols = new Set(dayTrades.map((t) => t.symbol));
  const missed = missedOpps
    .filter((o) => o.recommendation === "trade" && !takenSymbols.has(o.symbol))
    .sort((a, b) => b.confidence - a.confidence)
    .slice(0, 5)
    .map((o) => ({ symbol: o.symbol, setup: o.setup.replaceAll("_", " "), confidence: o.confidence }));

  // ── Suggestions ──
  const suggestions: string[] = [];
  if (losers.length > winners.length && dayTrades.length >= 2) {
    suggestions.push("Win rate was below 50% today — review whether entries waited for confirmation (volume + close through level) or anticipated it.");
  }
  if (mistakes.some((m) => m.includes("stop"))) {
    suggestions.push("Use hard stop orders at the planned level instead of mental stops to eliminate slippage from late exits.");
  }
  if (missed.length) {
    suggestions.push(`High-confidence setups were skipped (${missed.map((m) => m.symbol).join(", ")}). If risk limits allowed, review why they weren't taken.`);
  }
  if (dayTrades.length === 0) {
    suggestions.push("No trades today. That is a valid outcome — the engine only recommends ≥75% confidence setups. Review the opportunity feed to confirm nothing qualified.");
  }
  if (suggestions.length === 0) {
    suggestions.push("Solid, disciplined session. Keep position sizing consistent and continue journaling every trade.");
  }

  const summary =
    dayTrades.length === 0
      ? `No paper trades executed on ${date}. Capital preserved; discipline maintained.`
      : `${dayTrades.length} paper trade${dayTrades.length > 1 ? "s" : ""} on ${date}: ` +
        `${winners.length}W/${losers.length}L, net ${totalPnl >= 0 ? "+" : ""}$${totalPnl.toFixed(2)} ` +
        `(${((totalPnl / startOfDayEquity) * 100).toFixed(2)}% of equity). ` +
        `Risk score ${riskScore}/100, discipline ${discipline}/100.`;

  return {
    id: `eod-${date}`,
    date,
    summary,
    bestTrades: best.map((t) => ({
      symbol: t.symbol,
      pnl: t.pnl,
      note: `${t.direction} ${t.shares} shares, ${t.exitReason.replaceAll("_", " ")}, ${(t.holdTimeMs / 60000).toFixed(0)}m hold`,
    })),
    worstTrades: worst.map((t) => ({
      symbol: t.symbol,
      pnl: t.pnl,
      note: `${t.direction} ${t.shares} shares, ${t.exitReason.replaceAll("_", " ")}`,
    })),
    mistakes,
    missedOpportunities: missed,
    riskManagementScore: riskScore,
    disciplineScore: discipline,
    suggestions,
    createdAt: Date.now(),
  };
}
