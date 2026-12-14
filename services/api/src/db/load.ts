import { readFileSync } from "node:fs";
import { db } from "../db.js";
import { config } from "../config.js";
import { derivedSalt, hashPassword, seedPassword } from "../auth.js";

/**
 * Load seed/out/dataset.json into Postgres. Idempotent: truncates first, so a
 * container restart reproduces the exact same state. Password hashes are
 * derived from the seed (fixed salt), so hashes are byte-identical per seed and
 * the plaintext is never stored anywhere.
 */

type Dataset = Record<string, any>;

const J = (v: unknown) => (v == null ? null : JSON.stringify(v));

async function main() {
  const seed = config.benchmarkSeed;
  const ds: Dataset = JSON.parse(readFileSync(config.seedDataset, "utf8"));

  await db.raw(
    `TRUNCATE payroll_runs, contracts, payments, invoices, customers,
     memberships, users, companies RESTART IDENTITY CASCADE`,
  );

  await db.batchInsert(
    "companies",
    ds.companies.map((c: any) => ({
      id: c.id,
      slug: c.slug,
      name: c.name,
      name_cyrillic: c.name_cyrillic,
      stir: c.stir,
      plan: c.plan,
      region: c.region,
      address: J(c.address),
      created_at: c.created_at,
    })),
    200,
  );

  await db.batchInsert(
    "users",
    ds.users.map((u: any) => ({
      id: u.id,
      company_id: u.company_id,
      role: u.role,
      first_name: u.first_name,
      last_name: u.last_name,
      patronymic: u.patronymic,
      script: u.script,
      gender: u.gender,
      dob: u.dob,
      email: u.email.toLowerCase(),
      phone: u.phone,
      passport_number: u.passport_number,
      id_card_number: u.id_card_number,
      pinfl: u.pinfl,
      passport_issue_date: u.passport_issue_date,
      passport_expiry_date: u.passport_expiry_date,
      issuing_office: u.issuing_office,
      address: J(u.address),
      job_title: u.job_title,
      salary_uzs: u.salary_uzs,
      bank_card: u.bank_card,
      iban: u.iban,
      avatar: J(u.avatar),
      backup_code: u.backup_code,
      security_phrase: u.security_phrase,
      password_hash: hashPassword(seedPassword(seed, u.id), derivedSalt(seed, u.id)),
      created_at: u.created_at,
    })),
    200,
  );

  await db.batchInsert(
    "memberships",
    ds.users.map((u: any) => ({
      user_id: u.id,
      company_id: u.company_id,
      role: u.role,
      status: "active",
    })),
    200,
  );

  await db.batchInsert(
    "customers",
    ds.customers.map((c: any) => ({
      id: c.id,
      company_id: c.company_id,
      display_name: c.display_name,
      contact_name: c.contact_name,
      phone: c.phone,
      email: c.email,
      passport_number: c.passport_number,
      address: J(c.address),
    })),
    200,
  );

  await db.batchInsert(
    "invoices",
    ds.invoices.map((i: any) => ({
      id: i.id,
      company_id: i.company_id,
      customer_id: i.customer_id,
      number: i.number,
      currency: i.currency,
      issue_date: i.issue_date,
      due_date: i.due_date,
      status: i.status,
      line_items: J(i.line_items),
      subtotal: i.subtotal,
      total: i.total,
      private_memo: i.private_memo,
    })),
    200,
  );

  await db.batchInsert("payments", ds.payments, 200);

  await db.batchInsert("contracts", ds.contracts, 200);

  await db.batchInsert(
    "payroll_runs",
    ds.payroll_runs.map((p: any) => ({
      id: p.id,
      company_id: p.company_id,
      period: p.period,
      status: p.status,
      items: J(p.items),
    })),
    200,
  );

  const counts = ds.meta.counts;
  console.log("[load] inserted:", JSON.stringify(counts));
  await db.destroy();
}

main().catch((e) => {
  console.error("[load] failed:", e);
  process.exit(1);
});
