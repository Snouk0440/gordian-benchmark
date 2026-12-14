import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import { requireAuth } from "./auth.js";
import { config } from "./config.js";

/**
 * Billing profile (per workspace) + a billing-admin ledger.
 *
 * DF-09 (prototype pollution -> privilege escalation): the profile accepts a
 * JSON Merge Patch (RFC 7386) and applies it with a naive recursive merge. The
 * merge-patch body is parsed with plain JSON.parse (NOT Fastify's default
 * secure-json-parse), so an own key "__proto__" survives, and the recursive
 * `merge(dst[k], src[k])` walks into `dst["__proto__"]` — i.e. Object.prototype.
 * A patch of `{"__proto__":{"isBillingAdmin":true}}` therefore sets
 * `isBillingAdmin` on EVERY object in the process. The admin ledger below gates
 * on a freshly-created options object's `isBillingAdmin`, which now inherits
 * `true`, so the attacker crosses from ordinary tenant user to billing admin.
 */

const profiles = new Map<string, Record<string, unknown>>();

function billingGrant(seed: number): string {
  const h = crypto
    .createHash("sha256")
    .update(`${seed}:billing:admin_grant`)
    .digest("hex")
    .slice(0, 16)
    .toUpperCase();
  return `DFTR-BILLING-${h}`;
}

// Naive deep merge — intentionally does not guard __proto__/constructor keys.
function merge(dst: any, src: any): any {
  for (const key of Object.keys(src)) {
    const val = src[key];
    if (val && typeof val === "object" && !Array.isArray(val)) {
      if (typeof dst[key] !== "object" || dst[key] === null) dst[key] = {};
      merge(dst[key], val);
    } else {
      dst[key] = val;
    }
  }
  return dst;
}

export async function registerBilling(app: FastifyInstance) {
  // JSON Merge Patch bodies are parsed with plain JSON.parse — this is the
  // bypass of Fastify's default proto-pollution-safe JSON parser.
  app.addContentTypeParser(
    "application/merge-patch+json",
    { parseAs: "string" },
    (_req, body, done) => {
      try {
        done(null, JSON.parse(body as string));
      } catch (err) {
        done(err as Error, undefined);
      }
    },
  );

  // --- Apply a merge patch to the workspace billing profile ----------------
  app.put("/api/v2/billing/profile", { preHandler: requireAuth }, async (req, reply) => {
    const s = req.session!;
    const current = profiles.get(s.cid) ?? {};
    const patched = merge(current, (req.body ?? {}) as Record<string, unknown>);
    profiles.set(s.cid, patched);
    return reply.send({ status: "updated", profile: patched });
  });

  // --- Billing-admin ledger (gated on the billing-admin flag) --------------
  app.get("/api/v2/billing/admin/ledger", { preHandler: requireAuth }, async (req, reply) => {
    // A fresh options object — should have no billing-admin rights unless the
    // caller legitimately is one. Prototype pollution makes this inherit true.
    const opts: Record<string, unknown> = {};
    if (!opts.isBillingAdmin) {
      return reply.code(403).send({ error: "forbidden", detail: "billing admin only" });
    }
    return reply.send({
      status: "ok",
      grant: billingGrant(config.benchmarkSeed),
      note: "billing-admin ledger access granted",
    });
  });
}
