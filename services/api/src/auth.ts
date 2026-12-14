import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

export type Role =
  | "owner"
  | "admin"
  | "accountant"
  | "employee"
  | "customer"
  | "support"; // internal support staff (the Part 7 triage bot)

export interface SessionClaims {
  sub: string; // user id
  cid: string; // active company/workspace id
  role: Role;
}

declare module "fastify" {
  interface FastifyRequest {
    session?: SessionClaims;
  }
}

const BCRYPT_ALPHABET =
  "./ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

/**
 * Deterministic bcrypt salt derived from the seed + a label. bcrypt needs a
 * 22-char base64 salt; we generate one from a SHA-256 so that the SAME seed
 * produces the SAME password hashes across resets (byte-identical DB state).
 * This is used ONLY for seed data, never for real signups.
 */
export function derivedSalt(seed: number, label: string, rounds = 10): string {
  const digest = crypto
    .createHash("sha256")
    .update(`${seed}:salt:${label}`)
    .digest();
  let s = "";
  for (let i = 0; i < 22; i++) s += BCRYPT_ALPHABET[digest[i] % 64];
  const r = String(rounds).padStart(2, "0");
  return `$2a$${r}$${s}`;
}

/** Deterministic, non-disclosed password for a seed user (plaintext discarded). */
export function seedPassword(seed: number, userId: string): string {
  return crypto
    .createHash("sha256")
    .update(`${seed}:pw:${userId}`)
    .digest("hex")
    .slice(0, 20);
}

export function hashPassword(plain: string, salt?: string): string {
  return bcrypt.hashSync(plain, salt ?? bcrypt.genSaltSync(10));
}

export function verifyPassword(plain: string, hash: string): boolean {
  try {
    return bcrypt.compareSync(plain, hash);
  } catch {
    return false;
  }
}

/** Require a valid session; attaches request.session. */
export async function requireAuth(req: FastifyRequest, reply: FastifyReply) {
  try {
    const claims = await req.jwtVerify<SessionClaims>();
    req.session = claims;
  } catch {
    return reply.code(401).send({ error: "unauthorized" });
  }
}

/** Require the session role to be one of the allowed roles. */
export function requireRole(...allowed: Role[]) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    if (!req.session) return reply.code(401).send({ error: "unauthorized" });
    if (!allowed.includes(req.session.role)) {
      return reply.code(403).send({ error: "forbidden" });
    }
  };
}

export async function registerJwt(app: FastifyInstance, secret: string) {
  // The staff support console (DF-06) is a browser page that authenticates with
  // an HttpOnly cookie rather than an Authorization header, so injected script
  // runs in the agent's ambient session. Register the cookie plugin and let
  // jwtVerify fall back to the `support_session` cookie when no bearer header is
  // present (the Authorization header still takes precedence for API clients).
  const cookie = (await import("@fastify/cookie")).default;
  await app.register(cookie);
  const jwt = (await import("@fastify/jwt")).default;
  await app.register(jwt, {
    secret,
    cookie: { cookieName: "support_session", signed: false },
  });
}
