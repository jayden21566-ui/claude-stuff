import type { NewsAnalysis, NewsImpact, NewsItem } from "./types";
import { etParts } from "./marketClock";

/**
 * News Intelligence Engine.
 *
 * Sources: Finnhub company/market news when FINNHUB_API_KEY is set; otherwise
 * a deterministic simulated wire (clearly labeled "SimWire") so demo mode has
 * realistic events to analyze. Every item is classified bullish / neutral /
 * bearish with a confidence, expected intraday impact, and rationale derived
 * from transparent keyword/category heuristics — never unexplained.
 */

// ── Classification ────────────────────────────────────────────────────────────

const BULLISH_TERMS = [
  "beats", "beat estimates", "raises guidance", "upgrade", "upgraded",
  "record revenue", "buyback", "approval", "approved", "partnership",
  "contract win", "outperform", "surges", "raises dividend", "strong demand",
];
const BEARISH_TERMS = [
  "misses", "missed estimates", "cuts guidance", "downgrade", "downgraded",
  "investigation", "probe", "lawsuit", "recall", "layoffs", "warns",
  "underperform", "plunges", "halts", "delisting", "bankruptcy", "sec charges",
];

const CATEGORY_VOLATILITY: Record<NewsItem["category"], "low" | "medium" | "high"> = {
  earnings: "high",
  sec_filing: "medium",
  upgrade: "medium",
  downgrade: "medium",
  breaking: "high",
  fed: "high",
  economic_data: "medium",
  press_release: "low",
};

export function analyzeNewsItem(item: NewsItem): NewsAnalysis {
  const text = `${item.headline} ${item.summary}`.toLowerCase();
  const bullHits = BULLISH_TERMS.filter((t) => text.includes(t));
  const bearHits = BEARISH_TERMS.filter((t) => text.includes(t));

  let impact: NewsImpact = "neutral";
  if (bullHits.length > bearHits.length) impact = "bullish";
  else if (bearHits.length > bullHits.length) impact = "bearish";
  if (item.category === "upgrade" && impact === "neutral") impact = "bullish";
  if (item.category === "downgrade" && impact === "neutral") impact = "bearish";

  const signalStrength = Math.abs(bullHits.length - bearHits.length);
  const confidence =
    impact === "neutral" ? 40 : Math.min(90, 55 + signalStrength * 12);

  const catImpact: Record<NewsItem["category"], number> = {
    earnings: 4, breaking: 3, fed: 2.5, downgrade: 2, upgrade: 2,
    sec_filing: 1.5, economic_data: 1.5, press_release: 0.8,
  };
  const expectedIntradayImpactPct =
    impact === "neutral" ? 0.3 : catImpact[item.category] * (impact === "bearish" ? -1 : 1);

  const rationaleBits: string[] = [];
  if (bullHits.length) rationaleBits.push(`bullish language: ${bullHits.slice(0, 3).join(", ")}`);
  if (bearHits.length) rationaleBits.push(`bearish language: ${bearHits.slice(0, 3).join(", ")}`);
  rationaleBits.push(`category "${item.category}" historically drives ${CATEGORY_VOLATILITY[item.category]} intraday volatility`);

  return {
    item,
    impact,
    confidence,
    expectedIntradayImpactPct,
    expectedVolatility: CATEGORY_VOLATILITY[item.category],
    rationale: rationaleBits.join("; "),
  };
}

// ── Simulated wire (demo mode) ────────────────────────────────────────────────

const SIM_TEMPLATES: {
  category: NewsItem["category"];
  headline: (sym: string) => string;
  summary: (sym: string) => string;
}[] = [
  {
    category: "earnings",
    headline: (s) => `${s} beats estimates on record revenue, raises guidance`,
    summary: (s) => `${s} reported quarterly EPS ahead of consensus with record revenue and raised full-year guidance, citing strong demand.`,
  },
  {
    category: "earnings",
    headline: (s) => `${s} misses on revenue, cuts guidance for the year`,
    summary: (s) => `${s} missed estimates on the top line and cut forward guidance, warning of softening demand into year-end.`,
  },
  {
    category: "upgrade",
    headline: (s) => `${s} upgraded to Outperform; price target raised`,
    summary: (s) => `A major bank upgraded ${s} to Outperform and raised its price target, citing margin expansion and share gains.`,
  },
  {
    category: "downgrade",
    headline: (s) => `${s} downgraded on valuation concerns`,
    summary: (s) => `${s} was downgraded this morning with analysts flagging stretched valuation and slowing growth.`,
  },
  {
    category: "breaking",
    headline: (s) => `${s} announces multi-year partnership and contract win`,
    summary: (s) => `${s} announced a strategic partnership including a multi-year supply contract win expected to add to revenue from next quarter.`,
  },
  {
    category: "sec_filing",
    headline: (s) => `${s} files 8-K disclosing $2B buyback authorization`,
    summary: (s) => `An 8-K filed by ${s} discloses a new $2 billion share buyback authorization effective immediately.`,
  },
  {
    category: "fed",
    headline: () => `Fed officials signal patience on rate cuts ahead of CPI`,
    summary: () => `Federal Reserve speakers reiterated a data-dependent stance, keeping rate-cut expectations anchored ahead of this week's inflation data.`,
  },
  {
    category: "economic_data",
    headline: () => `Jobless claims come in below expectations`,
    summary: () => `Weekly initial jobless claims printed below consensus, pointing to continued labor-market resilience.`,
  },
];

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function simulatedNews(universe: string[], count = 12): NewsItem[] {
  const { date } = etParts();
  const rng = mulberry32(hashSeed(`news:${date}`));
  const items: NewsItem[] = [];
  const dayStart = Date.now() - 6 * 3600_000;
  for (let i = 0; i < count; i++) {
    const template = SIM_TEMPLATES[Math.floor(rng() * SIM_TEMPLATES.length)];
    const marketWide = template.category === "fed" || template.category === "economic_data";
    const symbol = marketWide ? null : universe[Math.floor(rng() * universe.length)];
    const sym = symbol ?? "SPX";
    items.push({
      id: `sim-${date}-${i}`,
      symbol,
      headline: template.headline(sym),
      summary: template.summary(sym),
      category: template.category,
      publishedAt: dayStart + Math.floor(rng() * 6 * 3600_000),
      source: "SimWire (simulated)",
    });
  }
  return items.sort((a, b) => b.publishedAt - a.publishedAt);
}

// ── Finnhub live news ─────────────────────────────────────────────────────────

export async function fetchLiveNews(symbols: string[]): Promise<NewsItem[]> {
  const key = process.env.FINNHUB_API_KEY;
  if (!key) return [];
  const today = new Date().toISOString().slice(0, 10);
  const items: NewsItem[] = [];
  try {
    const res = await fetch(
      `https://finnhub.io/api/v1/news?category=general&token=${key}`,
      { cache: "no-store" }
    );
    if (res.ok) {
      const general = (await res.json()) as {
        id: number; headline: string; summary: string; datetime: number; source: string;
      }[];
      for (const g of general.slice(0, 20)) {
        items.push({
          id: `fh-${g.id}`,
          symbol: null,
          headline: g.headline,
          summary: g.summary ?? "",
          category: "breaking",
          publishedAt: g.datetime * 1000,
          source: g.source,
        });
      }
    }
    // Company news for the most-watched symbols (rate-limit friendly subset).
    for (const sym of symbols.slice(0, 5)) {
      const res2 = await fetch(
        `https://finnhub.io/api/v1/company-news?symbol=${sym}&from=${today}&to=${today}&token=${key}`,
        { cache: "no-store" }
      );
      if (!res2.ok) continue;
      const rows = (await res2.json()) as {
        id: number; headline: string; summary: string; datetime: number; source: string;
      }[];
      for (const r of rows.slice(0, 5)) {
        items.push({
          id: `fh-${sym}-${r.id}`,
          symbol: sym,
          headline: r.headline,
          summary: r.summary ?? "",
          category: "press_release",
          publishedAt: r.datetime * 1000,
          source: r.source,
        });
      }
    }
  } catch (err) {
    console.warn("[news] live fetch failed:", (err as Error).message);
  }
  return items.sort((a, b) => b.publishedAt - a.publishedAt);
}
