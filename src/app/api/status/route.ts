import { NextResponse } from "next/server";
import { getEngine } from "@/lib/engine";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(await getEngine().status());
}

export async function POST(req: Request) {
  const { action } = (await req.json().catch(() => ({}))) as { action?: string };
  const engine = getEngine();
  if (action === "stop") engine.stop();
  else if (action === "start") engine.start();
  return NextResponse.json(await engine.status());
}
