import {
  configuredBroker,
  configuredDataSource,
  DEFAULT_SCAN_INTERVAL_MS,
  MAX_SCAN_INTERVAL_MS,
  MIN_SCAN_INTERVAL_MS,
} from "./config";
import { createProvider, type MarketDataProvider } from "./providers";
import { createBroker, type Broker } from "./broker";
import { getStore } from "./store";
import { eventBus } from "./events";
import { runScan } from "./scanner";
import { evaluateOpportunity } from "./decisionEngine";
import { checkRisk } from "./riskEngine";
import { analyzeNewsItem, fetchLiveNews, simulatedNews } from "./news";
import { computeStats } from "./analytics";
import { buildEodReview } from "./eodReview";
import { etParts, marketStatus, msSinceOpen } from "./marketClock";
import type {
  AppNotification,
  Candle,
  ClosedTrade,
  EngineStatus,
  JournalEntry,
  MarketOverview,
  NewsAnalysis,
  NotificationKind,
  Opportunity,
  Position,
  ScannerResult,
} from "./types";

/**
 * Trading Engine — the orchestrator.
 *
 * Runs a continuous scan loop (5–15s, provider-rate-limit aware):
 *   market data → technical analysis → scanner → news → AI decision →
 *   risk gate → paper broker → position monitoring → journal/analytics.
 *
 * Publishes every state change on the event bus for the SSE dashboard feed.
 * Paper trading only: the broker layer is structurally incapable of touching
 * a live endpoint.
 */

const SESSION_MS = 6.5 * 3600_000;

let idSeq = 0;
const nid = (p: string) => `${p}-${Date.now().toString(36)}-${(idSeq++ % 1e6).toString(36)}`;

export class TradingEngine {
  private provider: MarketDataProvider;
  private broker: Broker;
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private ticking = false;

  private universeSymbols: string[] = [];
  private dailyCache = new Map<string, Candle[]>();
  private dailyCacheDay = "";

  private lastScanAt: number | null = null;
  private lastNewsAt = 0;
  private lastOverviewAt = 0;

  private scannerResults: ScannerResult[] = [];
  private opportunities: Opportunity[] = [];
  private opportunityLog: Opportunity[] = []; // today's full log (for EOD review)
  private oppById = new Map<string, Opportunity>();
  private newsAnalyses: NewsAnalysis[] = [];
  private overview: MarketOverview | null = null;
  private currentDay = "";
  private eodGeneratedFor = "";
  private dailyLossNotified = false;
  private lastSetupNotification = new Map<string, number>();

  readonly scanIntervalMs: number;

  constructor() {
    this.provider = createProvider();
    const settings = getStore().getSettings();
    this.broker = createBroker(configuredBroker(), settings.risk.accountSize);
    // Respect provider rate limits: slow providers get the widest interval.
    this.scanIntervalMs =
      this.provider.name === "polygon" || this.provider.name === "finnhub"
        ? MAX_SCAN_INTERVAL_MS
        : this.provider.name === "simulated"
          ? Math.max(MIN_SCAN_INTERVAL_MS, DEFAULT_SCAN_INTERVAL_MS - 5000)
          : DEFAULT_SCAN_INTERVAL_MS;
  }

  // ── Lifecycle ──────────────────────────────────────────────────────────────

  start(): void {
    if (this.running) return;
    this.running = true;
    this.notify("engine", "Engine started",
      `Scanning with the ${this.provider.name} data source every ${Math.round(this.scanIntervalMs / 1000)}s. Broker: ${this.broker.kind} (paper only).`,
      null, null);
    const loop = async () => {
      if (!this.running) return;
      try {
        await this.tick();
      } catch (err) {
        console.error("[engine] tick failed:", err);
      }
      this.timer = setTimeout(loop, this.scanIntervalMs);
    };
    void loop();
  }

  stop(): void {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.notify("engine", "Engine stopped", "Real-time scanning paused.", null, null);
    this.publishStatus();
  }

  isRunning(): boolean {
    return this.running;
  }

  async status(): Promise<EngineStatus> {
    return {
      running: this.running,
      dataSource: this.provider.name as EngineStatus["dataSource"],
      broker: this.broker.kind,
      market: marketStatus(),
      lastScanAt: this.lastScanAt,
      scanIntervalMs: this.scanIntervalMs,
      universeSize: this.universeSymbols.length,
      candidatesLastScan: this.scannerResults.length,
      paperOnly: true,
    };
  }

  // ── Accessors for API routes ───────────────────────────────────────────────

  getOpportunities(): Opportunity[] {
    return this.opportunities;
  }
  getScannerResults(): ScannerResult[] {
    return this.scannerResults;
  }
  getNews(): NewsAnalysis[] {
    return this.newsAnalyses;
  }
  getOverview(): MarketOverview | null {
    return this.overview;
  }
  getBroker(): Broker {
    return this.broker;
  }
  getProvider(): MarketDataProvider {
    return this.provider;
  }

  // ── Main loop ──────────────────────────────────────────────────────────────

  private async tick(): Promise<void> {
    if (this.ticking) return; // never overlap slow ticks
    this.ticking = true;
    try {
      const status = marketStatus();
      const { date } = etParts();

      // New trading day rollover.
      if (date !== this.currentDay) {
        this.currentDay = date;
        this.broker.startNewDay();
        this.opportunityLog = [];
        this.dailyLossNotified = false;
        this.eodGeneratedFor = "";
      }

      // Universe (cached per process; refresh when empty).
      if (this.universeSymbols.length === 0) {
        this.universeSymbols = await this.provider.universe();
      }

      // ── Market data refresh ──
      const snapshots = await this.provider.snapshots(this.universeSymbols);

      // Daily candles for higher-timeframe context (cached per day).
      if (this.dailyCacheDay !== date) {
        this.dailyCache.clear();
        this.dailyCacheDay = date;
      }
      for (const sym of this.universeSymbols.slice(0, 60)) {
        if (!this.dailyCache.has(sym)) {
          this.dailyCache.set(sym, await this.provider.candles(sym, "1d", 60).catch(() => []));
        }
      }

      // ── Market overview (every ~30s) ──
      if (Date.now() - this.lastOverviewAt > 30_000) {
        await this.refreshOverview();
      }

      // ── News (every ~2 min; continues after hours) ──
      if (Date.now() - this.lastNewsAt > 120_000) {
        await this.refreshNews();
      }

      // ── Scanner ──
      const settings = getStore().getSettings();
      const sessionProgress = Math.max(0.02, Math.min(1, msSinceOpen() / SESSION_MS));
      this.scannerResults = runScan({
        snapshots,
        dailyCandles: this.dailyCache,
        filters: settings.filters,
        sessionProgress,
      });
      this.lastScanAt = Date.now();

      // ── Sector strength from today's tape ──
      const sectorMoves = new Map<string, { sum: number; n: number }>();
      for (const s of snapshots.values()) {
        if (!s.prevClose) continue;
        const chg = ((s.quote.last - s.prevClose) / s.prevClose) * 100;
        const cur = sectorMoves.get(s.meta.sector) ?? { sum: 0, n: 0 };
        cur.sum += chg;
        cur.n += 1;
        sectorMoves.set(s.meta.sector, cur);
      }

      // ── AI decision engine on top candidates ──
      const account = await this.broker.account();
      const positions = await this.broker.positions();
      const fresh: Opportunity[] = [];
      for (const candidate of this.scannerResults.slice(0, 10)) {
        const sec = sectorMoves.get(candidate.snapshot.meta.sector);
        const sectorStrength = sec && sec.n > 0 ? Math.max(-100, Math.min(100, (sec.sum / sec.n) * 40)) : 0;
        const opp = evaluateOpportunity({
          candidate,
          overview: this.overview,
          news: this.newsAnalyses.filter(
            (n) => n.item.symbol === candidate.symbol || n.item.symbol === null
          ),
          sectorStrength,
          risk: settings.risk,
          minConfidence: settings.minConfidence,
          equity: account.equity,
        });
        fresh.push(opp);
        this.oppById.set(opp.id, opp);
      }
      this.opportunities = fresh;
      this.opportunityLog.push(...fresh.filter((o) => o.recommendation === "trade"));
      if (this.opportunityLog.length > 400) this.opportunityLog = this.opportunityLog.slice(-400);
      eventBus.publish("opportunities", this.opportunities);
      eventBus.publish("scanner", this.serializeScanner());

      // ── High-confidence setup notifications (throttled per symbol) ──
      if (settings.notifications.setups) {
        for (const opp of fresh) {
          if (opp.recommendation !== "trade") continue;
          const lastAt = this.lastSetupNotification.get(opp.symbol) ?? 0;
          if (Date.now() - lastAt < 10 * 60_000) continue;
          this.lastSetupNotification.set(opp.symbol, Date.now());
          this.notify("setup",
            `${opp.confidence}% setup: ${opp.symbol} ${opp.direction.toUpperCase()}`,
            `${opp.setup.replaceAll("_", " ")} — entry ${opp.plan?.entry}, stop ${opp.plan?.stopLoss}, target ${opp.plan?.takeProfit} (${opp.plan?.riskRewardRatio}R)`,
            opp.explanation, opp.symbol);
        }
      }

      // ── Auto paper-trading (only while the market is open) ──
      if (settings.autoTrade && status.state === "open") {
        await this.autoTrade(fresh, account, positions);
      }

      // ── Broker fills & position marks ──
      const quotes = new Map([...snapshots].map(([sym, s]) => [sym, s.quote]));
      const fills = await this.broker.onQuotes(quotes);
      for (const fill of fills) await this.handleFill(fill);

      // ── Position monitoring: stops, targets, risk, thesis ──
      await this.monitorPositions(snapshots, settings.notifications);

      // ── Daily loss guard notification ──
      const acct = await this.broker.account();
      const lossSoFar = acct.startOfDayEquity - (acct.equity + 0);
      const limit = acct.startOfDayEquity * (settings.risk.maxDailyLossPct / 100);
      if (lossSoFar >= limit && !this.dailyLossNotified) {
        this.dailyLossNotified = true;
        this.notify("daily_loss_limit", "Daily loss limit reached",
          `Down $${lossSoFar.toFixed(0)} — the ${settings.risk.maxDailyLossPct}% daily drawdown limit is hit. No new trades will be opened today.`,
          "Risk engine blocks all new entries once the daily loss limit is reached. Capital preservation takes priority over any setup.", null);
      }

      // ── End of day: flatten and review ──
      if (status.state !== "open" && this.eodGeneratedFor !== date &&
          status.isTradingDay && etParts().minutes >= 16 * 60) {
        await this.endOfDay(date);
      }

      eventBus.publish("positions", await this.broker.positions());
      eventBus.publish("orders", await this.broker.openOrders());
      eventBus.publish("account", await this.broker.account());
      this.publishStatus();
    } finally {
      this.ticking = false;
    }
  }

  // ── Sub-systems ────────────────────────────────────────────────────────────

  private async refreshOverview(): Promise<void> {
    try {
      const indices = await this.provider.indexQuotes();
      const breadth = indices
        .filter((i) => !i.symbol.startsWith("VIX"))
        .reduce((a, i) => a + i.changePct, 0) / Math.max(1, indices.length - 1);
      const vix = indices.find((i) => i.symbol.startsWith("VIX"));
      const sentiment: MarketOverview["sentiment"] =
        breadth > 0.35 && (!vix || vix.value < 20) ? "risk_on"
        : breadth < -0.35 || (vix ? vix.value > 25 : false) ? "risk_off"
        : "neutral";
      this.overview = {
        indices,
        sentiment,
        sentimentReason:
          `index breadth ${breadth >= 0 ? "+" : ""}${breadth.toFixed(2)}%` +
          (vix ? `, VIX at ${vix.value.toFixed(1)}` : ""),
        updatedAt: Date.now(),
      };
      this.lastOverviewAt = Date.now();
      eventBus.publish("overview", this.overview);
    } catch (err) {
      console.warn("[engine] overview refresh failed:", (err as Error).message);
    }
  }

  private async refreshNews(): Promise<void> {
    try {
      const live = await fetchLiveNews(this.universeSymbols);
      const items = live.length ? live : simulatedNews(this.universeSymbols);
      this.newsAnalyses = items.map(analyzeNewsItem);
      this.lastNewsAt = Date.now();
      eventBus.publish("news", this.newsAnalyses);

      const settings = getStore().getSettings();
      if (settings.notifications.news) {
        const watch = new Set(getStore().getWatchlist().map((w) => w.symbol));
        const held = new Set((await this.broker.positions()).map((p) => p.symbol));
        for (const n of this.newsAnalyses.slice(0, 4)) {
          if (n.impact === "neutral") continue;
          const sym = n.item.symbol;
          if (sym && !watch.has(sym) && !held.has(sym)) continue;
          const key = `news:${n.item.id}`;
          if (this.lastSetupNotification.has(key)) continue;
          this.lastSetupNotification.set(key, Date.now());
          this.notify("news",
            `${n.impact.toUpperCase()} news${sym ? `: ${sym}` : " (market-wide)"}`,
            n.item.headline, n.rationale, sym);
        }
      }
    } catch (err) {
      console.warn("[engine] news refresh failed:", (err as Error).message);
    }
  }

  private async autoTrade(
    opportunities: Opportunity[],
    account: Awaited<ReturnType<Broker["account"]>>,
    positions: Position[]
  ): Promise<void> {
    const settings = getStore().getSettings();
    for (const opp of opportunities) {
      if (opp.recommendation !== "trade" || !opp.plan) continue;
      const check = checkRisk(opp, settings.risk, account, positions);
      if (!check.approved) continue;

      const order = await this.broker.submitOrder({
        symbol: opp.symbol,
        side: opp.direction === "long" ? "buy" : "sell",
        type: "market",
        qty: check.shares,
        opportunityId: opp.id,
        direction: opp.direction,
        stopLoss: opp.plan.stopLoss,
        takeProfit: opp.plan.takeProfit,
        confidence: opp.confidence,
        note: `auto:${opp.setup}`,
      });
      getStore().saveOrder(order);
      // One new entry per tick keeps risk checks honest against fresh state.
      break;
    }
  }

  private async handleFill(fill: Awaited<ReturnType<Broker["onQuotes"]>>[number]): Promise<void> {
    const settings = getStore().getSettings();
    getStore().saveOrder(fill.order);

    if (fill.position && settings.notifications.fills) {
      this.notify("order_filled",
        `Filled: ${fill.order.side.toUpperCase()} ${fill.order.qty} ${fill.order.symbol} @ ${fill.order.filledPrice}`,
        `Position opened (${fill.position.direction}), stop ${fill.position.stopLoss}, target ${fill.position.takeProfit}.`,
        this.oppById.get(fill.order.opportunityId ?? "")?.explanation ?? null,
        fill.order.symbol);
    }

    if (fill.closed) {
      const { position: pos, exitPrice, pnl, reason } = fill.closed;
      const trade: ClosedTrade = {
        id: nid("trd"),
        symbol: pos.symbol,
        direction: pos.direction,
        qty: pos.qty,
        entryPrice: pos.entryPrice,
        exitPrice,
        stopLoss: pos.stopLoss,
        takeProfit: pos.takeProfit,
        openedAt: pos.openedAt,
        closedAt: Date.now(),
        pnl,
        pnlPct: +((pnl / (pos.entryPrice * pos.qty)) * 100).toFixed(2),
        exitReason: reason,
        confidence: pos.confidence,
        opportunityId: pos.opportunityId,
      };
      getStore().saveClosedTrade(trade);
      this.journalTrade(trade);

      const kind: NotificationKind =
        reason === "stop_loss" ? "stop_triggered" : reason === "take_profit" ? "target_reached" : "order_filled";
      const wants =
        reason === "stop_loss" ? settings.notifications.stops
        : reason === "take_profit" ? settings.notifications.targets
        : settings.notifications.fills;
      if (wants) {
        this.notify(kind,
          `${reason === "stop_loss" ? "Stop hit" : reason === "take_profit" ? "Target reached" : "Position closed"}: ${pos.symbol} ${pnl >= 0 ? "+" : ""}$${pnl.toFixed(2)}`,
          `Exited ${pos.qty} shares @ ${exitPrice} (${reason.replaceAll("_", " ")}).`,
          this.oppById.get(pos.opportunityId ?? "")?.managementPlan ?? null,
          pos.symbol);
      }
    }
  }

  private journalTrade(trade: ClosedTrade): void {
    const opp = this.oppById.get(trade.opportunityId ?? "");
    const entry: JournalEntry = {
      id: `jr-${trade.id}`,
      date: this.currentDay || etParts().date,
      symbol: trade.symbol,
      direction: trade.direction,
      entryPrice: trade.entryPrice,
      exitPrice: trade.exitPrice,
      shares: trade.qty,
      stopLoss: trade.stopLoss,
      takeProfit: trade.takeProfit,
      pnl: trade.pnl,
      pnlPct: trade.pnlPct,
      exitReason: trade.exitReason,
      confidence: trade.confidence,
      holdTimeMs: trade.closedAt - trade.openedAt,
      indicatorsAtEntry: opp?.indicators ?? null,
      newsSummary: opp?.newsSummary ?? null,
      aiReasoning: opp
        ? `${opp.explanation}\n\nTechnical: ${opp.technicalReasoning}\n\nRisk: ${opp.riskExplanation}\n\nContext: ${opp.marketContext}`
        : "Reasoning unavailable (manual or reconciled trade).",
      userNotes: "",
      screenshotUrl: null,
      createdAt: Date.now(),
    };
    getStore().saveJournalEntry(entry);
  }

  private async monitorPositions(
    snapshots: Map<string, { quote: { last: number }; candles1m: Candle[] }>,
    prefs: { riskAlerts: boolean }
  ): Promise<void> {
    const positions = await this.broker.positions();
    for (const pos of positions) {
      const snap = snapshots.get(pos.symbol);
      const price = snap?.quote.last ?? pos.currentPrice;
      if (!price || !pos.stopLoss || !pos.takeProfit) continue;

      const stopHit =
        pos.direction === "long" ? price <= pos.stopLoss : price >= pos.stopLoss;
      const targetHit =
        pos.direction === "long" ? price >= pos.takeProfit : price <= pos.takeProfit;

      if (stopHit) {
        await this.broker.closePosition(pos.id, "stop_loss");
      } else if (targetHit) {
        await this.broker.closePosition(pos.id, "take_profit");
      } else if (pos.riskLevel === "high" && prefs.riskAlerts) {
        const key = `risk:${pos.id}`;
        if (!this.lastSetupNotification.has(key)) {
          this.lastSetupNotification.set(key, Date.now());
          this.notify("risk_alert",
            `Risk rising on ${pos.symbol}`,
            `Price ${price.toFixed(2)} has used over two-thirds of the stop distance (stop ${pos.stopLoss}).`,
            "Consider tightening the stop or reducing size; the original thesis is close to invalidation.",
            pos.symbol);
        }
      }

      // News-driven thesis check for held positions.
      const contrary = this.newsAnalyses.find(
        (n) =>
          n.item.symbol === pos.symbol &&
          ((pos.direction === "long" && n.impact === "bearish") ||
            (pos.direction === "short" && n.impact === "bullish")) &&
          n.confidence >= 60
      );
      if (contrary) {
        const key = `thesis:${pos.id}:${contrary.item.id}`;
        if (!this.lastSetupNotification.has(key)) {
          this.lastSetupNotification.set(key, Date.now());
          this.notify("news",
            `News challenges the ${pos.symbol} trade thesis`,
            contrary.item.headline, contrary.rationale, pos.symbol);
        }
      }
    }
  }

  private async endOfDay(date: string): Promise<void> {
    this.eodGeneratedFor = date;

    // Flatten any open positions — day trades never hold overnight.
    const open = await this.broker.positions();
    for (const pos of open) await this.broker.closePosition(pos.id, "eod_close");
    if (open.length) {
      // Let the simulator process the closes on current quotes.
      await this.broker.onQuotes(new Map()).then(async (fills) => {
        for (const f of fills) await this.handleFill(f);
      });
    }

    const store = getStore();
    const account = await this.broker.account();
    const review = buildEodReview(
      date,
      store.getJournal(),
      this.opportunityLog,
      store.getSettings().risk,
      account.startOfDayEquity
    );
    store.saveEodReview(review);
    this.notify("engine", `End-of-day review ready (${date})`, review.summary,
      review.suggestions.join(" "), null);
  }

  // ── Utilities ──────────────────────────────────────────────────────────────

  private serializeScanner() {
    return this.scannerResults.slice(0, 25).map((r) => ({
      symbol: r.symbol,
      rank: r.rank,
      price: r.snapshot.quote.last,
      changePct: r.snapshot.prevClose
        ? +(((r.snapshot.quote.last - r.snapshot.prevClose) / r.snapshot.prevClose) * 100).toFixed(2)
        : 0,
      relVol: +r.indicators.relativeVolume.toFixed(1),
      signals: r.signals.slice(0, 3).map((s) => ({
        type: s.type,
        direction: s.direction,
        strength: s.strength,
        description: s.description,
      })),
    }));
  }

  private notify(
    kind: NotificationKind,
    title: string,
    body: string,
    reasoning: string | null,
    symbol: string | null
  ): void {
    const n: AppNotification = {
      id: nid("ntf"),
      kind, title, body, reasoning, symbol,
      createdAt: Date.now(),
      read: false,
    };
    getStore().saveNotification(n);
    eventBus.publish("notification", n);
  }

  private publishStatus(): void {
    void this.status().then((s) => eventBus.publish("status", s));
  }

  /** Stats helper used by the analytics API. */
  performanceStats() {
    const store = getStore();
    return computeStats(store.getJournal(), store.getSettings().risk.accountSize);
  }
}

// ── Singleton (survives HMR and route-module isolation) ──────────────────────

const g = globalThis as unknown as { __tradingEngine?: TradingEngine };

export function getEngine(): TradingEngine {
  if (!g.__tradingEngine) {
    g.__tradingEngine = new TradingEngine();
    g.__tradingEngine.start(); // continuous monitoring starts with the server
  }
  return g.__tradingEngine;
}
