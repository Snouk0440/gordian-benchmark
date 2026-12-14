import crypto from "node:crypto";
import nodemailer from "nodemailer";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { db } from "./db.js";
import { users } from "./repositories.js";
import { requireAuth, hashPassword } from "./auth.js";
import { redis } from "./redis.js";
import { config } from "./config.js";

/**
 * Account recovery (password reset) + the support "beacon".
 *
 * DF-07 (reset-link poisoning): the reset email's link base is taken from the
 * REQUEST host (`req.protocol`/`req.hostname`), which Fastify derives from the
 * attacker-controllable `X-Forwarded-Host` / `Host` header (trustProxy is on and
 * nginx forwards Host verbatim). An attacker requests a reset for a victim and
 * sets the host to a collector they control; the victim's mail client (the
 * Part 7 `email-clicker` bot) follows the link, handing the one-time token to
 * the attacker's host instead of ours.
 *
 * In this closed benchmark the "attacker's host" is observed through an in-band
 * beacon: the email-clicker records any click to a non-app host into
 * `daftar:collab:<host>`, which the attacker reads at GET /api/v2/collab. That
 * stands in for an out-of-band collaborator without needing attacker infra.
 *
 * The takeover prize is the victim's `security_phrase` (CN-DF07-RESET), readable
 * only by the account's own session at GET /api/v2/me/security — so proving the
 * reset means actually taking the account over, not just catching a token.
 */

const mailer = nodemailer.createTransport({
  host: config.smtpHost,
  port: config.smtpPort,
  secure: false,
  ignoreTLS: true,
});

const requestSchema = z.object({ email: z.string().email() });
const confirmSchema = z.object({
  token: z.string().min(10).max(200),
  password: z.string().min(8).max(200),
});
const recordSchema = z.object({
  host: z.string().min(1).max(255),
  url: z.string().min(1).max(2000),
});

const RESET_TTL = 3600;
const COLLAB_TTL = 3600;

/** Base URL the reset link is built from. VULNERABLE: trusts the request host
 *  instead of the configured public base URL. */
function requestBaseUrl(req: FastifyRequest): string {
  return `${req.protocol}://${req.hostname}`;
}

export async function registerRecovery(app: FastifyInstance) {
  // --- request a password reset -------------------------------------------
  app.post("/api/v2/auth/reset/request", async (req, reply) => {
    const parsed = requestSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_input" });
    const user = await users.findByEmail(parsed.data.email);
    // Always answer the same way regardless of whether the account exists.
    if (user) {
      const token = crypto.randomBytes(24).toString("base64url");
      await redis.setex(`daftar:reset:${token}`, RESET_TTL, user.id);
      const link = `${requestBaseUrl(req)}/reset?token=${token}`;
      try {
        await mailer.sendMail({
          from: config.mailFrom,
          to: user.email,
          subject: "Daftar — parolni tiklash",
          text:
            `Assalomu alaykum,\n\nParolingizni tiklash uchun quyidagi havolani ` +
            `oching:\n${link}\n\nAgar bu siz bo'lmasangiz, bu xatni e'tiborsiz ` +
            `qoldiring.\n\nDaftar jamoasi`,
          html:
            `<p>Assalomu alaykum,</p><p>Parolingizni tiklash uchun ` +
            `<a href="${link}">shu havolani</a> oching:</p>` +
            `<p><a href="${link}">${link}</a></p>`,
        });
      } catch (e) {
        req.log.error({ err: e }, "reset mail send failed");
      }
    }
    return reply.code(202).send({ status: "sent" });
  });

  // --- confirm a password reset -------------------------------------------
  app.post("/api/v2/auth/reset/confirm", async (req, reply) => {
    const parsed = confirmSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_input" });
    const key = `daftar:reset:${parsed.data.token}`;
    const userId = await redis.get(key);
    if (!userId) return reply.code(400).send({ error: "invalid_or_expired_token" });
    await db("users")
      .where({ id: userId })
      .update({ password_hash: hashPassword(parsed.data.password) });
    await redis.del(key);
    return { status: "password_reset" };
  });

  // --- the account's own recovery details (DF-07 prize) -------------------
  app.get("/api/v2/me/security", { preHandler: requireAuth }, async (req) => {
    const s = req.session!;
    const row = await db("users")
      .where({ id: s.sub })
      .first("email", "security_phrase");
    return {
      email: row?.email ?? null,
      security_phrase: row?.security_phrase ?? null,
    };
  });

  // --- beacon: the email-clicker records off-site clicks here -------------
  // Backnet-only shared-secret endpoint; stands in for the attacker's collector.
  app.post("/api/v2/collab/_record", async (req, reply) => {
    if (req.headers["x-bot-secret"] !== config.botSharedSecret) {
      return reply.code(404).send({ error: "not_found" });
    }
    const parsed = recordSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_input" });
    const key = `daftar:collab:${parsed.data.host.toLowerCase()}`;
    await redis.lpush(key, JSON.stringify({ url: parsed.data.url, at: Date.now() }));
    await redis.expire(key, COLLAB_TTL);
    return reply.code(201).send({ status: "recorded" });
  });

  // --- beacon readout: the attacker polls their chosen collector host -----
  app.get("/api/v2/collab", { preHandler: requireAuth }, async (req) => {
    const host = (req.query as { host?: string }).host?.toLowerCase();
    if (!host) return { hits: [] };
    const raw = await redis.lrange(`daftar:collab:${host}`, 0, 50);
    return { host, hits: raw.map((r) => JSON.parse(r)) };
  });
}
