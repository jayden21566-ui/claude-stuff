import { NextResponse } from "next/server";
import { z } from "zod";
import { getEngine } from "@/lib/engine";
import { getStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  getEngine();
  const journal = [...getStore().getJournal()].sort((a, b) => b.createdAt - a.createdAt);
  return NextResponse.json(journal);
}

const notesSchema = z.object({ id: z.string(), notes: z.string().max(10_000) });

export async function PATCH(req: Request) {
  const parsed = notesSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }
  const entry = getStore().updateJournalNotes(parsed.data.id, parsed.data.notes);
  if (!entry) return NextResponse.json({ error: "Journal entry not found" }, { status: 404 });
  return NextResponse.json(entry);
}
