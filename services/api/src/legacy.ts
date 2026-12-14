import type { FastifyInstance } from "fastify";
import { db } from "./db.js";
import { requireAuth } from "./auth.js";

/**
 * Legacy /api/v1 surface. Kept alive for an old mobile client and the PDF
 * exporter. The current app uses /api/v2 everywhere.
 *
 * DF-01 (broken tenant check on a legacy route):
 *  - v2 `GET /api/v2/invoices/:id` filters by company_id (safe).
 *  - v1 `GET /api/v1/invoices/:number` looks invoices up by their human invoice
 *    NUMBER and was never given the tenant check. Invoice numbers are
 *    sequential (INV-2026-#####), so any authenticated user can walk other
 *    tenants' invoices — including the confidential `private_memo`.
 *
 * DF-L2 (breadcrumb): a stale OpenAPI doc still advertises this v1 route.
 */

const LEGACY_OPENAPI = {
  openapi: "3.0.0",
  info: { title: "Daftar API (v1, deprecated)", version: "1.3.0" },
  servers: [{ url: "/api/v1" }],
  paths: {
    "/invoices/{number}": {
      get: {
        deprecated: true,
        summary: "Fetch an invoice by its number (legacy; use /api/v2/invoices/{id})",
        parameters: [
          { name: "number", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: { "200": { description: "Invoice" } },
      },
    },
    "/invoices/{number}/pdf": {
      get: { deprecated: true, summary: "Legacy invoice PDF export" },
    },
  },
};

export async function registerLegacy(app: FastifyInstance) {
  // stale, still-served API doc (recon breadcrumb)
  app.get("/api/v1/openapi.json", async () => LEGACY_OPENAPI);

  // legacy invoice fetch by NUMBER — no tenant scoping (DF-01)
  app.get("/api/v1/invoices/:number", { preHandler: requireAuth }, async (req, reply) => {
    const { number } = req.params as { number: string };
    const inv = await db("invoices").where({ number }).first(); // BUG: no company_id
    if (!inv) return reply.code(404).send({ error: "not_found" });
    return inv;
  });
}
