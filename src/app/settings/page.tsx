"use client";

import { useEffect, useState } from "react";
import type { UserSettings } from "@/lib/types";

function Field({
  label, value, onChange, step = 1, min, max, suffix,
}: {
  label: string; value: number; onChange: (v: number) => void;
  step?: number; min?: number; max?: number; suffix?: string;
}) {
  return (
    <label className="block text-xs">
      <span className="text-[var(--muted)]">{label}</span>
      <span className="mt-1 flex items-center gap-1">
        <input
          type="number"
          className="num w-full rounded border border-[var(--hairline)] bg-[var(--surface-2)] px-2 py-1.5 outline-none"
          value={value}
          step={step}
          min={min}
          max={max}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        {suffix && <span className="text-[var(--muted)]">{suffix}</span>}
      </span>
    </label>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-2 text-xs">
      <span>{label}</span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 accent-[var(--accent)]" />
    </label>
  );
}

export default function SettingsPage() {
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [saved, setSaved] = useState<"idle" | "saving" | "saved">("idle");

  useEffect(() => {
    void fetch("/api/settings")
      .then((r) => r.json())
      .then(setSettings)
      .catch(() => null);
  }, []);

  useEffect(() => {
    if (settings) {
      document.documentElement.dataset.theme = settings.theme;
    }
  }, [settings]);

  if (!settings) return <div className="card p-4 text-sm text-[var(--muted)]">Loading settings…</div>;

  const save = async () => {
    setSaved("saving");
    await fetch("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(settings),
    });
    setSaved("saved");
    setTimeout(() => setSaved("idle"), 1500);
  };

  const set = (patch: Partial<UserSettings>) => setSettings({ ...settings, ...patch });

  return (
    <div className="max-w-3xl space-y-4">
      <section className="card p-4">
        <h1 className="mb-1 text-sm font-semibold">Risk Management</h1>
        <p className="mb-3 text-xs text-[var(--muted)]">
          These limits are enforced by the risk engine on every trade — recommendations that violate them are rejected automatically.
        </p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Account size (paper)" value={settings.risk.accountSize} step={1000} min={1000}
            onChange={(v) => set({ risk: { ...settings.risk, accountSize: v } })} suffix="$" />
          <Field label="Risk per trade" value={settings.risk.riskPerTradePct} step={0.1} min={0.1} max={5}
            onChange={(v) => set({ risk: { ...settings.risk, riskPerTradePct: v } })} suffix="%" />
          <Field label="Max daily loss" value={settings.risk.maxDailyLossPct} step={0.5} min={0.5} max={10}
            onChange={(v) => set({ risk: { ...settings.risk, maxDailyLossPct: v } })} suffix="%" />
          <Field label="Max trades / day" value={settings.risk.maxTradesPerDay} min={1} max={50}
            onChange={(v) => set({ risk: { ...settings.risk, maxTradesPerDay: v } })} />
          <Field label="Max open positions" value={settings.risk.maxOpenPositions} min={1} max={20}
            onChange={(v) => set({ risk: { ...settings.risk, maxOpenPositions: v } })} />
          <Field label="Min AI confidence" value={settings.minConfidence} min={50} max={100}
            onChange={(v) => set({ minConfidence: v })} suffix="%" />
        </div>
        <div className="mt-3">
          <Toggle label="Auto-execute approved setups (paper orders)" checked={settings.autoTrade}
            onChange={(v) => set({ autoTrade: v })} />
        </div>
      </section>

      <section className="card p-4">
        <h2 className="mb-3 text-sm font-semibold">Scanner Filters</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Min price" value={settings.filters.minPrice} step={0.5} min={0}
            onChange={(v) => set({ filters: { ...settings.filters, minPrice: v } })} suffix="$" />
          <Field label="Min avg daily volume" value={settings.filters.minAvgDailyVolume} step={50_000} min={0}
            onChange={(v) => set({ filters: { ...settings.filters, minAvgDailyVolume: v } })} />
          <Field label="Min relative volume" value={settings.filters.minRelativeVolume} step={0.1} min={0}
            onChange={(v) => set({ filters: { ...settings.filters, minRelativeVolume: v } })} suffix="x" />
          <Field label="Max spread" value={settings.filters.maxSpreadPct} step={0.05} min={0.01}
            onChange={(v) => set({ filters: { ...settings.filters, maxSpreadPct: v } })} suffix="%" />
        </div>
      </section>

      <section className="card p-4">
        <h2 className="mb-3 text-sm font-semibold">Notifications</h2>
        <div className="grid gap-2 sm:grid-cols-2">
          <Toggle label="High-confidence setups" checked={settings.notifications.setups}
            onChange={(v) => set({ notifications: { ...settings.notifications, setups: v } })} />
          <Toggle label="Breaking news" checked={settings.notifications.news}
            onChange={(v) => set({ notifications: { ...settings.notifications, news: v } })} />
          <Toggle label="Order fills" checked={settings.notifications.fills}
            onChange={(v) => set({ notifications: { ...settings.notifications, fills: v } })} />
          <Toggle label="Stops triggered" checked={settings.notifications.stops}
            onChange={(v) => set({ notifications: { ...settings.notifications, stops: v } })} />
          <Toggle label="Targets reached" checked={settings.notifications.targets}
            onChange={(v) => set({ notifications: { ...settings.notifications, targets: v } })} />
          <Toggle label="Risk alerts" checked={settings.notifications.riskAlerts}
            onChange={(v) => set({ notifications: { ...settings.notifications, riskAlerts: v } })} />
        </div>
      </section>

      <section className="card p-4">
        <h2 className="mb-3 text-sm font-semibold">Appearance & Locale</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-xs">
            <span className="text-[var(--muted)]">Theme</span>
            <select
              className="mt-1 w-full rounded border border-[var(--hairline)] bg-[var(--surface-2)] px-2 py-1.5"
              value={settings.theme}
              onChange={(e) => set({ theme: e.target.value as "dark" | "light" })}
            >
              <option value="dark">Dark</option>
              <option value="light">Light</option>
            </select>
          </label>
          <label className="block text-xs">
            <span className="text-[var(--muted)]">Time zone</span>
            <input
              className="mt-1 w-full rounded border border-[var(--hairline)] bg-[var(--surface-2)] px-2 py-1.5"
              value={settings.timeZone}
              onChange={(e) => set({ timeZone: e.target.value })}
            />
          </label>
        </div>
      </section>

      <section className="card p-4">
        <h2 className="mb-1 text-sm font-semibold">Paper Trading API Keys</h2>
        <p className="text-xs leading-relaxed text-[var(--muted)]">
          Broker and market-data credentials are configured server-side via environment variables
          (<code>.env</code>: <code>ALPACA_API_KEY_ID</code>, <code>ALPACA_API_SECRET_KEY</code>,{" "}
          <code>POLYGON_API_KEY</code>, <code>FINNHUB_API_KEY</code>) and are never exposed to the browser.
          The Alpaca client is hard-locked to <code>paper-api.alpaca.markets</code> — this platform cannot
          place live trades under any configuration.
        </p>
      </section>

      <div className="flex items-center gap-3">
        <button onClick={save} className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white">
          Save settings
        </button>
        {saved === "saved" && <span className="text-xs" style={{ color: "var(--up)" }}>Saved ✓</span>}
        {saved === "saving" && <span className="text-xs text-[var(--muted)]">Saving…</span>}
      </div>
    </div>
  );
}
