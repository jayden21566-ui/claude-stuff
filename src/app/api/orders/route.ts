import { NextResponse } from "next/server";
import { z } from "zod";
import { getEngine } from "@/lib/engine";
import { getStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const engine = getEngine();
  const open = await engine.getBroker().openOrders();
  const history = getStore().getOrders();
  // Merge: open orders (live) + persisted history, de-duplicated by id.
  const seen = new Set(open.map((o) => o.id));
  const all = [...open, ...history.filter((o) => !seen.has(o.id))].sort(
    (a, b) => b.createdAt - a.createdAt
  );
  return NextResponse.json(all.slice(0, 200));
}

const submitSchema = z.object({
  symbol: z.string().min(1).max(10),
  side: z.enum(["buy", "sell"]),
  type: z.enum(["market", "limit", "stop", "stop_limit"]),
  qty: z.number().int().positive().max(100_000),
  limitPrice: z.number().positive().optional(),
  stopPrice: z.number().positive().optional(),
});

export async function POST(req: Request) {
  const parsed = submitSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }
  const p = parsed.data;
  if ((p.type === "limit" || p.type === "stop_limit") && !p.limitPrice) {
    return NextResponse.json({ error: "limitPrice required for limit orders" }, { status: 400 });
  }
  if ((p.type === "stop" || p.type === "stop_limit") && !p.stopPrice) {
    return NextResponse.json({ error: "stopPrice required for stop orders" }, { status: 400 });
  }
  const order = await getEngine().getBroker().submitOrder({
    ...p,
    symbol: p.symbol.toUpperCase(),
    note: "manual",
  });
  getStore().saveOrder(order);
  return NextResponse.json(order);
}

const modifySchema = z.object({
  id: z.string(),
  qty: z.number().int().positive().optional(),
  limitPrice: z.number().positive().optional(),
  stopPrice: z.number().positive().optional(),
});

export async function PATCH(req: Request) {
  const parsed = modifySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }
  const { id, ...patch } = parsed.data;
  const order = await getEngine().getBroker().replaceOrder(id, patch);
  if (!order) return NextResponse.json({ error: "Order not found or not open" }, { status: 404 });
  getStore().saveOrder(order);
  return NextResponse.json(order);
}

export async function DELETE(req: Request) {
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id query param required" }, { status: 400 });
  const order = await getEngine().getBroker().cancelOrder(id);
  if (order) getStore().saveOrder(order);
  return NextResponse.json({ cancelled: true, order });
}
