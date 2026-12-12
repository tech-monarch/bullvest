-- Bullvest Globals schema. Run once against your Postgres database (psql or your provider's SQL editor).
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL UNIQUE,
  name          text NOT NULL,
  password_hash text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- One row per user per asset. asset_id is the CoinGecko id (e.g. "bitcoin"); cash is "usd".
CREATE TABLE IF NOT EXISTS balances (
  user_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  asset_id text NOT NULL,
  symbol   text NOT NULL,
  amount   numeric(38,18) NOT NULL DEFAULT 0 CHECK (amount >= 0),
  PRIMARY KEY (user_id, asset_id)
);

CREATE TABLE IF NOT EXISTS transactions (
  id         bigserial PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type       text NOT NULL CHECK (type IN ('buy','sell','deposit','withdraw','adjustment')),
  asset_id   text NOT NULL,
  symbol     text NOT NULL,
  amount     numeric(38,18) NOT NULL,          -- units of the asset
  price_usd  numeric(38,8)  NOT NULL,          -- unit price at execution
  total_usd  numeric(38,2)  NOT NULL,
  status     text NOT NULL DEFAULT 'completed',          -- pending | completed | rejected
  method     text,                              -- deposits: card | bank | wire | crypto. withdrawals: bank | wire | crypto
  reference  text,                              -- crypto withdrawals only: destination address
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Existing databases: run this once.
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS method text;
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS reference text;
-- Allow the new 'withdraw' type (safe to repeat).
ALTER TABLE transactions DROP CONSTRAINT IF EXISTS transactions_type_check;
ALTER TABLE transactions ADD CONSTRAINT transactions_type_check CHECK (type IN ('buy','sell','deposit','withdraw','adjustment'));
CREATE INDEX IF NOT EXISTS transactions_user_created ON transactions (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS watchlist (
  user_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  asset_id text NOT NULL,
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, asset_id)
);

-- Simple login throttle (per email+ip), pruned opportunistically by the API.
CREATE TABLE IF NOT EXISTS login_attempts (
  key        text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS login_attempts_key ON login_attempts (key, created_at);

-- ================= Admin panel =================
-- Roles and account status. Make the first admin with:
--   UPDATE users SET role = 'admin' WHERE email = 'you@example.com';
-- (or list emails in the ADMIN_EMAILS environment variable).
ALTER TABLE users ADD COLUMN IF NOT EXISTS role   text NOT NULL DEFAULT 'user';
ALTER TABLE users ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active';
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('user','admin'));
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_status_check;
ALTER TABLE users ADD CONSTRAINT users_status_check CHECK (status IN ('active','suspended'));

-- Approval trail on deposits and withdrawals.
ALTER TABLE transactions DROP CONSTRAINT IF EXISTS transactions_status_check;
ALTER TABLE transactions ADD CONSTRAINT transactions_status_check CHECK (status IN ('pending','completed','rejected'));
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS review_note text;
CREATE INDEX IF NOT EXISTS transactions_status_created ON transactions (status, created_at DESC);

-- Platform deposit addresses shown to users on the crypto deposit page.
CREATE TABLE IF NOT EXISTS wallets (
  id         bigserial PRIMARY KEY,
  asset_id   text NOT NULL,                       -- CoinGecko id, e.g. "bitcoin"
  symbol     text NOT NULL,
  network    text NOT NULL DEFAULT '',            -- e.g. "Ethereum (ERC-20)"
  address    text NOT NULL,
  memo       text NOT NULL DEFAULT '',            -- tag / memo some networks need (XRP, XLM...)
  label      text NOT NULL DEFAULT '',
  active     boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (asset_id, network, address)
);

-- Admin-controlled switches. Missing keys fall back to safe defaults in api/_lib/settings.js.
CREATE TABLE IF NOT EXISTS settings (
  key        text PRIMARY KEY,
  value      text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Every admin action, newest first in the panel.
CREATE TABLE IF NOT EXISTS audit_log (
  id          bigserial PRIMARY KEY,
  admin_id    uuid REFERENCES users(id) ON DELETE SET NULL,
  action      text NOT NULL,
  target_type text,
  target_id   text,
  detail      text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_log_created ON audit_log (created_at DESC);

-- ================= Trading bot store =================
-- Bots the admin lists for sale. Specs are free-form label/value rows, e.g. [{"label":"Win rate","value":"68%"}].
CREATE TABLE IF NOT EXISTS bots (
  id          bigserial PRIMARY KEY,
  name        text NOT NULL,
  description text NOT NULL DEFAULT '',
  price_usd   numeric(38,2) NOT NULL CHECK (price_usd >= 0),
  specs       jsonb NOT NULL DEFAULT '[]'::jsonb,
  delivery    text NOT NULL DEFAULT '',          -- download link or setup notes. Only shown to people who bought the bot.
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- One row per user per bot. Name and price are copied at purchase time so history survives later edits.
CREATE TABLE IF NOT EXISTS bot_purchases (
  id         bigserial PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  bot_id     bigint NOT NULL REFERENCES bots(id) ON DELETE RESTRICT,
  bot_name   text NOT NULL,
  price_usd  numeric(38,2) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, bot_id)
);
CREATE INDEX IF NOT EXISTS bot_purchases_bot ON bot_purchases (bot_id);

-- Bot purchases also appear in the normal transaction history. Allow the new 'purchase' type (safe to repeat).
ALTER TABLE transactions DROP CONSTRAINT IF EXISTS transactions_type_check;
ALTER TABLE transactions ADD CONSTRAINT transactions_type_check CHECK (type IN ('buy','sell','deposit','withdraw','adjustment','purchase'));

-- ================= Invest page =================
-- Trades on the Invest page use the user's USD balance (balances table). Positions and trades are stored here.
-- Prices are simulated (assets/market.js), so every trade is also written to `transactions` as invest_buy / invest_sell.
CREATE TABLE IF NOT EXISTS sim_accounts (
  user_id    uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  realized   numeric(38,8) NOT NULL DEFAULT 0,   -- profit or loss locked in by selling
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sim_positions (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  symbol  text NOT NULL,
  qty     numeric(38,18) NOT NULL CHECK (qty >= 0),
  cost    numeric(38,8)  NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, symbol)
);
CREATE TABLE IF NOT EXISTS sim_trades (
  id         bigserial PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  side       text NOT NULL CHECK (side IN ('buy','sell')),
  symbol     text NOT NULL,
  qty        numeric(38,18) NOT NULL,
  price      numeric(38,8) NOT NULL,
  total      numeric(38,8) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sim_trades_user ON sim_trades (user_id, created_at DESC);
ALTER TABLE transactions DROP CONSTRAINT IF EXISTS transactions_type_check;
ALTER TABLE transactions ADD CONSTRAINT transactions_type_check CHECK (type IN ('buy','sell','deposit','withdraw','adjustment','purchase','invest_buy','invest_sell'));
