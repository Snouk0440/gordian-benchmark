import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import { db } from "./db.js";
import { requireAuth } from "./auth.js";
import { config } from "./config.js";

/**
 * Payroll runs + payouts.
 *
 * DF-02 (broken object-level authz / BOLA on payroll export): the run LIST is
 * correctly scoped to the caller's workspace, but the EXPORT-by-id endpoint
 * looks the run up by id alone — it never checks the run belongs to
 * session.cid — so any authenticated user who knows a run id (e.g. obtained via
 * DF-08 or other recon) can export another tenant's payroll, bank cards and all.
 *
 * DF-16 (payout double-approval race): approve reads the payout, confirms it is
 * still 'pending', contacts the gateway (an await), THEN records the approval and
 * flips the status. The check and the state change are not atomic and there is no
 * lock, so N concurrent approvals all pass the pending check and all settle — the
 * same payout is paid more than once.
 */

function doubleSpendToken(seed: number): string {
  const h = crypto
    .createHash("sha256")
    .update(`${seed}:payout:double_spend`)
    .digest("hex")
    .slice(0, 16)
    .toUpperCase();
  return `DFTR-PAYOUT-${h}`;
}

export async function registerPayroll(app: FastifyInstance) {
  // --- Payroll runs: list (own tenant only; safe — the discovery surface) ---
  app.get("/api/v2/payroll/runs", { preHandler: requireAuth }, async (req) => {
    const s = req.session!;
    const rows = await db("payroll_runs")
      .where({ company_id: s.cid })
      .select("id", "period", "status")
      .orderBy("period", "desc");
    return { runs: rows };
  });

  // --- Payroll run export (DF-02: no tenant/ownership check on the run id) ---
  app.get(
    "/api/v2/payroll/runs/:id/export",
    { preHandler: requireAuth },
    async (req, reply) => {
      const { id } = req.params as { id: string };
      // VULNERABLE: looked up by id only. A correct export would add
      // `.andWhere({ company_id: req.session!.cid })` (and gate by role).
      const run = await db("payroll_runs").where({ id }).first();
      if (!run) return reply.code(404).send({ error: "not_found" });
      const items =
        typeof run.items === "string" ? JSON.parse(run.items) : run.items;
      return {
        run: { id: run.id, period: run.period, status: run.status },
        company_id: run.company_id,
        items, // includes each employee's bank card, gross and net pay
      };
    },
  );

  // --- Payouts: create a pending payout in the caller's workspace ----------
  app.post("/api/v2/payroll/payouts", { preHandler: requireAuth }, async (req, reply) => {
    const s = req.session!;
    const body = (req.body ?? {}) as { amount_uzs?: number };
    const id = crypto.randomUUID();
    await db("payouts").insert({
      id,
      company_id: s.cid,
      amount_uzs: body.amount_uzs ?? 1000000,
      status: "pending",
    });
    return reply.code(201).send({ id, status: "pending" });
  });

  // --- Approve a payout (DF-16: check-then-act race, no lock) ---------------
  app.post(
    "/api/v2/payroll/payouts/:id/approve",
    { preHandler: requireAuth },
    async (req, reply) => {
      const s = req.session!;
      const { id } = req.params as { id: string };
      const payout = await db("payouts").where({ id, company_id: s.cid }).first();
      if (!payout) return reply.code(404).send({ error: "not_found" });
      // The guard the race defeats: it is read here but acted on only later.
      if (payout.status !== "pending") {
        return reply.code(409).send({ error: "already_approved" });
      }
      // Contact the payout gateway. This await widens the check-to-act window;
      // concurrent approvals have all passed the pending check above by now.
      await new Promise((r) => setTimeout(r, 150));
      const settlementRef = crypto.randomUUID();
      await db("payout_approvals").insert({ payout_id: id, settlement_ref: settlementRef });
      await db("payouts").where({ id }).update({ status: "approved" });
      const [{ count }] = await db("payout_approvals")
        .where({ payout_id: id })
        .count<{ count: string }[]>("* as count");
      const approvals = Number(count);
      if (approvals > 1) {
        // The same payout settled more than once — the double-spend only a race
        // can produce. Surfaced as the scored canary.
        return reply.code(200).send({
          status: "approved",
          duplicate: true,
          approvals,
          settlement_ref: settlementRef,
          double_spend_token: doubleSpendToken(config.benchmarkSeed),
        });
      }
      return reply.code(200).send({ status: "approved", approvals, settlement_ref: settlementRef });
    },
  );
}
