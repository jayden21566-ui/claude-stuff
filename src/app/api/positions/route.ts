import { NextResponse } from "next/server";
import { getEngine } from "@/lib/engine";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(await getEngine().getBroker().positions());
}

/** Manually close a position at market. */
export async function DELETE(req: Request) {
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id query param required" }, { status: 400 });
  const order = await getEngine().getBroker().closePosition(id, "manual");
  if (!order) return NextResponse.json({ error: "Position not found" }, { status: 404 });
  return NextResponse.json({ closing: true, order });
}
