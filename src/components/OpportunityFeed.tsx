"use client";

import { useState } from "react";
import type { Opportunity } from "@/lib/types";
import { useLive } from "./LiveContext";

function ConfidenceBadge({ value, tradeable }: { value: number; tradeable: boolean }) {
  return (
    <span
      className="num rounded-md px-2 py-0.5 text-xs font-bold"
      style={{
        background: tradeable ? "color-mix(in oklab, var(--up) 18%, transparent)" : "var(--surface-2)",
        color: tradeable ? "var(--up)" : "var(--muted)",
      }}
    >
      {value}%
    </span>
  );
}

function OpportunityCard({ opp, onSelect }: { opp: Opportunity; onSelect?: (sym: string) => void }) {
  const [open, setOpen] = useState(false);
  const tradeable = opp.recommendation === "trade";
  const dirColor = opp.direction === "long" ? "var(--up)" : "var(--down)";

  return (
    <div className="slide-in rounded-lg border border-[var(--hairline)] bg-[var(--surface-2)]">
      <button
        className="flex w-full items-center gap-2 px-3 py-2.5 text-left"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <span
          className="cursor-pointer font-semibold hover:underline"
          onClick={(e) => {
            e.stopPropagation();
            onSelect?.(opp.symbol);
          }}
        >
          {opp.symbol}
        </span>
        <span className="text-xs font-semibold uppercase" style={{ color: dirColor }}>
          {opp.direction}
        </span>
        <span className="truncate text-xs text-[var(--muted)]">
          {opp.setup.replaceAll("_", " ")}
        </span>
        <span className="ml-auto flex items-center gap-2">
          {!tradeable && (
            <span className="rounded bg-[var(--surface)] px-1.5 py-0.5 text-[10px] font-semibold uppercase text-[var(--muted)]">
              No trade
            </span>
          )}
          <ConfidenceBadge value={opp.confidence} tradeable={tradeable} />
          <span aria-hidden className="text-[var(--muted)]">{open ? "▾" : "▸"}</span>
        </span>
      </button>

      {opp.plan && (
        <div className="num grid grid-cols-4 gap-1 px-3 pb-2 text-xs text-[var(--ink-2)]">
          <span>Entry <b className="text-[var(--ink)]">{opp.plan.entry}</b></span>
          <span>Stop <b style={{ color: "var(--down)" }}>{opp.plan.stopLoss}</b></span>
          <span>Target <b style={{ color: "var(--up)" }}>{opp.plan.takeProfit}</b></span>
          <span>R/R <b className="text-[var(--ink)]">{opp.plan.riskRewardRatio}</b></span>
        </div>
      )}

      {open && (
        <div className="hairline-b border-t border-[var(--hairline)] px-3 py-3 text-xs leading-relaxed text-[var(--ink-2)]">
          <p className="mb-2 text-[var(--ink)]">{opp.explanation}</p>
          <p className="mb-2"><b>Technical:</b> {opp.technicalReasoning}</p>
          <p className="mb-2"><b>Risk:</b> {opp.riskExplanation}</p>
          <p className="mb-2"><b>Market:</b> {opp.marketContext}</p>
          {opp.newsSummary && <p className="mb-2"><b>News:</b> {opp.newsSummary}</p>}
          <div className="mb-2 grid gap-2 sm:grid-cols-2">
            <div>
              <div className="mb-1 font-semibold" style={{ color: "var(--up)" }}>For</div>
              <ul className="list-inside list-disc space-y-0.5">
                {opp.reasonsFor.map((r, i) => <li key={i}>{r}</li>)}
              </ul>
            </div>
            <div>
              <div className="mb-1 font-semibold" style={{ color: "var(--down)" }}>Against</div>
              <ul className="list-inside list-disc space-y-0.5">
                {opp.reasonsAgainst.length ? opp.reasonsAgainst.map((r, i) => <li key={i}>{r}</li>) : <li>No material concerns flagged</li>}
              </ul>
            </div>
          </div>
          <div className="mb-2">
            <div className="mb-1 font-semibold text-[var(--warn)]">Invalidated if</div>
            <ul className="list-inside list-disc space-y-0.5">
              {opp.invalidatingConditions.map((r, i) => <li key={i}>{r}</li>)}
            </ul>
          </div>
          <p><b>Management:</b> {opp.managementPlan}</p>
          <p className="num mt-2 text-[var(--muted)]">
            Est. probability {(opp.estimatedProbability * 100).toFixed(0)}% ·{" "}
            {new Date(opp.createdAt).toLocaleTimeString()}
          </p>
        </div>
      )}
    </div>
  );
}

export function OpportunityFeed({ onSelect }: { onSelect?: (sym: string) => void }) {
  const { opportunities } = useLive();
  const sorted = [...opportunities].sort((a, b) => b.confidence - a.confidence);

  return (
    <section className="card flex min-h-0 flex-col p-4" aria-label="AI opportunity feed">
      <h2 className="mb-3 text-sm font-semibold">
        AI Opportunity Feed
        <span className="ml-2 text-xs font-normal text-[var(--muted)]">
          ranked by confidence · ≥75% required to trade
        </span>
      </h2>
      <div className="flex min-h-0 flex-col gap-2 overflow-y-auto">
        {sorted.length === 0 && (
          <p className="text-sm text-[var(--muted)]">
            No qualifying setups right now. The scanner keeps evaluating the
            universe every few seconds — high-confidence opportunities appear
            here automatically.
          </p>
        )}
        {sorted.map((opp) => (
          <OpportunityCard key={opp.id} opp={opp} onSelect={onSelect} />
        ))}
      </div>
    </section>
  );
}
