"use client";

import { useLive } from "./LiveContext";

export function ScannerPanel({ onSelect }: { onSelect?: (sym: string) => void }) {
  const { scanner, status } = useLive();

  return (
    <section className="card p-4" aria-label="Live scanner">
      <h2 className="mb-3 text-sm font-semibold">
        Live Scanner
        <span className="ml-2 text-xs font-normal text-[var(--muted)]">
          {status?.lastScanAt
            ? `last scan ${new Date(status.lastScanAt).toLocaleTimeString()}`
            : "warming up…"}
        </span>
      </h2>
      <div className="max-h-[340px] overflow-y-auto">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-[var(--surface)]">
            <tr className="text-left text-[var(--muted)]">
              <th className="py-1 pr-2 font-medium">Sym</th>
              <th className="num px-2 py-1 text-right font-medium">Price</th>
              <th className="num px-2 py-1 text-right font-medium">Chg%</th>
              <th className="num px-2 py-1 text-right font-medium">RVol</th>
              <th className="px-2 py-1 font-medium">Top signal</th>
              <th className="num px-2 py-1 text-right font-medium">Rank</th>
            </tr>
          </thead>
          <tbody>
            {scanner.map((r) => {
              const top = r.signals[0];
              return (
                <tr key={r.symbol} className="hairline-b border-t border-[var(--hairline)]">
                  <td className="py-1.5 pr-2">
                    <button className="font-semibold hover:underline" onClick={() => onSelect?.(r.symbol)}>
                      {r.symbol}
                    </button>
                  </td>
                  <td className="num px-2 py-1.5 text-right">{r.price.toFixed(2)}</td>
                  <td className="num px-2 py-1.5 text-right" style={{ color: r.changePct >= 0 ? "var(--up)" : "var(--down)" }}>
                    {r.changePct >= 0 ? "+" : ""}{r.changePct.toFixed(2)}
                  </td>
                  <td className="num px-2 py-1.5 text-right">{r.relVol.toFixed(1)}x</td>
                  <td className="px-2 py-1.5" title={top?.description}>
                    {top ? (
                      <span>
                        <span className="font-medium" style={{ color: top.direction === "long" ? "var(--up)" : "var(--down)" }}>
                          {top.direction === "long" ? "▲" : "▼"}
                        </span>{" "}
                        {top.type.replaceAll("_", " ")}
                      </span>
                    ) : "—"}
                  </td>
                  <td className="num px-2 py-1.5 text-right text-[var(--ink-2)]">{r.rank.toFixed(0)}</td>
                </tr>
              );
            })}
            {scanner.length === 0 && (
              <tr>
                <td colSpan={6} className="py-3 text-center text-[var(--muted)]">
                  No symbols pass the filters yet — the scanner refreshes every few seconds.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
