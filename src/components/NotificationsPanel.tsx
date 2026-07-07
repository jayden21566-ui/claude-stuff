"use client";

import { useState } from "react";
import type { NotificationKind } from "@/lib/types";
import { useLive } from "./LiveContext";

const KIND_ICON: Record<NotificationKind, string> = {
  setup: "◎",
  breakout: "▲",
  volume_spike: "▮",
  news: "☰",
  order_filled: "✓",
  stop_triggered: "✕",
  target_reached: "◆",
  risk_alert: "⚠",
  daily_loss_limit: "⛔",
  engine: "⚙",
};

export function NotificationsPanel() {
  const { notifications } = useLive();
  const [expanded, setExpanded] = useState<string | null>(null);

  const markRead = () => {
    void fetch("/api/notifications", { method: "POST" });
  };

  return (
    <section className="card flex min-h-0 flex-col p-4" aria-label="Notifications">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold">Notifications</h2>
        <button className="text-xs text-[var(--muted)] hover:text-[var(--ink)]" onClick={markRead}>
          Mark all read
        </button>
      </div>
      <div className="flex max-h-[300px] min-h-0 flex-col gap-1.5 overflow-y-auto">
        {notifications.length === 0 && (
          <p className="text-sm text-[var(--muted)]">No notifications yet.</p>
        )}
        {notifications.map((n) => (
          <button
            key={n.id}
            onClick={() => setExpanded(expanded === n.id ? null : n.id)}
            className={`slide-in rounded-lg px-3 py-2 text-left text-xs ${
              n.read ? "bg-transparent" : "bg-[var(--surface-2)]"
            }`}
          >
            <div className="flex items-start gap-2">
              <span aria-hidden className="mt-0.5 text-[var(--muted)]">{KIND_ICON[n.kind] ?? "•"}</span>
              <div className="min-w-0 flex-1">
                <div className="font-medium text-[var(--ink)]">{n.title}</div>
                <div className="text-[var(--ink-2)]">{n.body}</div>
                {expanded === n.id && n.reasoning && (
                  <div className="mt-1.5 rounded bg-[var(--surface)] p-2 leading-relaxed text-[var(--ink-2)]">
                    <b>AI reasoning:</b> {n.reasoning}
                  </div>
                )}
              </div>
              <span className="num shrink-0 text-[10px] text-[var(--muted)]">
                {new Date(n.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
              </span>
            </div>
          </button>
        ))}
      </div>
    </section>
  );
}
