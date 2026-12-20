-- Promo pop-up sign-ups, random one-time discount codes and order discounts.
--
-- Apply once to an existing database (local development resets rebuild from
-- db/schema.sqlite.sql instead):
--   npx wrangler d1 execute kingdom-custom-print --remote --file=db/migrations/2026-12-20-promo-popup.sql
--
-- SQLite has no ADD COLUMN IF NOT EXISTS, so run each statement once.

CREATE TABLE IF NOT EXISTS promo_subscribers (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  email      TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS promo_codes (
  code                 TEXT PRIMARY KEY,
  source               TEXT NOT NULL CHECK (source IN ('popup','member')),
  email                TEXT NOT NULL,
  account_id           INTEGER REFERENCES customer_accounts(id) ON DELETE SET NULL,
  discount_type        TEXT NOT NULL CHECK (discount_type IN ('percent','fixed')),
  discount_value       REAL NOT NULL CHECK (discount_value > 0),
  min_subtotal         REAL NOT NULL DEFAULT 0 CHECK (min_subtotal >= 0),
  expires_at           TEXT,
  created_at           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  created_by           TEXT NOT NULL DEFAULT 'popup',
  used_at              TEXT,
  used_order_reference TEXT,
  revoked_at           TEXT
);
CREATE INDEX IF NOT EXISTS promo_codes_email_idx ON promo_codes (email, created_at DESC);
CREATE INDEX IF NOT EXISTS promo_codes_source_idx ON promo_codes (source, created_at DESC);

ALTER TABLE orders ADD COLUMN discount_code TEXT;
ALTER TABLE orders ADD COLUMN discount_amount REAL NOT NULL DEFAULT 0 CHECK (discount_amount >= 0);
