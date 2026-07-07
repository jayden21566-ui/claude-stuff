/**
 * Core domain types shared by every service in the platform.
 *
 * All monetary values are USD. All timestamps are epoch milliseconds (UTC).
 */

// ── Market data ───────────────────────────────────────────────────────────────

export type DataSource = "simulated" | "polygon" | "alpaca" | "finnhub";

export interface Quote {
  symbol: string;
  last: number;
  bid: number;
  ask: number;
  bidSize: number;
  askSize: number;
  timestamp: number;
  source: DataSource;
}

export interface Candle {
  time: number; // epoch ms of bar open
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export type CandleInterval = "1m" | "5m" | "15m" | "1d";

export interface SymbolMeta {
  symbol: string;
  name: string;
  sector: string;
  industry: string;
  marketCap: number;
  float: number;
  shortInterestPct: number | null;
  avgDailyVolume: number;
}

/** Full real-time snapshot of a symbol, refreshed on every scanner tick. */
export interface Snapshot {
  meta: SymbolMeta;
  quote: Quote;
  dayOpen: number;
  dayHigh: number;
  dayLow: number;
  prevClose: number;
  dayVolume: number;
  vwap: number;
  halted: boolean;
  candles1m: Candle[]; // today's session, oldest first
}

// ── Market session ────────────────────────────────────────────────────────────

export type SessionState = "premarket" | "open" | "afterhours" | "closed";

export interface MarketStatus {
  state: SessionState;
  /** ISO date (YYYY-MM-DD) of the current/next trading day in ET. */
  tradingDay: string;
  nextOpen: number | null;
  nextClose: number | null;
  isTradingDay: boolean;
}

// ── Technical analysis ────────────────────────────────────────────────────────

export interface Indicators {
  vwap: number;
  ema9: number;
  ema20: number;
  ema50: number;
  ema200: number;
  rsi14: number;
  macd: { macd: number; signal: number; histogram: number };
  atr14: number;
  relativeVolume: number;
  support: number;
  resistance: number;
  trend: "up" | "down" | "sideways";
  maAligned: "bullish" | "bearish" | "mixed";
  momentumScore: number; // 0..100
  volatilityScore: number; // 0..100
  breakoutStrength: number; // 0..100
  pullbackQuality: number; // 0..100
  openingRange: { high: number; low: number; broken: "up" | "down" | null };
}

// ── Scanner ───────────────────────────────────────────────────────────────────

export type SignalType =
  | "gap_up"
  | "gap_down"
  | "breakout"
  | "breakdown"
  | "opening_range_breakout"
  | "vwap_reclaim"
  | "vwap_rejection"
  | "ma_crossover"
  | "momentum_reversal"
  | "volume_spike"
  | "unusual_activity"
  | "new_intraday_high"
  | "new_intraday_low"
  | "consolidation_breakout"
  | "pullback"
  | "trend_continuation";

export interface ScannerSignal {
  symbol: string;
  type: SignalType;
  direction: "long" | "short";
  strength: number; // 0..100
  description: string;
  detectedAt: number;
}

export interface ScannerResult {
  symbol: string;
  signals: ScannerSignal[];
  indicators: Indicators;
  snapshot: Snapshot;
  rank: number;
}

// ── News ──────────────────────────────────────────────────────────────────────

export type NewsImpact = "bullish" | "neutral" | "bearish";

export interface NewsItem {
  id: string;
  symbol: string | null; // null = market-wide
  headline: string;
  summary: string;
  category:
    | "earnings"
    | "sec_filing"
    | "upgrade"
    | "downgrade"
    | "breaking"
    | "fed"
    | "economic_data"
    | "press_release";
  publishedAt: number;
  source: string;
}

export interface NewsAnalysis {
  item: NewsItem;
  impact: NewsImpact;
  confidence: number; // 0..100
  expectedIntradayImpactPct: number;
  expectedVolatility: "low" | "medium" | "high";
  rationale: string;
}

// ── AI decision engine ────────────────────────────────────────────────────────

export interface TradePlan {
  entry: number;
  stopLoss: number;
  takeProfit: number;
  riskRewardRatio: number;
  shares: number;
  riskAmount: number;
}

export interface Opportunity {
  id: string;
  symbol: string;
  direction: "long" | "short";
  setup: SignalType;
  recommendation: "trade" | "no_trade";
  confidence: number; // 0..100
  estimatedProbability: number; // 0..1
  plan: TradePlan | null;
  explanation: string;
  technicalReasoning: string;
  riskExplanation: string;
  marketContext: string;
  reasonsFor: string[];
  reasonsAgainst: string[];
  invalidatingConditions: string[];
  managementPlan: string;
  newsSummary: string | null;
  indicators: Indicators;
  createdAt: number;
  factors: Record<string, number>;
}

// ── Risk management ───────────────────────────────────────────────────────────

export interface RiskSettings {
  accountSize: number;
  riskPerTradePct: number; // default 1
  maxDailyLossPct: number; // default 2
  maxTradesPerDay: number; // default 3
  maxOpenPositions: number; // default 2
}

export interface RiskCheck {
  approved: boolean;
  shares: number;
  riskAmount: number;
  reasons: string[];
}

// ── Orders & positions (paper only) ───────────────────────────────────────────

export type OrderType = "market" | "limit" | "stop" | "stop_limit";
export type OrderSide = "buy" | "sell";
export type OrderStatus = "pending" | "filled" | "cancelled" | "rejected";

export interface Order {
  id: string;
  symbol: string;
  side: OrderSide;
  type: OrderType;
  qty: number;
  limitPrice: number | null;
  stopPrice: number | null;
  status: OrderStatus;
  filledPrice: number | null;
  filledAt: number | null;
  createdAt: number;
  cancelledAt: number | null;
  opportunityId: string | null;
  note: string | null;
  paper: true; // structurally enforced: every order in this system is paper
}

export interface Position {
  id: string;
  symbol: string;
  direction: "long" | "short";
  qty: number;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  openedAt: number;
  opportunityId: string | null;
  confidence: number;
  // live-updated
  currentPrice: number;
  unrealizedPnl: number;
  unrealizedPnlPct: number;
  riskLevel: "low" | "elevated" | "high";
  paper: true;
}

export interface ClosedTrade {
  id: string;
  symbol: string;
  direction: "long" | "short";
  qty: number;
  entryPrice: number;
  exitPrice: number;
  stopLoss: number;
  takeProfit: number;
  openedAt: number;
  closedAt: number;
  pnl: number;
  pnlPct: number;
  exitReason: "stop_loss" | "take_profit" | "manual" | "eod_close";
  confidence: number;
  opportunityId: string | null;
}

export interface AccountState {
  equity: number;
  cash: number;
  buyingPower: number;
  startOfDayEquity: number;
  realizedPnlToday: number;
  unrealizedPnl: number;
  tradesToday: number;
  paper: true;
}

// ── Journal ───────────────────────────────────────────────────────────────────

export interface JournalEntry {
  id: string;
  date: string; // YYYY-MM-DD (ET trading day)
  symbol: string;
  direction: "long" | "short";
  entryPrice: number;
  exitPrice: number;
  shares: number;
  stopLoss: number;
  takeProfit: number;
  pnl: number;
  pnlPct: number;
  exitReason: string;
  confidence: number;
  holdTimeMs: number;
  indicatorsAtEntry: Indicators | null;
  newsSummary: string | null;
  aiReasoning: string;
  userNotes: string;
  screenshotUrl: string | null; // placeholder for future chart snapshots
  createdAt: number;
}

// ── Analytics ─────────────────────────────────────────────────────────────────

export interface PerformanceStats {
  totalTrades: number;
  winRate: number;
  avgWinner: number;
  avgLoser: number;
  profitFactor: number;
  expectancy: number;
  largestGain: number;
  largestLoss: number;
  maxDrawdown: number;
  avgHoldTimeMs: number;
  dailyPnl: { date: string; pnl: number }[];
  weeklyPnl: { week: string; pnl: number }[];
  monthlyPnl: { month: string; pnl: number }[];
  equityCurve: { time: number; equity: number }[];
}

// ── End-of-day review ─────────────────────────────────────────────────────────

export interface EodReview {
  id: string;
  date: string;
  summary: string;
  bestTrades: { symbol: string; pnl: number; note: string }[];
  worstTrades: { symbol: string; pnl: number; note: string }[];
  mistakes: string[];
  missedOpportunities: { symbol: string; setup: string; confidence: number }[];
  riskManagementScore: number; // 0..100
  disciplineScore: number; // 0..100
  suggestions: string[];
  createdAt: number;
}

// ── Notifications ─────────────────────────────────────────────────────────────

export type NotificationKind =
  | "setup"
  | "breakout"
  | "volume_spike"
  | "news"
  | "order_filled"
  | "stop_triggered"
  | "target_reached"
  | "risk_alert"
  | "daily_loss_limit"
  | "engine";

export interface AppNotification {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  reasoning: string | null;
  symbol: string | null;
  createdAt: number;
  read: boolean;
}

// ── Settings ──────────────────────────────────────────────────────────────────

export interface ScannerFilters {
  minPrice: number;
  minAvgDailyVolume: number;
  minRelativeVolume: number;
  maxSpreadPct: number;
}

export interface UserSettings {
  risk: RiskSettings;
  filters: ScannerFilters;
  minConfidence: number; // reject below this (default 75)
  autoTrade: boolean; // place paper orders automatically for approved setups
  notifications: {
    setups: boolean;
    news: boolean;
    fills: boolean;
    stops: boolean;
    targets: boolean;
    riskAlerts: boolean;
  };
  theme: "dark" | "light";
  timeZone: string;
}

// ── Market overview ───────────────────────────────────────────────────────────

export interface IndexQuote {
  symbol: string;
  name: string;
  value: number;
  changePct: number;
}

export interface MarketOverview {
  indices: IndexQuote[]; // S&P 500, NASDAQ, Dow, Russell 2000, VIX
  sentiment: "risk_on" | "neutral" | "risk_off";
  sentimentReason: string;
  updatedAt: number;
}

// ── Engine status ─────────────────────────────────────────────────────────────

export interface EngineStatus {
  running: boolean;
  dataSource: DataSource;
  broker: "simulated" | "alpaca_paper";
  market: MarketStatus;
  lastScanAt: number | null;
  scanIntervalMs: number;
  universeSize: number;
  candidatesLastScan: number;
  paperOnly: true;
}
