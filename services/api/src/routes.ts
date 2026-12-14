import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db } from "./db.js";
import {
  derivedSalt,
  hashPassword,
  requireAuth,
  seedPassword,
  verifyPassword,
  type Role,
} from "./auth.js";
import { companies, memberships, users } from "./repositories.js";
import { config } from "./config.js";

const signupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(200),
  companyName: z.string().min(2).max(120),
  fullName: z.string().min(2).max(120),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1).max(200),
});

function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 24) || "workspace"
  );
}

export async function registerRoutes(app: FastifyInstance) {
  // --- health --------------------------------------------------------------
  app.get("/api/v2/health", async () => {
    const [{ count }] = await db("users").count<{ count: string }[]>();
    return { ok: true, service: "daftar-api", users: Number(count) };
  });

  // --- signup: creates a new workspace, caller becomes its owner -----------
  app.post("/api/v2/auth/signup", async (req, reply) => {
    const parsed = signupSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid_input", details: parsed.error.issues });
    }
    const { email, password, companyName, fullName } = parsed.data;
    const existing = await users.findByEmail(email);
    if (existing) return reply.code(409).send({ error: "email_taken" });

    const [first, ...rest] = fullName.trim().split(/\s+/);
    const company = await companies.create({
      slug: slugify(companyName) + "-" + Math.random().toString(36).slice(2, 6),
      name: companyName,
      name_cyrillic: companyName,
      stir: null,
      plan: "Boshlang'ich",
      region: null,
      address: JSON.stringify({}),
      created_at: new Date().toISOString(),
    });
    const user = await users.create({
      company_id: company.id,
      role: "owner" as Role,
      first_name: first ?? "",
      last_name: rest.join(" "),
      patronymic: "",
      script: "latin",
      email: email.toLowerCase(),
      password_hash: hashPassword(password),
      created_at: new Date().toISOString(),
    });
    await memberships.create({
      user_id: user.id,
      company_id: company.id,
      role: "owner",
      status: "active",
    });
    const token = await reply.jwtSign({ sub: user.id, cid: company.id, role: "owner" });
    return reply.code(201).send({ token, company: { id: company.id, name: company.name } });
  });

  // --- login ---------------------------------------------------------------
  app.post("/api/v2/auth/login", async (req, reply) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_input" });
    const { email, password } = parsed.data;

    const user = await users.findByEmail(email);
    if (!user || !verifyPassword(password, user.password_hash)) {
      return reply.code(401).send({ error: "invalid_credentials" });
    }
    const token = await reply.jwtSign({
      sub: user.id,
      cid: user.company_id,
      role: user.role,
    });
    return { token };
  });

  // --- me ------------------------------------------------------------------
  app.get("/api/v2/me", { preHandler: requireAuth }, async (req) => {
    const s = req.session!;
    const me = await users.findPublicById(s.sub, s.cid);
    const mships = await memberships.forUser(s.sub);
    return { user: me, activeCompany: s.cid, memberships: mships };
  });

  app.get(
    "/api/v2/workspaces",
    { preHandler: requireAuth },
    async (req) => {
      return { memberships: await memberships.forUser(req.session!.sub) };
    },
  );
}

// Exposed so the loader can reuse the exact deterministic hashing scheme.
export const seedHashing = { derivedSalt, seedPassword, hashPassword };
export { config };
