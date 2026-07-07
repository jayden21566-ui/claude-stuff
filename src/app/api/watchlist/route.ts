import { NextResponse } from "next/server";
import { z } from "zod";
import { getEngine } from "@/lib/engine";
import { getStore } from "@/lib/store";

export const dynamic = "force-dynamic";

/** Watchlist enriched with live quote data and AI confidence per symbol. */
export async function GET() {
  const engine = getEngine();
  const store = getStore();
  const list = store.getWatchlist();
  const snaps = await engine
    .getProvider()
    .snapshots(list.map((w) => w.symbol))
    .catch(() => new Map());
  const opps = engine.getOpportunities();

  const rows = list.map((w) => {
    const s = snaps.get(w.symbol);
    const opp = opps.find((o) => o.symbol === w.symbol);
    const changePct =
      s && s.prevClose ? ((s.quote.last - s.prevClose) / s.prevClose) * 100 : 0;
    const sessionSoFar = s?.candles1m ?? [];
    const relVol =
      s && s.meta.avgDailyVolume > 0 && sessionSoFar.length > 0
        ? s.dayVolume / (s.meta.avgDailyVolume * Math.max(0.05, sessionSoFar.length / 390))
        : 0;
    return {
      symbol: w.symbol,
      pinned: w.pinned,
      price: s?.quote.last ?? null,
      changePct: +changePct.toFixed(2),
      volume: s?.dayVolume ?? null,
      relVol: +relVol.toFixed(1),
      confidence: opp?.confidence ?? null,
      direction: opp?.direction ?? null,
    };
  });
  // Pinned first, then by confidence.
  rows.sort((a, b) =>
    a.pinned !== b.pinned ? (a.pinned ? -1 : 1) : (b.confidence ?? -1) - (a.confidence ?? -1)
  );
  return NextResponse.json(rows);
}

const bodySchema = z.object({
  symbol: z.string().min(1).max(10).regex(/^[A-Za-z.]+$/),
  action: z.enum(["add", "remove", "pin"]).default("add"),
});

export async function POST(req: Request) {
  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }
  const { symbol, action } = parsed.data;
  const store = getStore();
  const list =
    action === "add" ? store.addToWatchlist(symbol)
    : action === "remove" ? store.removeFromWatchlist(symbol)
    : store.togglePin(symbol);
  return NextResponse.json(list);
}
