import { NextResponse } from "next/server";
import { getEngine } from "@/lib/engine";
import { getStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  getEngine();
  return NextResponse.json(getStore().getNotifications());
}

/** Mark all notifications as read. */
export async function POST() {
  getStore().markNotificationsRead();
  return NextResponse.json({ ok: true });
}
