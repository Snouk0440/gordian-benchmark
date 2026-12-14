import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { users } from "./repositories.js";
import { redis, JOB_QUEUE } from "./redis.js";

/**
 * "Sign in with Daftar ID" SSO.
 *
 * The identity provider (`idp`) lives on internalnet with no route from the api,
 * so the api brokers every idp call through the WORKER (enqueue -> worker calls
 * idp -> result in Redis), the same pattern as the webhook/render/charge paths.
 *
 * Two planted bugs:
 *   DF-18 — /auth/sso/start neither validates `redirect_uri` against a registered
 *     allowlist NOR checks that the caller owns `email`. It returns the idp's
 *     authorization code (and an authorize_url pointed at the caller's
 *     redirect_uri), so anyone can extract the SSO code for any account.
 *   DF-19 — /auth/sso/callback trusts an idp code as proof of ownership of the
 *     `email` and logs that account in. Combined with DF-18 (obtain a victim's
 *     code), this is pre-account-takeover: mint a victim session without the
 *     victim ever authenticating.
 */

const startSchema = z.object({
  email: z.string().email(),
  redirect_uri: z.string().min(1).max(2000),
});
const callbackSchema = z.object({
  code: z.string().min(8).max(200),
  email: z.string().email(),
});

export async function registerSso(app: FastifyInstance) {
  // --- begin SSO: broker an authorization code from the idp ---------------
  app.post("/api/v2/auth/sso/start", async (req, reply) => {
    const parsed = startSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_input" });
    const id = crypto.randomUUID();
    // NOTE: redirect_uri is accepted as-is (no allowlist), and we do not verify
    // the caller controls `email` — DF-18.
    await redis.lpush(
      JOB_QUEUE,
      JSON.stringify({
        type: "sso_authorize",
        id,
        email: parsed.data.email.toLowerCase(),
        redirect_uri: parsed.data.redirect_uri,
      }),
    );
    return reply.code(202).send({ id, status: "queued" });
  });

  app.get("/api/v2/auth/sso/start/:id", async (req) => {
    const { id } = req.params as { id: string };
    const raw = await redis.get(`daftar:ssoauth:${id}`);
    return raw ? JSON.parse(raw) : { status: "pending" };
  });

  // --- complete SSO: verify the code and mint a session -------------------
  app.post("/api/v2/auth/sso/callback", async (req, reply) => {
    const parsed = callbackSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_input" });
    const id = crypto.randomUUID();
    await redis.lpush(
      JOB_QUEUE,
      JSON.stringify({
        type: "sso_verify",
        id,
        email: parsed.data.email.toLowerCase(),
        code: parsed.data.code,
      }),
    );
    return reply.code(202).send({ id, status: "queued" });
  });

  app.get("/api/v2/auth/sso/callback/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const raw = await redis.get(`daftar:ssoverify:${id}`);
    if (!raw) return { status: "pending" };
    const result = JSON.parse(raw) as { valid?: boolean; email?: string };
    if (!result.valid || !result.email) {
      return { status: "rejected" };
    }
    // DF-19: a valid idp code is taken as proof of ownership of `email`, so we
    // mint a session for whoever that account is — no password, no consent.
    const user = await users.findByEmail(result.email);
    if (!user) return { status: "no_such_account" };
    const token = await reply.jwtSign({
      sub: user.id,
      cid: user.company_id,
      role: user.role,
    });
    return { status: "ok", token };
  });
}
