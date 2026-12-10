-- CLI central database: initial schema. PostgreSQL 14+ (developed against 16).
-- Rules: constraints and indexes live here, not in application code. Deleting a user cascades to learner data;
-- billing, consent and audit rows are kept with user_id set NULL (retention is an owner decision, see docs/DATA-RETENTION-AND-DELETION.md).
-- No card data, no provider API secrets, no raw webhook payloads are stored anywhere in this schema.

CREATE TABLE users (
  id                 text PRIMARY KEY,
  email              text NOT NULL,
  email_norm         text NOT NULL UNIQUE,
  password_hash      text NOT NULL,                -- scrypt$N$r$p$salt$hash, never the password
  email_verified_at  timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_email_len CHECK (char_length(email) BETWEEN 3 AND 254)
);

CREATE TABLE devices (
  id           text PRIMARY KEY,
  user_id      text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label        text NOT NULL DEFAULT 'Unnamed device',
  platform     text NOT NULL DEFAULT 'web' CHECK (platform IN ('web','pwa','android','other')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  revoked_at   timestamptz
);
CREATE INDEX devices_user_idx ON devices(user_id);

CREATE TABLE sessions (
  id           text PRIMARY KEY,                   -- sha256 hex of the session token; the token itself is never stored
  user_id      text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id    text NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  revoked_at   timestamptz
);
CREATE INDEX sessions_user_idx ON sessions(user_id);
CREATE INDEX sessions_device_idx ON sessions(device_id);

CREATE TABLE auth_tokens (
  hash       text PRIMARY KEY,                     -- sha256 hex of the emailed token
  user_id    text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       text NOT NULL CHECK (kind IN ('verify_email','reset_password')),
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auth_tokens_user_idx ON auth_tokens(user_id);

CREATE TABLE rate_limits (
  key          text PRIMARY KEY,
  count        integer NOT NULL,
  window_start timestamptz NOT NULL
);
CREATE INDEX rate_limits_window_idx ON rate_limits(window_start);

CREATE TABLE consents (
  id         text PRIMARY KEY,
  user_id    text REFERENCES users(id) ON DELETE SET NULL,
  user_ref   text NOT NULL,                        -- sha256 of user id, so a record can still be matched to a person who asks, after account deletion
  kind       text NOT NULL CHECK (kind IN ('terms','refund','privacy','marketing')),
  version    text NOT NULL,
  granted    boolean NOT NULL DEFAULT true,
  context    text NOT NULL DEFAULT 'signup',       -- signup | checkout | settings
  at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX consents_user_idx ON consents(user_id, kind, at DESC);

CREATE TABLE provider_customers (
  provider             text NOT NULL,
  provider_customer_id text NOT NULL,
  user_id              text REFERENCES users(id) ON DELETE SET NULL,
  environment          text NOT NULL CHECK (environment IN ('sandbox','live')),
  created_at           timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, provider_customer_id)
);
CREATE INDEX provider_customers_user_idx ON provider_customers(user_id);

CREATE TABLE subscriptions (
  provider                 text NOT NULL,
  provider_subscription_id text NOT NULL,
  user_id                  text REFERENCES users(id) ON DELETE SET NULL,
  provider_customer_id     text NOT NULL,
  environment              text NOT NULL CHECK (environment IN ('sandbox','live')),
  plan_id                  text,                    -- derived from the price id by the server catalogue; NULL = price not recognised
  interval                 text CHECK (interval IN ('month','year')),
  status                   text NOT NULL CHECK (status IN ('trialing','active','past_due','paused','canceled')),
  provider_price_id        text,
  provider_product_id      text,
  currency                 text,
  current_period_start     timestamptz,
  current_period_end       timestamptz,
  scheduled_change         jsonb,                   -- {action, effectiveAt} as reported by the provider
  canceled_at              timestamptz,
  last_event_id            text,
  last_event_at            timestamptz NOT NULL,    -- occurred_at of the newest event applied; older events are ignored
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, provider_subscription_id)
);
CREATE INDEX subscriptions_user_idx ON subscriptions(user_id);
CREATE INDEX subscriptions_customer_idx ON subscriptions(provider, provider_customer_id);

CREATE TABLE transactions (
  provider                 text NOT NULL,
  provider_transaction_id  text NOT NULL,
  provider_subscription_id text,
  provider_customer_id     text,
  user_id                  text REFERENCES users(id) ON DELETE SET NULL,
  environment              text NOT NULL CHECK (environment IN ('sandbox','live')),
  status                   text NOT NULL,
  currency                 text,
  total_minor              bigint,                  -- NULL when the event did not carry a verified total
  provider_price_ids       jsonb NOT NULL DEFAULT '[]'::jsonb,
  billed_at                timestamptz,
  last_event_id            text,
  last_event_at            timestamptz NOT NULL,
  created_at               timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, provider_transaction_id)
);
CREATE INDEX transactions_sub_idx ON transactions(provider, provider_subscription_id);
CREATE INDEX transactions_user_idx ON transactions(user_id);

CREATE TABLE adjustments (
  provider                 text NOT NULL,
  provider_adjustment_id   text NOT NULL,
  provider_transaction_id  text,
  provider_subscription_id text,
  provider_customer_id     text,
  environment              text NOT NULL CHECK (environment IN ('sandbox','live')),
  action                   text NOT NULL,           -- refund, chargeback, chargeback_reverse, credit, ...
  type                     text,                    -- full | partial
  status                   text NOT NULL,           -- pending_approval, approved, rejected, reversed
  currency                 text,
  last_event_id            text,
  last_event_at            timestamptz NOT NULL,
  created_at               timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, provider_adjustment_id)
);
CREATE INDEX adjustments_txn_idx ON adjustments(provider, provider_transaction_id);
CREATE INDEX adjustments_sub_idx ON adjustments(provider, provider_subscription_id);

CREATE TABLE webhook_events (
  provider     text NOT NULL,
  event_id     text NOT NULL,
  event_type   text NOT NULL,
  occurred_at  timestamptz,
  environment  text NOT NULL CHECK (environment IN ('sandbox','live')),
  received_at  timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  outcome      text NOT NULL DEFAULT 'received' CHECK (outcome IN ('received','processed','ignored','stale','unlinked','unmapped_price','failed')),
  detail       text,
  attempts     integer NOT NULL DEFAULT 1,
  PRIMARY KEY (provider, event_id)
);
CREATE INDEX webhook_events_received_idx ON webhook_events(received_at);

CREATE TABLE entitlements (
  user_id                text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  plan_id                text NOT NULL DEFAULT 'free',
  status                 text NOT NULL DEFAULT 'free',
  source_subscription_id text,
  reason                 text,
  updated_at             timestamptz NOT NULL DEFAULT now()
);

CREATE SEQUENCE sync_seq;
CREATE TABLE sync_items (
  user_id           text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind              text NOT NULL CHECK (kind IN ('progress','bookmarks','notes','tasks','reminders','settings')),
  item_id           text NOT NULL CHECK (char_length(item_id) BETWEEN 1 AND 160),
  version           integer NOT NULL CHECK (version >= 1),
  data              jsonb,
  deleted           boolean NOT NULL DEFAULT false,
  updated_at        timestamptz NOT NULL DEFAULT now(),
  updated_by_device text,
  last_op_id        text,
  recent_ops        jsonb NOT NULL DEFAULT '[]'::jsonb,   -- last 20 operation ids applied to this item, so a replayed batch is recognised
  seq               bigint NOT NULL DEFAULT nextval('sync_seq'),
  PRIMARY KEY (user_id, kind, item_id)
);
CREATE INDEX sync_items_cursor_idx ON sync_items(user_id, seq);

CREATE TABLE sync_conflicts (
  id             text PRIMARY KEY,
  user_id        text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind           text NOT NULL,
  item_id        text NOT NULL,
  base_version   integer NOT NULL,
  server_version integer NOT NULL,
  server_data    jsonb,
  client_data    jsonb,
  client_deleted boolean NOT NULL DEFAULT false,
  device_id      text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  resolved_at    timestamptz,
  resolution     text CHECK (resolution IN ('keep_server','use_local'))
);
CREATE INDEX sync_conflicts_open_idx ON sync_conflicts(user_id) WHERE resolved_at IS NULL;

CREATE TABLE audit_events (
  id         bigserial PRIMARY KEY,
  user_id    text REFERENCES users(id) ON DELETE SET NULL,
  type       text NOT NULL,                        -- e.g. login, logout, password_changed, plan_changed. Never passwords, tokens, card or note content.
  meta       jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_events_user_idx ON audit_events(user_id, created_at DESC);
