import type { AccountState, Opportunity, Position, RiskCheck, RiskSettings } from "./types";

/**
 * Risk Management Engine.
 *
 * Final gate before any paper order is placed. Enforces:
 *  - risk-per-trade sizing:  shares = riskAmount / (entry − stop)
 *  - max daily loss (drawdown from start-of-day equity)
 *  - max trades per day
 *  - max simultaneous open positions
 *  - buying power
 *
 * Capital preservation takes priority: any violated rule rejects the trade,
 * and every rejection carries the specific reasons.
 */
export function checkRisk(
  opp: Opportunity,
  settings: RiskSettings,
  account: AccountState,
  openPositions: Position[]
): RiskCheck {
  const reasons: string[] = [];
  const plan = opp.plan;

  if (!plan) {
    return { approved: false, shares: 0, riskAmount: 0, reasons: ["No trade plan attached"] };
  }

  const riskPerShare = Math.abs(plan.entry - plan.stopLoss);
  if (riskPerShare <= 0) {
    return { approved: false, shares: 0, riskAmount: 0, reasons: ["Stop equals entry — undefined risk"] };
  }

  const riskAmount = account.equity * (settings.riskPerTradePct / 100);
  let shares = Math.floor(riskAmount / riskPerShare);

  // Cap by buying power.
  const maxByBuyingPower = Math.floor(account.buyingPower / plan.entry);
  if (shares > maxByBuyingPower) shares = maxByBuyingPower;

  if (shares <= 0) {
    reasons.push("Position size rounds to zero shares at this risk budget");
  }

  // Daily loss limit: block new risk once the day's drawdown limit is hit,
  // and block trades whose full stop-out would breach it.
  const maxDailyLoss = account.startOfDayEquity * (settings.maxDailyLossPct / 100);
  const lossSoFar = Math.max(0, account.startOfDayEquity - (account.equity + account.unrealizedPnl));
  if (lossSoFar >= maxDailyLoss) {
    reasons.push(
      `Daily loss limit reached: down $${lossSoFar.toFixed(0)} of $${maxDailyLoss.toFixed(0)} allowed (${settings.maxDailyLossPct}%)`
    );
  } else if (lossSoFar + riskAmount > maxDailyLoss) {
    reasons.push(
      `A full stop-out ($${riskAmount.toFixed(0)}) would breach the ${settings.maxDailyLossPct}% daily loss limit`
    );
  }

  if (account.tradesToday >= settings.maxTradesPerDay) {
    reasons.push(`Max trades per day reached (${settings.maxTradesPerDay})`);
  }

  if (openPositions.length >= settings.maxOpenPositions) {
    reasons.push(`Max simultaneous positions reached (${settings.maxOpenPositions})`);
  }

  if (openPositions.some((p) => p.symbol === opp.symbol)) {
    reasons.push(`Already holding a position in ${opp.symbol}`);
  }

  return {
    approved: reasons.length === 0 && shares > 0,
    shares,
    riskAmount: +(shares * riskPerShare).toFixed(2),
    reasons,
  };
}
