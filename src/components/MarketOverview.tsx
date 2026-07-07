"use client";

import { useLive } from "./LiveContext";

export function MarketOverview() {
  const { overview } = useLive();
  if (!overview) {
    return (
      <div className="card p-4 text-sm text-[var(--muted)]">Loading market overview…</div>
    );
  }
  const sentimentColor =
    overview.sentiment === "risk_on" ? "var(--up)" : overview.sentiment === "risk_off" ? "var(--down)" : "var(--ink-2)";

  return (
    <section className="card p-4" aria-label="Market overview">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold">Market Overview</h2>
        <span className="text-xs" style={{ color: sentimentColor }}>
          {overview.sentiment.replace("_", "-")} · {overview.sentimentReason}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {overview.indices.map((idx) => {
          const up = idx.changePct >= 0;
          return (
            <div key={idx.symbol} className="rounded-lg bg-[var(--surface-2)] px-3 py-2">
              <div className="text-[11px] text-[var(--muted)]">{idx.name}</div>
              <div className="num text-base font-semibold">
                {idx.value.toLocaleString(undefined, { maximumFractionDigits: 2 })}
              </div>
              <div
                className="num text-xs font-medium"
                style={{ color: up ? "var(--up)" : "var(--down)" }}
              >
                {up ? "▲ +" : "▼ "}
                {idx.changePct.toFixed(2)}%
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
