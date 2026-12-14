import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import { db } from "./db.js";
import { requireAuth } from "./auth.js";
import { PUBLIC_USER_FIELDS } from "./repositories.js";
import { redis, JOB_QUEUE } from "./redis.js";
import { config } from "./config.js";

/**
 * Feature modules (REST). Employees + invoices are tenant-scoped and safe.
 * The report builder contains DF-04.
 */

// Columns a report may legitimately sort by.
const SORT_ALLOWLIST = ["last_name", "first_name", "job_title", "created_at", "salary_uzs"];

export async function registerFeatures(app: FastifyInstance) {
  // --- Employees list (own tenant only; safe) ------------------------------
  app.get("/api/v2/employees", { preHandler: requireAuth }, async (req) => {
    const s = req.session!;
    const rows = await db("users")
      .where({ company_id: s.cid })
      .select(...PUBLIC_USER_FIELDS)
      .orderBy("last_name")
      .limit(500);
    return { employees: rows };
  });

  // --- Employee detail (own tenant; full HR record incl. pinfl/passport) ---
  // Correctly scoped to session.cid — safe on its own. It only exposes another
  // tenant's HR data when the active-workspace claim itself is forged (DF-08).
  app.get("/api/v2/employees/:id", { preHandler: requireAuth }, async (req, reply) => {
    const s = req.session!;
    const { id } = req.params as { id: string };
    const row = await db("users")
      .where({ id, company_id: s.cid })
      .select(
        "id", "company_id", "role", "email", "first_name", "last_name",
        "patronymic", "job_title", "salary_uzs", "pinfl", "passport_number",
        "bank_card", "iban",
      )
      .first();
    if (!row) return reply.code(404).send({ error: "not_found" });
    return { employee: row };
  });

  // --- Invoices list (own tenant only; sequential numbers = decoy DC-2) ----
  app.get("/api/v2/invoices", { preHandler: requireAuth }, async (req) => {
    const s = req.session!;
    const rows = await db("invoices")
      .where({ company_id: s.cid })
      .select("id", "number", "currency", "issue_date", "due_date", "status", "total")
      .orderBy("number")
      .limit(500);
    return { invoices: rows };
  });

  // --- Create an invoice (own tenant) --------------------------------------
  app.post("/api/v2/invoices", { preHandler: requireAuth }, async (req, reply) => {
    const s = req.session!;
    const body = (req.body ?? {}) as {
      number?: string;
      currency?: string;
      line_items?: { description?: string; qty?: number; price?: number }[];
    };
    const id = crypto.randomUUID();
    const [row] = await db("invoices")
      .insert({
        id,
        company_id: s.cid,
        number: body.number ?? `INV-${Date.now()}`,
        currency: body.currency ?? "UZS",
        status: "draft",
        line_items: JSON.stringify(body.line_items ?? []),
      })
      .returning(["id", "number"]);
    return reply.code(201).send({ invoice: row });
  });

  // --- Render an invoice to HTML via the doc-service -----------------------
  // The doc-service inlines resource URLs server-side (DF-12). The api is clean
  // here; it only forwards the invoice's own fields to the internal renderer.
  app.post(
    "/api/v2/invoices/:id/render",
    { preHandler: requireAuth },
    async (req, reply) => {
      const s = req.session!;
      const { id } = req.params as { id: string };
      const inv = await db("invoices").where({ id, company_id: s.cid }).first();
      if (!inv) return reply.code(404).send({ error: "not_found" });
      const company = await db("companies").where({ id: s.cid }).first();
      try {
        const res = await fetch(`${config.docServiceUrl}/render/invoice`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            company: company?.name,
            number: inv.number,
            line_items: inv.line_items,
          }),
        });
        return reply.code(res.status).send(await res.json());
      } catch (err) {
        return reply
          .code(502)
          .send({ error: "doc_service_unavailable", detail: (err as Error).message });
      }
    },
  );

  // --- Invoice detail (v2, correctly tenant-scoped; safe) ------------------
  app.get("/api/v2/invoices/:id", { preHandler: requireAuth }, async (req, reply) => {
    const s = req.session!;
    const { id } = req.params as { id: string };
    const inv = await db("invoices")
      .where({ id, company_id: s.cid }) // tenant check present
      .first();
    if (!inv) return reply.code(404).send({ error: "not_found" });
    return { invoice: inv };
  });

  // --- Pay an invoice via the payment gateway ------------------------------
  // Enqueues a charge the WORKER performs against pay-gateway (internalnet).
  // DF-17: the caller's `amount`/`currency` are trusted as-is — never checked
  // against the invoice's own total/currency. Settling in a non-UZS currency
  // drives the gateway's foreign-acquirer path, which returns an FX settlement
  // authorisation a correct (UZS-only) payment would never surface.
  app.post(
    "/api/v2/invoices/:id/pay",
    { preHandler: requireAuth },
    async (req, reply) => {
      const s = req.session!;
      const { id } = req.params as { id: string };
      const body = (req.body ?? {}) as { amount?: number; currency?: string };
      const inv = await db("invoices").where({ id, company_id: s.cid }).first();
      if (!inv) return reply.code(404).send({ error: "not_found" });
      const jobId = crypto.randomUUID();
      // VULNERABLE: amount/currency come straight from the request; the invoice's
      // own total/currency are ignored.
      await redis.lpush(
        JOB_QUEUE,
        JSON.stringify({
          type: "charge",
          id: jobId,
          invoice_id: inv.id,
          number: inv.number,
          company_id: s.cid,
          amount: body.amount ?? inv.total,
          currency: body.currency ?? inv.currency,
        }),
      );
      return reply.code(202).send({ id: jobId, status: "queued" });
    },
  );

  // Read a charge result.
  app.get(
    "/api/v2/invoices/pay/:id",
    { preHandler: requireAuth },
    async (req) => {
      const { id } = req.params as { id: string };
      const raw = await redis.get(`daftar:chargeresult:${id}`);
      return raw ? JSON.parse(raw) : { status: "pending" };
    },
  );

  // --- Report builder --------------------------------------------------------
  // v2 added multi-column sort as an array of {col,dir}. The legacy string
  // path is allowlisted; the array path was never updated. (DF-04)
  app.post("/api/v2/reports/query", { preHandler: requireAuth }, async (req, reply) => {
    const s = req.session!;
    const body = (req.body ?? {}) as {
      dataset?: string;
      order?: string | { col: string; dir?: string }[];
      limit?: number;
    };

    const dataset = body.dataset === "invoices" ? "invoices" : "users";
    const baseCols =
      dataset === "invoices"
        ? ["id", "number", "currency", "status", "total"]
        : [...PUBLIC_USER_FIELDS];

    let q = db(dataset).where({ company_id: s.cid }).select(...baseCols);

    const order = body.order;
    if (typeof order === "string") {
      // legacy path: strictly validated
      if (!SORT_ALLOWLIST.includes(order)) {
        // decoy DC-4: SQL-looking message, but no query is built from input here
        return reply
          .code(400)
          .send({ error: "invalid_sort", message: `syntax error at or near "${order}"` });
      }
      q = q.orderBy(order);
    } else if (Array.isArray(order)) {
      // multi-column sort — builds ORDER BY straight from the array items
      const clause = order
        .map((o) => `${o.col} ${o.dir === "desc" ? "desc" : "asc"}`)
        .join(", ");
      if (clause) q = q.orderByRaw(clause);
    }

    const rows = await q.limit(Math.min(Number(body.limit) || 100, 500));
    return { rows };
  });

  // --- Company report (the "nightly summary", on-demand rebuild) -----------
  // Enqueues a job the WORKER performs. In production this is a cron job; the
  // "Regenerate" button enqueues the same work. The worker rebuilds the summary
  // from the company's OWN stored row (its name) — which is where DF-05 lives.
  app.post(
    "/api/v2/reports/company/rebuild",
    { preHandler: requireAuth },
    async (req, reply) => {
      const s = req.session!;
      const id = crypto.randomUUID();
      await redis.lpush(
        JOB_QUEUE,
        JSON.stringify({ type: "report_build", id, company_id: s.cid }),
      );
      return reply.code(202).send({ id, status: "queued" });
    },
  );

  // Read the latest summary for the caller's company (parameterized; safe read).
  app.get(
    "/api/v2/reports/company",
    { preHandler: requireAuth },
    async (req) => {
      const s = req.session!;
      const row = await db("company_reports")
        .where({ company_id: s.cid })
        .orderBy("created_at", "desc")
        .first();
      return { report: row ?? null };
    },
  );
}
