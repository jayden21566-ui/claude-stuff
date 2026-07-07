"use client";

import { useLive } from "@/components/LiveContext";

function holdTime(openedAt: number): string {
  const mins = Math.floor((Date.now() - openedAt) / 60_000);
  return mins < 60 ? `${mins}m` : `${Math.floor(mins / 60)}h ${mins % 60}m`;
}

export default function PositionsPage() {
  const { positions, account } = useLive();

  const close = async (id: string) => {
    await fetch(`/api/positions?id=${encodeURIComponent(id)}`, { method: "DELETE" });
  };

  return (
    <div className="space-y-4">
      <section className="card p-4">
        <h1 className="mb-3 text-sm font-semibold">Open Positions (paper)</h1>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-[var(--muted)]">
                <th className="py-1.5 pr-2 font-medium">Symbol</th>
                <th className="px-2 py-1.5 font-medium">Dir</th>
                <th className="num px-2 py-1.5 text-right font-medium">Qty</th>
                <th className="num px-2 py-1.5 text-right font-medium">Entry</th>
                <th className="num px-2 py-1.5 text-right font-medium">Current</th>
                <th className="num px-2 py-1.5 text-right font-medium">Stop</th>
                <th className="num px-2 py-1.5 text-right font-medium">Target</th>
                <th className="num px-2 py-1.5 text-right font-medium">Unrealized P/L</th>
                <th className="px-2 py-1.5 font-medium">Risk</th>
                <th className="num px-2 py-1.5 text-right font-medium">AI conf.</th>
                <th className="num px-2 py-1.5 text-right font-medium">Held</th>
                <th className="py-1.5 pl-2" />
              </tr>
            </thead>
            <tbody>
              {positions.map((p) => (
                <tr key={p.id} className="hairline-b border-t border-[var(--hairline)]">
                  <td className="py-2 pr-2 font-semibold">{p.symbol}</td>
                  <td className="px-2 py-2 uppercase" style={{ color: p.direction === "long" ? "var(--up)" : "var(--down)" }}>
                    {p.direction}
                  </td>
                  <td className="num px-2 py-2 text-right">{p.qty}</td>
                  <td className="num px-2 py-2 text-right">{p.entryPrice.toFixed(2)}</td>
                  <td className="num px-2 py-2 text-right">{p.currentPrice.toFixed(2)}</td>
                  <td className="num px-2 py-2 text-right" style={{ color: "var(--down)" }}>{p.stopLoss ? p.stopLoss.toFixed(2) : "—"}</td>
                  <td className="num px-2 py-2 text-right" style={{ color: "var(--up)" }}>{p.takeProfit ? p.takeProfit.toFixed(2) : "—"}</td>
                  <td className="num px-2 py-2 text-right font-semibold" style={{ color: p.unrealizedPnl >= 0 ? "var(--up)" : "var(--down)" }}>
                    {p.unrealizedPnl >= 0 ? "+" : "−"}${Math.abs(p.unrealizedPnl).toFixed(2)}{" "}
                    <span className="font-normal text-[var(--muted)]">({p.unrealizedPnlPct.toFixed(2)}%)</span>
                  </td>
                  <td className="px-2 py-2">
                    <span
                      className="rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase"
                      style={{
                        color: p.riskLevel === "high" ? "var(--down)" : p.riskLevel === "elevated" ? "var(--warn)" : "var(--up)",
                        background: "var(--surface-2)",
                      }}
                    >
                      {p.riskLevel}
                    </span>
                  </td>
                  <td className="num px-2 py-2 text-right">{p.confidence ? `${p.confidence}%` : "—"}</td>
                  <td className="num px-2 py-2 text-right">{holdTime(p.openedAt)}</td>
                  <td className="py-2 pl-2 text-right">
                    <button
                      onClick={() => close(p.id)}
                      className="rounded border border-[var(--hairline)] px-2 py-0.5 text-[10px] hover:border-[var(--down)] hover:text-[var(--down)]"
                    >
                      Close
                    </button>
                  </td>
                </tr>
              ))}
              {positions.length === 0 && (
                <tr>
                  <td colSpan={12} className="py-4 text-center text-[var(--muted)]">
                    No open positions. Approved setups open automatically when auto-trade is on.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {account && (
        <section className="card grid grid-cols-2 gap-3 p-4 sm:grid-cols-4 lg:grid-cols-7">
          {(
            [
              ["Equity", account.equity, null],
              ["Cash", account.cash, null],
              ["Buying power", account.buyingPower, null],
              ["Start-of-day", account.startOfDayEquity, null],
              ["Realized today", account.realizedPnlToday, true],
              ["Unrealized", account.unrealizedPnl, true],
              ["Trades today", account.tradesToday, null],
            ] as const
          ).map(([label, value, signed]) => (
            <div key={label}>
              <div className="text-[11px] text-[var(--muted)]">{label}</div>
              <div
                className="num text-sm font-semibold"
                style={signed ? { color: (value as number) >= 0 ? "var(--up)" : "var(--down)" } : undefined}
              >
                {label === "Trades today"
                  ? value
                  : `${signed && (value as number) >= 0 ? "+" : ""}$${(value as number).toLocaleString(undefined, { maximumFractionDigits: 0 })}`}
              </div>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
