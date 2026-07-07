"use client";

import { useEffect, useState } from "react";
import type { JournalEntry } from "@/lib/types";

function fmtHold(ms: number): string {
  const mins = Math.round(ms / 60_000);
  return mins < 60 ? `${mins}m` : `${Math.floor(mins / 60)}h ${mins % 60}m`;
}

export default function JournalPage() {
  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [notesDraft, setNotesDraft] = useState("");

  const refresh = async () => {
    const res = await fetch("/api/journal").catch(() => null);
    if (res?.ok) setEntries(await res.json());
  };

  useEffect(() => {
    void refresh();
    const t = setInterval(refresh, 20_000);
    return () => clearInterval(t);
  }, []);

  const saveNotes = async (id: string) => {
    await fetch("/api/journal", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, notes: notesDraft }),
    });
    void refresh();
  };

  return (
    <section className="card p-4">
      <h1 className="mb-1 text-sm font-semibold">Trading Journal</h1>
      <p className="mb-3 text-xs text-[var(--muted)]">
        Every closed paper trade is recorded automatically with the AI&apos;s full reasoning. Click a row to review and add your own notes.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-[var(--muted)]">
              <th className="py-1.5 pr-2 font-medium">Date</th>
              <th className="px-2 py-1.5 font-medium">Symbol</th>
              <th className="px-2 py-1.5 font-medium">Dir</th>
              <th className="num px-2 py-1.5 text-right font-medium">Entry</th>
              <th className="num px-2 py-1.5 text-right font-medium">Exit</th>
              <th className="num px-2 py-1.5 text-right font-medium">Shares</th>
              <th className="num px-2 py-1.5 text-right font-medium">P/L</th>
              <th className="px-2 py-1.5 font-medium">Exit reason</th>
              <th className="num px-2 py-1.5 text-right font-medium">Conf.</th>
              <th className="num px-2 py-1.5 text-right font-medium">Hold</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => (
              <>
                <tr
                  key={e.id}
                  className="hairline-b cursor-pointer border-t border-[var(--hairline)] hover:bg-[var(--surface-2)]"
                  onClick={() => {
                    setOpenId(openId === e.id ? null : e.id);
                    setNotesDraft(e.userNotes);
                  }}
                >
                  <td className="num py-2 pr-2">{e.date}</td>
                  <td className="px-2 py-2 font-semibold">{e.symbol}</td>
                  <td className="px-2 py-2 uppercase" style={{ color: e.direction === "long" ? "var(--up)" : "var(--down)" }}>
                    {e.direction}
                  </td>
                  <td className="num px-2 py-2 text-right">{e.entryPrice.toFixed(2)}</td>
                  <td className="num px-2 py-2 text-right">{e.exitPrice.toFixed(2)}</td>
                  <td className="num px-2 py-2 text-right">{e.shares}</td>
                  <td className="num px-2 py-2 text-right font-semibold" style={{ color: e.pnl >= 0 ? "var(--up)" : "var(--down)" }}>
                    {e.pnl >= 0 ? "+" : "−"}${Math.abs(e.pnl).toFixed(2)}
                  </td>
                  <td className="px-2 py-2">{e.exitReason.replaceAll("_", " ")}</td>
                  <td className="num px-2 py-2 text-right">{e.confidence}%</td>
                  <td className="num px-2 py-2 text-right">{fmtHold(e.holdTimeMs)}</td>
                </tr>
                {openId === e.id && (
                  <tr key={`${e.id}-detail`}>
                    <td colSpan={10} className="bg-[var(--surface-2)] px-4 py-3">
                      <div className="grid gap-3 text-xs lg:grid-cols-2">
                        <div>
                          <h3 className="mb-1 font-semibold">AI reasoning</h3>
                          <p className="whitespace-pre-wrap leading-relaxed text-[var(--ink-2)]">{e.aiReasoning}</p>
                          {e.newsSummary && (
                            <>
                              <h3 className="mb-1 mt-2 font-semibold">News at entry</h3>
                              <p className="text-[var(--ink-2)]">{e.newsSummary}</p>
                            </>
                          )}
                          {e.indicatorsAtEntry && (
                            <>
                              <h3 className="mb-1 mt-2 font-semibold">Indicators at entry</h3>
                              <p className="num text-[var(--ink-2)]">
                                VWAP {e.indicatorsAtEntry.vwap.toFixed(2)} · EMA9 {e.indicatorsAtEntry.ema9.toFixed(2)} ·
                                EMA20 {e.indicatorsAtEntry.ema20.toFixed(2)} · RSI {e.indicatorsAtEntry.rsi14.toFixed(0)} ·
                                ATR {e.indicatorsAtEntry.atr14.toFixed(2)} · RelVol {e.indicatorsAtEntry.relativeVolume.toFixed(1)}x
                              </p>
                            </>
                          )}
                          <p className="num mt-2 text-[var(--muted)]">
                            Stop {e.stopLoss.toFixed(2)} · Target {e.takeProfit.toFixed(2)} · {e.pnlPct.toFixed(2)}%
                            {e.screenshotUrl === null && " · chart snapshot: not captured"}
                          </p>
                        </div>
                        <div>
                          <h3 className="mb-1 font-semibold">Your notes</h3>
                          <textarea
                            className="h-28 w-full rounded border border-[var(--hairline)] bg-[var(--surface)] p-2 text-xs outline-none"
                            value={notesDraft}
                            onChange={(ev) => setNotesDraft(ev.target.value)}
                            placeholder="What went well? What would you do differently?"
                          />
                          <button
                            onClick={() => saveNotes(e.id)}
                            className="mt-1 rounded bg-[var(--accent)] px-3 py-1 text-xs font-semibold text-white"
                          >
                            Save notes
                          </button>
                        </div>
                      </div>
                    </td>
                  </tr>
                )}
              </>
            ))}
            {entries.length === 0 && (
              <tr>
                <td colSpan={10} className="py-4 text-center text-[var(--muted)]">
                  No closed trades yet. The journal fills in automatically as paper trades complete.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
