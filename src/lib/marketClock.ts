import type { MarketStatus, SessionState } from "./types";

/**
 * U.S. equity market session clock (America/New_York).
 *
 * Regular session: 9:30–16:00 ET. Pre-market monitoring starts 8:00 ET,
 * after-hours news monitoring runs until 20:00 ET.
 */

const ET = "America/New_York";

// NYSE full-day holidays (extend annually).
const HOLIDAYS = new Set([
  "2025-01-01", "2025-01-20", "2025-02-17", "2025-04-18", "2025-05-26",
  "2025-06-19", "2025-07-04", "2025-09-01", "2025-11-27", "2025-12-25",
  "2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25",
  "2026-06-19", "2026-07-03", "2026-09-07", "2026-11-26", "2026-12-25",
]);

interface EtParts {
  date: string; // YYYY-MM-DD
  minutes: number; // minutes since midnight ET
  weekday: number; // 0=Sun … 6=Sat
}

export function etParts(now: Date = new Date()): EtParts {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: ET,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hour12: false,
  });
  const parts = Object.fromEntries(
    fmt.formatToParts(now).map((p) => [p.type, p.value])
  ) as Record<string, string>;
  const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: parseInt(parts.hour === "24" ? "0" : parts.hour, 10) * 60 + parseInt(parts.minute, 10),
    weekday: weekdays.indexOf(parts.weekday),
  };
}

export function isTradingDay(dateEt: string, weekday: number): boolean {
  return weekday >= 1 && weekday <= 5 && !HOLIDAYS.has(dateEt);
}

const OPEN_MIN = 9 * 60 + 30;
const CLOSE_MIN = 16 * 60;
const PREMARKET_MIN = 8 * 60;
const AFTERHOURS_END_MIN = 20 * 60;

export function sessionState(now: Date = new Date()): SessionState {
  const { date, minutes, weekday } = etParts(now);
  if (!isTradingDay(date, weekday)) return "closed";
  if (minutes >= OPEN_MIN && minutes < CLOSE_MIN) return "open";
  if (minutes >= PREMARKET_MIN && minutes < OPEN_MIN) return "premarket";
  if (minutes >= CLOSE_MIN && minutes < AFTERHOURS_END_MIN) return "afterhours";
  return "closed";
}

/** Epoch ms for a given ET date + minutes-since-midnight. */
function etTimeToUtcMs(dateEt: string, minutesEt: number): number {
  // Determine the UTC offset in effect for that ET date at noon.
  const probe = new Date(`${dateEt}T12:00:00Z`);
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: ET,
    hour: "2-digit",
    hour12: false,
  });
  const etHourAtNoonUtc = parseInt(fmt.format(probe), 10);
  const offsetHours = 12 - etHourAtNoonUtc; // 4 (EDT) or 5 (EST)
  const [y, m, d] = dateEt.split("-").map(Number);
  return Date.UTC(y, m - 1, d, offsetHours, 0, 0) + minutesEt * 60_000;
}

function nextTradingDayAfter(dateEt: string): string {
  let [y, m, d] = dateEt.split("-").map(Number);
  for (let i = 0; i < 10; i++) {
    const dt = new Date(Date.UTC(y, m - 1, d + 1));
    y = dt.getUTCFullYear();
    m = dt.getUTCMonth() + 1;
    d = dt.getUTCDate();
    const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const weekday = dt.getUTCDay();
    if (isTradingDay(iso, weekday)) return iso;
  }
  return dateEt;
}

export function marketStatus(now: Date = new Date()): MarketStatus {
  const { date, minutes, weekday } = etParts(now);
  const trading = isTradingDay(date, weekday);
  const state = sessionState(now);

  let nextOpen: number | null = null;
  let nextClose: number | null = null;

  if (trading && minutes < OPEN_MIN) {
    nextOpen = etTimeToUtcMs(date, OPEN_MIN);
    nextClose = etTimeToUtcMs(date, CLOSE_MIN);
  } else if (trading && minutes < CLOSE_MIN) {
    nextClose = etTimeToUtcMs(date, CLOSE_MIN);
    nextOpen = etTimeToUtcMs(nextTradingDayAfter(date), OPEN_MIN);
  } else {
    const nextDay = nextTradingDayAfter(date);
    nextOpen = etTimeToUtcMs(nextDay, OPEN_MIN);
    nextClose = etTimeToUtcMs(nextDay, CLOSE_MIN);
  }

  return {
    state,
    tradingDay: trading ? date : nextTradingDayAfter(date),
    nextOpen,
    nextClose,
    isTradingDay: trading,
  };
}

/** Milliseconds since today's 9:30 ET open (negative before open). */
export function msSinceOpen(now: Date = new Date()): number {
  const { date } = etParts(now);
  return now.getTime() - etTimeToUtcMs(date, OPEN_MIN);
}
