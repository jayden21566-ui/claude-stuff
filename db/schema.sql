-- PostgreSQL schema for production deployments.
-- The default JSON file store maps 1:1 onto these tables; point DATABASE_URL
-- at a database loaded with this schema when moving beyond single-node demos.

CREATE TABLE IF NOT EXISTS settings (
  id            INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  payload       JSONB NOT NULL,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS watchlist (
  symbol        TEXT PRIMARY KEY,
  pinned        BOOLEAN NOT NULL DEFAULT FALSE,
  added_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS orders (
  id            TEXT PRIMARY KEY,
  symbol        TEXT NOT NULL,
  side          TEXT NOT NULL CHECK (side IN ('buy','sell')),
  type          TEXT NOT NULL CHECK (type IN ('market','limit','stop','stop_limit')),
  qty           INTEGER NOT NULL CHECK (qty > 0),
  limit_price   NUMERIC(12,4),
  stop_price    NUMERIC(12,4),
  status        TEXT NOT NULL CHECK (status IN ('pending','filled','cancelled','rejected')),
  filled_price  NUMERIC(12,4),
  filled_at     TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL,
  cancelled_at  TIMESTAMPTZ,
  opportunity_id TEXT,
  note          TEXT,
  paper         BOOLEAN NOT NULL DEFAULT TRUE CHECK (paper = TRUE)  -- structural paper-only guarantee
);
CREATE INDEX IF NOT EXISTS idx_orders_symbol ON orders (symbol);
CREATE INDEX IF NOT EXISTS idx_orders_created ON orders (created_at DESC);

CREATE TABLE IF NOT EXISTS closed_trades (
  id            TEXT PRIMARY KEY,
  symbol        TEXT NOT NULL,
  direction     TEXT NOT NULL CHECK (direction IN ('long','short')),
  qty           INTEGER NOT NULL,
  entry_price   NUMERIC(12,4) NOT NULL,
  exit_price    NUMERIC(12,4) NOT NULL,
  stop_loss     NUMERIC(12,4) NOT NULL,
  take_profit   NUMERIC(12,4) NOT NULL,
  opened_at     TIMESTAMPTZ NOT NULL,
  closed_at     TIMESTAMPTZ NOT NULL,
  pnl           NUMERIC(14,2) NOT NULL,
  pnl_pct       NUMERIC(8,4) NOT NULL,
  exit_reason   TEXT NOT NULL,
  confidence    INTEGER NOT NULL,
  opportunity_id TEXT
);

CREATE TABLE IF NOT EXISTS journal (
  id                 TEXT PRIMARY KEY,
  date               DATE NOT NULL,
  symbol             TEXT NOT NULL,
  direction          TEXT NOT NULL,
  entry_price        NUMERIC(12,4) NOT NULL,
  exit_price         NUMERIC(12,4) NOT NULL,
  shares             INTEGER NOT NULL,
  stop_loss          NUMERIC(12,4) NOT NULL,
  take_profit        NUMERIC(12,4) NOT NULL,
  pnl                NUMERIC(14,2) NOT NULL,
  pnl_pct            NUMERIC(8,4) NOT NULL,
  exit_reason        TEXT NOT NULL,
  confidence         INTEGER NOT NULL,
  hold_time_ms       BIGINT NOT NULL,
  indicators_at_entry JSONB,
  news_summary       TEXT,
  ai_reasoning       TEXT NOT NULL,
  user_notes         TEXT NOT NULL DEFAULT '',
  screenshot_url     TEXT,
  created_at         TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_journal_date ON journal (date DESC);

CREATE TABLE IF NOT EXISTS notifications (
  id            TEXT PRIMARY KEY,
  kind          TEXT NOT NULL,
  title         TEXT NOT NULL,
  body          TEXT NOT NULL,
  reasoning     TEXT,
  symbol        TEXT,
  created_at    TIMESTAMPTZ NOT NULL,
  read          BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS idx_notifications_created ON notifications (created_at DESC);

CREATE TABLE IF NOT EXISTS eod_reviews (
  id            TEXT PRIMARY KEY,
  date          DATE UNIQUE NOT NULL,
  payload       JSONB NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL
);
