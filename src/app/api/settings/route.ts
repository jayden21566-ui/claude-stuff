import { NextResponse } from "next/server";
import { z } from "zod";
import { getStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(getStore().getSettings());
}

const settingsSchema = z.object({
  risk: z
    .object({
      accountSize: z.number().min(1000).max(100_000_000).optional(),
      riskPerTradePct: z.number().min(0.1).max(5).optional(),
      maxDailyLossPct: z.number().min(0.5).max(10).optional(),
      maxTradesPerDay: z.number().int().min(1).max(50).optional(),
      maxOpenPositions: z.number().int().min(1).max(20).optional(),
    })
    .optional(),
  filters: z
    .object({
      minPrice: z.number().min(0).optional(),
      minAvgDailyVolume: z.number().min(0).optional(),
      minRelativeVolume: z.number().min(0).optional(),
      maxSpreadPct: z.number().min(0.01).max(10).optional(),
    })
    .optional(),
  minConfidence: z.number().min(50).max(100).optional(),
  autoTrade: z.boolean().optional(),
  notifications: z
    .object({
      setups: z.boolean().optional(),
      news: z.boolean().optional(),
      fills: z.boolean().optional(),
      stops: z.boolean().optional(),
      targets: z.boolean().optional(),
      riskAlerts: z.boolean().optional(),
    })
    .optional(),
  theme: z.enum(["dark", "light"]).optional(),
  timeZone: z.string().max(64).optional(),
});

export async function PUT(req: Request) {
  const parsed = settingsSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }
  // zod's deep-partial output merges cleanly with the stored settings.
  const updated = getStore().updateSettings(parsed.data as Parameters<ReturnType<typeof getStore>["updateSettings"]>[0]);
  return NextResponse.json(updated);
}
