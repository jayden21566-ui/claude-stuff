"use client";

import { useEffect, useState } from "react";
import type { PerformanceStats } from "@/lib/types";
import { EquityCurve, PnlBars } from "@/components/charts";

function fmtHold(ms: number): string {
  const mins = Math.round(ms / 60_000);
  return mins < 60 ? `${mins}m` : `${Math.floor(mins / 60)}h ${mins % 60}m`;
}

function Tile({ label, value, signed }: { label: string; value: string; signed?: number }) {
  return (
    <div className="card px-4 py-3">
      <div className="text-[11px] text-[var(--muted)]">{label}</div>
      <div
        className="num text-lg font-semibold"
        style={signed !== undefined ? { color: signed >= 0 ? "var(--up)" : "var(--down)" } : undefined}
      >
        {value}
      </div>
    </div>
  );
}

export default function AnalyticsPage() {
  const [stats, setStats] = useState<PerformanceStats | null>(null);
  const [tab, setTab] = useState<"daily" | "weekly" | "monthly">("daily");

  useEffect(() => {
    const load = async () => {
      const res = await fetch("/api/analytics").catch(() => null);
      if (res?.ok) setStats(await res.json());
    };
    void load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, []);

  if (!stats) {
    return <div className="card p-4 text-sm text-[var(--muted)]">Loading analytics…</div>;
  }

  const money = (v: number) =>
    `${v < 0 ? "−" : ""}$${Math.abs(v).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;

  const pnlSeries =
    tab === "daily"
      ? stats.dailyPnl.map((d) => ({ label: d.date, pnl: d.pnl }))
      : tab === "weekly"
        ? stats.weeklyPnl.map((d) => ({ label: d.week, pnl: d.pnl }))
        : stats.monthlyPnl.map((d) => ({ label: d.month, pnl: d.pnl }));

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <Tile label="Total trades" value={String(stats.totalTrades)} />
        <Tile label="Win rate" value={`${stats.winRate}%`} />
        <Tile
          label="Profit factor"
          value={stats.profitFactor === Infinity ? "∞" : stats.profitFactor.toFixed(2)}
        />
        <Tile label="Expectancy / trade" value={money(stats.expectancy)} signed={stats.expectancy} />
        <Tile label="Avg hold time" value={fmtHold(stats.avgHoldTimeMs)} />
        <Tile label="Avg winner" value={money(stats.avgWinner)} signed={1} />
        <Tile label="Avg loser" value={money(-stats.avgLoser)} signed={-1} />
        <Tile label="Largest gain" value={money(stats.largestGain)} signed={1} />
        <Tile label="Largest loss" value={money(stats.largestLoss)} signed={stats.largestLoss} />
        <Tile label="Max drawdown" value={money(-stats.maxDrawdown)} signed={-1} />
      </div>

      <section className="card p-4">
        <h2 className="mb-2 text-sm font-semibold">Equity curve</h2>
        <EquityCurve points={stats.equityCurve} />
      </section>

      <section className="card p-4">
        <div className="mb-2 flex items-center gap-2">
          <h2 className="text-sm font-semibold">P/L by period</h2>
          <div className="ml-auto flex gap-1" role="tablist">
            {(["daily", "weekly", "monthly"] as const).map((t) => (
              <button
                key={t}
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                className={`rounded px-2.5 py-1 text-xs capitalize ${
                  tab === t ? "bg-[var(--accent)] font-semibold text-white" : "bg-[var(--surface-2)] text-[var(--ink-2)]"
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
        <PnlBars data={pnlSeries} />
      </section>

      {/* Table view of the same data — accessibility fallback for the charts. */}
      <section className="card p-4">
        <h2 className="mb-2 text-sm font-semibold">P/L table ({tab})</h2>
        <div className="max-h-64 overflow-y-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-[var(--muted)]">
                <th className="py-1 pr-2 font-medium">Period</th>
                <th className="num px-2 py-1 text-right font-medium">P/L</th>
              </tr>
            </thead>
            <tbody>
              {pnlSeries.map((row) => (
                <tr key={row.label} className="hairline-b border-t border-[var(--hairline)]">
                  <td className="num py-1.5 pr-2">{row.label}</td>
                  <td className="num px-2 py-1.5 text-right font-medium" style={{ color: row.pnl >= 0 ? "var(--up)" : "var(--down)" }}>
                    {row.pnl >= 0 ? "+" : "−"}${Math.abs(row.pnl).toFixed(2)}
                  </td>
                </tr>
              ))}
              {pnlSeries.length === 0 && (
                <tr><td colSpan={2} className="py-3 text-center text-[var(--muted)]">No data yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
