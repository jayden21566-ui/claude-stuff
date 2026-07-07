"use client";

import { useCallback, useEffect, useState } from "react";

interface Row {
  symbol: string;
  pinned: boolean;
  price: number | null;
  changePct: number;
  volume: number | null;
  relVol: number;
  confidence: number | null;
  direction: string | null;
}

export function Watchlist({ onSelect }: { onSelect?: (sym: string) => void }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [input, setInput] = useState("");
  const [sortKey, setSortKey] = useState<"symbol" | "changePct" | "relVol" | "confidence">("confidence");

  const refresh = useCallback(async () => {
    const res = await fetch("/api/watchlist").catch(() => null);
    if (res?.ok) setRows(await res.json());
  }, []);

  useEffect(() => {
    void refresh();
    const t = setInterval(refresh, 10_000);
    return () => clearInterval(t);
  }, [refresh]);

  const act = async (symbol: string, action: "add" | "remove" | "pin") => {
    await fetch("/api/watchlist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ symbol, action }),
    });
    void refresh();
  };

  const sorted = [...rows].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (sortKey === "symbol") return a.symbol.localeCompare(b.symbol);
    const av = (a[sortKey] as number | null) ?? -Infinity;
    const bv = (b[sortKey] as number | null) ?? -Infinity;
    return bv - av;
  });

  return (
    <section className="card p-4" aria-label="Watchlist">
      <div className="mb-3 flex items-center gap-2">
        <h2 className="text-sm font-semibold">Watchlist</h2>
        <select
          className="ml-auto rounded border border-[var(--hairline)] bg-[var(--surface-2)] px-1.5 py-0.5 text-xs"
          value={sortKey}
          onChange={(e) => setSortKey(e.target.value as typeof sortKey)}
          aria-label="Sort watchlist"
        >
          <option value="confidence">AI confidence</option>
          <option value="changePct">% change</option>
          <option value="relVol">Rel. volume</option>
          <option value="symbol">Symbol</option>
        </select>
      </div>

      <form
        className="mb-2 flex gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          if (input.trim()) {
            void act(input.trim().toUpperCase(), "add");
            setInput("");
          }
        }}
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Add symbol…"
          className="w-full rounded border border-[var(--hairline)] bg-[var(--surface-2)] px-2 py-1 text-xs outline-none placeholder:text-[var(--muted)]"
          aria-label="Add symbol to watchlist"
        />
        <button className="rounded bg-[var(--accent)] px-2.5 text-xs font-semibold text-white" type="submit">
          Add
        </button>
      </form>

      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-[var(--muted)]">
              <th className="py-1 pr-2 font-medium">Sym</th>
              <th className="num px-2 py-1 text-right font-medium">Price</th>
              <th className="num px-2 py-1 text-right font-medium">Chg%</th>
              <th className="num px-2 py-1 text-right font-medium">RVol</th>
              <th className="num px-2 py-1 text-right font-medium">AI</th>
              <th className="py-1 pl-2" />
            </tr>
          </thead>
          <tbody>
            {sorted.map((r) => (
              <tr key={r.symbol} className="hairline-b border-t border-[var(--hairline)]">
                <td className="py-1.5 pr-2">
                  <button
                    className="font-semibold hover:underline"
                    onClick={() => onSelect?.(r.symbol)}
                    title={`Show ${r.symbol} chart`}
                  >
                    {r.pinned ? "★ " : ""}
                    {r.symbol}
                  </button>
                </td>
                <td className="num px-2 py-1.5 text-right">{r.price?.toFixed(2) ?? "—"}</td>
                <td
                  className="num px-2 py-1.5 text-right"
                  style={{ color: r.changePct >= 0 ? "var(--up)" : "var(--down)" }}
                >
                  {r.changePct >= 0 ? "+" : ""}
                  {r.changePct.toFixed(2)}
                </td>
                <td className="num px-2 py-1.5 text-right">{r.relVol ? `${r.relVol.toFixed(1)}x` : "—"}</td>
                <td className="num px-2 py-1.5 text-right">
                  {r.confidence !== null ? (
                    <span style={{ color: r.confidence >= 75 ? "var(--up)" : "var(--muted)" }}>
                      {r.confidence}%
                    </span>
                  ) : (
                    "—"
                  )}
                </td>
                <td className="py-1.5 pl-2 text-right whitespace-nowrap">
                  <button
                    className="px-1 text-[var(--muted)] hover:text-[var(--warn)]"
                    onClick={() => act(r.symbol, "pin")}
                    title={r.pinned ? "Unpin" : "Pin"}
                    aria-label={`${r.pinned ? "Unpin" : "Pin"} ${r.symbol}`}
                  >
                    ★
                  </button>
                  <button
                    className="px-1 text-[var(--muted)] hover:text-[var(--down)]"
                    onClick={() => act(r.symbol, "remove")}
                    title="Remove"
                    aria-label={`Remove ${r.symbol}`}
                  >
                    ✕
                  </button>
                </td>
              </tr>
            ))}
            {sorted.length === 0 && (
              <tr>
                <td colSpan={6} className="py-3 text-center text-[var(--muted)]">
                  Watchlist is empty — add a symbol above.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
