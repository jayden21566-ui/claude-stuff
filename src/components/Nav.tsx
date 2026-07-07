"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLive } from "./LiveContext";

const LINKS = [
  { href: "/", label: "Dashboard", icon: "◧" },
  { href: "/positions", label: "Positions", icon: "▤" },
  { href: "/orders", label: "Orders", icon: "≡" },
  { href: "/journal", label: "Journal", icon: "✎" },
  { href: "/analytics", label: "Analytics", icon: "∿" },
  { href: "/review", label: "EOD Review", icon: "◑" },
  { href: "/settings", label: "Settings", icon: "⚙" },
];

export function Nav() {
  const pathname = usePathname();
  const { notifications } = useLive();
  const unread = notifications.filter((n) => !n.read).length;

  return (
    <nav className="sticky top-0 hidden h-screen w-52 shrink-0 flex-col border-r border-[var(--hairline)] bg-[var(--surface)] md:flex">
      <div className="px-4 py-5">
        <div className="text-sm font-semibold tracking-wide">AI DAY TRADER</div>
        <div className="mt-1 inline-block rounded bg-[var(--surface-2)] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--warn)]">
          Paper trading only
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-0.5 px-2">
        {LINKS.map((l) => {
          const active = pathname === l.href;
          return (
            <Link
              key={l.href}
              href={l.href}
              className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors ${
                active
                  ? "bg-[var(--surface-2)] text-[var(--ink)]"
                  : "text-[var(--ink-2)] hover:bg-[var(--surface-2)] hover:text-[var(--ink)]"
              }`}
            >
              <span aria-hidden className="w-4 text-center">{l.icon}</span>
              {l.label}
              {l.label === "Dashboard" && unread > 0 && (
                <span className="num ml-auto rounded-full bg-[var(--accent)] px-1.5 text-[10px] font-semibold text-white">
                  {unread > 99 ? "99+" : unread}
                </span>
              )}
            </Link>
          );
        })}
      </div>
      <div className="px-4 py-4 text-[10px] leading-relaxed text-[var(--muted)]">
        Simulated / paper trades only. Not investment advice. No live orders are
        ever placed.
      </div>
    </nav>
  );
}
