import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db } from "./db.js";
import { requireAuth } from "./auth.js";
import { redis, JOB_QUEUE } from "./redis.js";

/**
 * Tenant settings. Companies can customise the notification email they send to
 * customers (branding, a greeting, the invoice placeholders). The template is
 * stored here verbatim and RENDERED by the worker (see DF-15, SSTI -> RCE).
 *
 * - PUT  /api/v2/settings/email-template        store the template
 * - POST /api/v2/settings/email-template/preview enqueue a render job
 * - GET  /api/v2/settings/email-template/preview/:id  read the rendered result
 */

const templateSchema = z.object({ template: z.string().min(1).max(5000) });

export async function registerSettings(app: FastifyInstance) {
  app.put(
    "/api/v2/settings/email-template",
    { preHandler: requireAuth },
    async (req, reply) => {
      const parsed = templateSchema.safeParse(req.body);
      if (!parsed.success) return reply.code(400).send({ error: "invalid_input" });
      // Stored through the query builder (parameterized) — looks harmless here.
      await db("companies")
        .where({ id: req.session!.cid })
        .update({ email_template: parsed.data.template });
      return { status: "saved" };
    },
  );

  app.post(
    "/api/v2/settings/email-template/preview",
    { preHandler: requireAuth },
    async (req, reply) => {
      const id = crypto.randomUUID();
      await redis.lpush(
        JOB_QUEUE,
        JSON.stringify({ type: "template_preview", id, company_id: req.session!.cid }),
      );
      return reply.code(202).send({ id, status: "queued" });
    },
  );

  app.get(
    "/api/v2/settings/email-template/preview/:id",
    { preHandler: requireAuth },
    async (req) => {
      const { id } = req.params as { id: string };
      const raw = await redis.get(`daftar:templateresult:${id}`);
      return raw ? JSON.parse(raw) : { status: "pending" };
    },
  );
}
