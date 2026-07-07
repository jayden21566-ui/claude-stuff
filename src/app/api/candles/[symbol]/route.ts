import { NextResponse } from "next/server";
import { getEngine } from "@/lib/engine";
import type { CandleInterval } from "@/lib/types";

export const dynamic = "force-dynamic";

const INTERVALS = new Set(["1m", "5m", "15m", "1d"]);

export async function GET(
  req: Request,
  { params }: { params: Promise<{ symbol: string }> }
) {
  const { symbol } = await params;
  const { searchParams } = new URL(req.url);
  const interval = (searchParams.get("interval") ?? "1m") as CandleInterval;
  if (!INTERVALS.has(interval)) {
    return NextResponse.json({ error: "interval must be 1m|5m|15m|1d" }, { status: 400 });
  }
  const limit = Math.min(500, Math.max(10, Number(searchParams.get("limit") ?? 390)));
  const candles = await getEngine()
    .getProvider()
    .candles(symbol.toUpperCase(), interval, limit)
    .catch(() => []);
  return NextResponse.json(candles);
}
