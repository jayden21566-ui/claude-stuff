"use client";

import { useMemo, useState } from "react";
import { useLive } from "@/components/LiveContext";

const TABS = ["pending", "filled", "cancelled", "all"] as const;

export default function OrdersPage() {
  const { orders } = useLive();
  const [tab, setTab] = useState<(typeof TABS)[number]>("all");

  const rows = useMemo(() => {
    const sorted = [...orders].sort((a, b) => b.createdAt - a.createdAt);
    if (tab === "all") return sorted;
    if (tab === "cancelled") return sorted.filter((o) => o.status === "cancelled" || o.status === "rejected");
    return sorted.filter((o) => o.status === tab);
  }, [orders, tab]);

  const cancel = async (id: string) => {
    await fetch(`/api/orders?id=${encodeURIComponent(id)}`, { method: "DELETE" });
  };

  return (
    <section className="card p-4">
      <div className="mb-3 flex items-center gap-2">
        <h1 className="text-sm font-semibold">Orders (paper)</h1>
        <div className="ml-auto flex gap-1" role="tablist">
          {TABS.map((t) => (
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
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-[var(--muted)]">
              <th className="py-1.5 pr-2 font-medium">Time</th>
              <th className="px-2 py-1.5 font-medium">Symbol</th>
              <th className="px-2 py-1.5 font-medium">Side</th>
              <th className="px-2 py-1.5 font-medium">Type</th>
              <th className="num px-2 py-1.5 text-right font-medium">Qty</th>
              <th className="num px-2 py-1.5 text-right font-medium">Limit</th>
              <th className="num px-2 py-1.5 text-right font-medium">Stop</th>
              <th className="num px-2 py-1.5 text-right font-medium">Fill</th>
              <th className="px-2 py-1.5 font-medium">Status</th>
              <th className="px-2 py-1.5 font-medium">Source</th>
              <th className="py-1.5 pl-2" />
            </tr>
          </thead>
          <tbody>
            {rows.map((o) => (
              <tr key={o.id} className="hairline-b border-t border-[var(--hairline)]">
                <td className="num py-2 pr-2 text-[var(--ink-2)]">
                  {new Date(o.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                </td>
                <td className="px-2 py-2 font-semibold">{o.symbol}</td>
                <td className="px-2 py-2 uppercase" style={{ color: o.side === "buy" ? "var(--up)" : "var(--down)" }}>
                  {o.side}
                </td>
                <td className="px-2 py-2">{o.type.replace("_", "-")}</td>
                <td className="num px-2 py-2 text-right">{o.qty}</td>
                <td className="num px-2 py-2 text-right">{o.limitPrice?.toFixed(2) ?? "—"}</td>
                <td className="num px-2 py-2 text-right">{o.stopPrice?.toFixed(2) ?? "—"}</td>
                <td className="num px-2 py-2 text-right">{o.filledPrice?.toFixed(2) ?? "—"}</td>
                <td className="px-2 py-2">
                  <span
                    className="rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase"
                    style={{
                      background: "var(--surface-2)",
                      color:
                        o.status === "filled" ? "var(--up)"
                        : o.status === "pending" ? "var(--warn)"
                        : "var(--muted)",
                    }}
                  >
                    {o.status}
                  </span>
                </td>
                <td className="px-2 py-2 text-[var(--muted)]">
                  {o.note?.startsWith("auto") ? "AI auto" : o.note?.startsWith("close") ? "exit" : "manual"}
                </td>
                <td className="py-2 pl-2 text-right">
                  {o.status === "pending" && (
                    <button
                      onClick={() => cancel(o.id)}
                      className="rounded border border-[var(--hairline)] px-2 py-0.5 text-[10px] hover:border-[var(--down)] hover:text-[var(--down)]"
                    >
                      Cancel
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={11} className="py-4 text-center text-[var(--muted)]">No orders in this view.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
