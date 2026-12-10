CREATE TABLE IF NOT EXISTS users (
  telegram_id TEXT PRIMARY KEY,
  username TEXT,
  first_name TEXT,
  balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS user_state (
  telegram_id TEXT PRIMARY KEY REFERENCES users(telegram_id) ON DELETE CASCADE,
  daily_claim_day TEXT,
  streak INTEGER NOT NULL DEFAULT 0,
  spins_day TEXT,
  spins_used INTEGER NOT NULL DEFAULT 0,
  total_earned INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS ledger (
  id TEXT PRIMARY KEY,
  telegram_id TEXT NOT NULL REFERENCES users(telegram_id),
  delta INTEGER NOT NULL,
  reason TEXT NOT NULL,
  reference_id TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS ledger_user_time ON ledger(telegram_id, created_at DESC);

CREATE TABLE IF NOT EXISTS withdrawals (
  id TEXT PRIMARY KEY,
  telegram_id TEXT NOT NULL REFERENCES users(telegram_id),
  coins INTEGER NOT NULL CHECK (coins >= 10000),
  usd_amount REAL NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('BANK','USDT_TRC20','ETH','BTC')),
  payout_ciphertext TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','reviewing','approved','rejected','paid')),
  admin_note TEXT,
  transaction_reference TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS withdrawals_status_time ON withdrawals(status, created_at DESC);
CREATE INDEX IF NOT EXISTS withdrawals_user_time ON withdrawals(telegram_id, created_at DESC);

CREATE TABLE IF NOT EXISTS video_submissions (
  id TEXT PRIMARY KEY,
  telegram_id TEXT NOT NULL REFERENCES users(telegram_id),
  url TEXT NOT NULL,
  platform TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  reward INTEGER NOT NULL DEFAULT 10000,
  admin_note TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  reviewed_at TEXT
);
CREATE INDEX IF NOT EXISTS videos_status_time ON video_submissions(status, created_at DESC);

CREATE TABLE IF NOT EXISTS promo_codes (
  code TEXT PRIMARY KEY,
  reward INTEGER NOT NULL CHECK (reward > 0),
  max_uses INTEGER,
  uses INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  expires_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS promo_redemptions (
  code TEXT NOT NULL REFERENCES promo_codes(code),
  telegram_id TEXT NOT NULL REFERENCES users(telegram_id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (code, telegram_id)
);

CREATE TABLE IF NOT EXISTS daily_tasks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  reward INTEGER NOT NULL CHECK (reward >= 0),
  active INTEGER NOT NULL DEFAULT 1,
  url TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS task_claims (
  task_id TEXT NOT NULL REFERENCES daily_tasks(id),
  telegram_id TEXT NOT NULL REFERENCES users(telegram_id),
  claim_day TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (task_id, telegram_id, claim_day)
);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
INSERT OR IGNORE INTO app_settings(key,value_json) VALUES ('public_config', '{"exchangeCoinsPerUsd":5,"withdrawalMinCoins":10000,"withdrawalFeeCoins":0,"dailySpins":5,"dailyRewardCoins":4,"videoRewardCoins":10000,"wheelOutcomes":[{"type":"coin","amount":10,"weight":6},{"type":"game","gameIndex":0,"weight":5},{"type":"coin","amount":30,"weight":5},{"type":"game","gameIndex":4,"weight":5},{"type":"empty","weight":5},{"type":"coin","amount":50,"weight":4},{"type":"coin","amount":10,"weight":6},{"type":"game","gameIndex":1,"weight":5},{"type":"coin","amount":30,"weight":5},{"type":"game","gameIndex":5,"weight":5},{"type":"coin","amount":100,"weight":2},{"type":"empty","weight":5},{"type":"coin","amount":10,"weight":6},{"type":"game","gameIndex":2,"weight":5},{"type":"coin","amount":50,"weight":4},{"type":"game","gameIndex":3,"weight":5},{"type":"coin","amount":10,"weight":6},{"type":"coin","amount":30,"weight":5},{"type":"coin","amount":50,"weight":4}]}');
