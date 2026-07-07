import { NextResponse } from "next/server";
import { getEngine } from "@/lib/engine";

export const dynamic = "force-dynamic";

export async function GET() {
  const results = getEngine().getScannerResults();
  return NextResponse.json(
    results.slice(0, 25).map((r) => ({
      symbol: r.symbol,
      rank: r.rank,
      price: r.snapshot.quote.last,
      changePct: r.snapshot.prevClose
        ? +(((r.snapshot.quote.last - r.snapshot.prevClose) / r.snapshot.prevClose) * 100).toFixed(2)
        : 0,
      relVol: +r.indicators.relativeVolume.toFixed(1),
      signals: r.signals.slice(0, 3),
    }))
  );
}
