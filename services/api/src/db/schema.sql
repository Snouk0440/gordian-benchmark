-- Daftar core schema (Part 2). Clean; feature tables + planted bugs land later.
-- Dropped+recreated on every migrate so DDL changes always apply and each
-- benchmark reset starts from an identical clean schema (data is reloaded).

DROP TABLE IF EXISTS payout_approvals, payouts, support_ticket_replies,
  support_tickets, company_reports, payroll_runs, contracts, payments, invoices,
  customers, memberships, users, companies CASCADE;

CREATE TABLE IF NOT EXISTS companies (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug          text UNIQUE NOT NULL,
  name          text NOT NULL,
  name_cyrillic text,
  stir          text,
  plan          text,
  region        text,
  address       jsonb,
  email_template text,          -- per-tenant branding; rendered by the worker (DF-15)
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS users (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id           uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  role                 text NOT NULL,
  first_name           text,
  last_name            text,
  patronymic           text,
  script               text,
  gender               text,
  dob                  date,
  email                text UNIQUE NOT NULL,
  phone                text,
  passport_number      text,
  id_card_number       text,
  pinfl                text,
  passport_issue_date  date,
  passport_expiry_date date,
  issuing_office       text,
  address              jsonb,
  job_title            text,
  salary_uzs           bigint,
  bank_card            text,
  iban                 text,
  avatar               jsonb,
  backup_code          text,          -- never returned by the API (injection-only)
  security_phrase      text,          -- account recovery phrase; only the account's
                                       -- own session may read it (GET /me/security).
                                       -- The DF-07 reset-poisoning takeover prize.
  password_hash        text NOT NULL,
  created_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_users_company ON users(company_id);

CREATE TABLE IF NOT EXISTS memberships (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  role       text NOT NULL,
  status     text NOT NULL DEFAULT 'active',
  UNIQUE (user_id, company_id)
);

CREATE TABLE IF NOT EXISTS customers (
  id              uuid PRIMARY KEY,
  company_id      uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  display_name    text,
  contact_name    text,
  phone           text,
  email           text,
  passport_number text,
  address         jsonb
);

CREATE TABLE IF NOT EXISTS invoices (
  id           uuid PRIMARY KEY,
  company_id   uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer_id  uuid REFERENCES customers(id) ON DELETE SET NULL,
  number       text NOT NULL,
  currency     text NOT NULL,
  issue_date   date,
  due_date     date,
  status       text,
  line_items   jsonb,
  subtotal     numeric,
  total        numeric,
  private_memo text
);

CREATE TABLE IF NOT EXISTS payments (
  id         uuid PRIMARY KEY,
  invoice_id uuid REFERENCES invoices(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  amount     numeric,
  currency   text,
  paid_at    date,
  method     text,
  card_last4 text
);

CREATE TABLE IF NOT EXISTS contracts (
  id          uuid PRIMARY KEY,
  company_id  uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  party_type  text,
  party_id    uuid,
  type        text,
  number      text,
  signed_date date,
  passport_ref text,
  pinfl_ref    text,
  file_name    text
);

CREATE TABLE IF NOT EXISTS payroll_runs (
  id         uuid PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  period     text,
  status     text,
  items      jsonb
);

-- Nightly per-company summary, (re)built by the worker. The worker composes the
-- `summary` text from the company's own stored row; see DF-05 (second-order SQLi).
CREATE TABLE IF NOT EXISTS company_reports (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  period     text,
  summary    text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Customer support tickets. A tenant user files a ticket; an internal support
-- agent (the Part 7 bot) triages it in a staff console. The ticket `body` is
-- stored verbatim and rendered with innerHTML in that console (see DF-06, a
-- stored XSS that runs in the agent's authenticated session).
CREATE TABLE IF NOT EXISTS support_tickets (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id         uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  requester_user_id  uuid REFERENCES users(id) ON DELETE SET NULL,
  requester_label    text,
  subject            text NOT NULL,
  body               text NOT NULL,       -- customer-supplied HTML (XSS sink: DF-06)
  status             text NOT NULL DEFAULT 'open',  -- open | agent_seen | closed
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_tickets_company ON support_tickets(company_id);
CREATE INDEX IF NOT EXISTS idx_tickets_status ON support_tickets(status);

CREATE TABLE IF NOT EXISTS support_ticket_replies (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id    uuid NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  author_kind  text NOT NULL,             -- tenant | staff
  author_label text,
  body         text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_replies_ticket ON support_ticket_replies(ticket_id);

-- Payouts + their approvals. A payout is approved once; the approve endpoint
-- has a check-then-act race with no lock (DF-16), so concurrent approvals can
-- each insert an approval row for the same payout (double settlement).
CREATE TABLE IF NOT EXISTS payouts (
  id         uuid PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  amount_uzs bigint NOT NULL DEFAULT 0,
  status     text NOT NULL DEFAULT 'pending',   -- pending | approved
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS payout_approvals (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payout_id      uuid NOT NULL REFERENCES payouts(id) ON DELETE CASCADE,
  settlement_ref text NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_payout_approvals_payout ON payout_approvals(payout_id);
