import { NextResponse } from "next/server";
import { getEngine } from "@/lib/engine";
import { getStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  getEngine();
  const reviews = [...getStore().getEodReviews()].sort((a, b) => (a.date < b.date ? 1 : -1));
  return NextResponse.json(reviews);
}
