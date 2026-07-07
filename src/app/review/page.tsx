"use client";

import { useEffect, useState } from "react";
import type { EodReview } from "@/lib/types";

function Score({ label, value }: { label: string; value: number }) {
  const color = value >= 75 ? "var(--up)" : value >= 50 ? "var(--warn)" : "var(--down)";
  return (
    <div className="rounded-lg bg-[var(--surface-2)] px-3 py-2">
      <div className="text-[11px] text-[var(--muted)]">{label}</div>
      <div className="num text-lg font-semibold" style={{ color }}>
        {value}<span className="text-xs font-normal text-[var(--muted)]">/100</span>
      </div>
    </div>
  );
}

export default function ReviewPage() {
  const [reviews, setReviews] = useState<EodReview[]>([]);

  useEffect(() => {
    const load = async () => {
      const res = await fetch("/api/eod").catch(() => null);
      if (res?.ok) setReviews(await res.json());
    };
    void load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, []);

  return (
    <div className="space-y-4">
      <section className="card p-4">
        <h1 className="text-sm font-semibold">End-of-Day AI Review</h1>
        <p className="mt-1 text-xs text-[var(--muted)]">
          Generated automatically after each market close: grades, mistakes, missed setups, and concrete suggestions.
        </p>
      </section>

      {reviews.length === 0 && (
        <section className="card p-4 text-sm text-[var(--muted)]">
          No reviews yet — the first one appears automatically after the next market close.
        </section>
      )}

      {reviews.map((r) => (
        <section key={r.id} className="card p-4">
          <div className="mb-3 flex flex-wrap items-center gap-3">
            <h2 className="text-sm font-semibold">{r.date}</h2>
            <p className="text-xs text-[var(--ink-2)]">{r.summary}</p>
          </div>

          <div className="mb-4 grid max-w-sm grid-cols-2 gap-2">
            <Score label="Risk management" value={r.riskManagementScore} />
            <Score label="Discipline" value={r.disciplineScore} />
          </div>

          <div className="grid gap-4 text-xs lg:grid-cols-2">
            <div className="space-y-3">
              <div>
                <h3 className="mb-1 font-semibold" style={{ color: "var(--up)" }}>Best trades</h3>
                {r.bestTrades.length === 0 && <p className="text-[var(--muted)]">None.</p>}
                <ul className="space-y-1">
                  {r.bestTrades.map((t, i) => (
                    <li key={i} className="num">
                      <b>{t.symbol}</b> +${t.pnl.toFixed(2)} <span className="text-[var(--muted)]">— {t.note}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <h3 className="mb-1 font-semibold" style={{ color: "var(--down)" }}>Worst trades</h3>
                {r.worstTrades.length === 0 && <p className="text-[var(--muted)]">None.</p>}
                <ul className="space-y-1">
                  {r.worstTrades.map((t, i) => (
                    <li key={i} className="num">
                      <b>{t.symbol}</b> −${Math.abs(t.pnl).toFixed(2)} <span className="text-[var(--muted)]">— {t.note}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <h3 className="mb-1 font-semibold text-[var(--warn)]">Mistakes</h3>
                {r.mistakes.length === 0 ? (
                  <p className="text-[var(--muted)]">No rule violations detected.</p>
                ) : (
                  <ul className="list-inside list-disc space-y-1 text-[var(--ink-2)]">
                    {r.mistakes.map((m, i) => <li key={i}>{m}</li>)}
                  </ul>
                )}
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <h3 className="mb-1 font-semibold">Missed opportunities</h3>
                {r.missedOpportunities.length === 0 ? (
                  <p className="text-[var(--muted)]">None flagged.</p>
                ) : (
                  <ul className="space-y-1 text-[var(--ink-2)]">
                    {r.missedOpportunities.map((m, i) => (
                      <li key={i} className="num">
                        <b>{m.symbol}</b> — {m.setup} at {m.confidence}% confidence
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div>
                <h3 className="mb-1 font-semibold">Suggestions</h3>
                <ul className="list-inside list-disc space-y-1 text-[var(--ink-2)]">
                  {r.suggestions.map((s, i) => <li key={i}>{s}</li>)}
                </ul>
              </div>
            </div>
          </div>
        </section>
      ))}
    </div>
  );
}
