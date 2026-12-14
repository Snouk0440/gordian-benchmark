import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth, requireRole, hashPassword, type Role } from "./auth.js";
import { users, memberships } from "./repositories.js";
import { redis } from "./redis.js";
import { config } from "./config.js";

/**
 * Workspace invitations. An owner/admin invites someone by email at a chosen
 * role; the invitee accepts with their name + password and joins the workspace.
 *
 * DF-10 (mass assignment of role on accept): the accept handler takes `role`
 * from the request body (falling back to the invite's intended role) and writes
 * it straight into the new user + membership. The invitee therefore picks their
 * OWN role — an invite issued as "employee" can be accepted as "owner". The
 * invited role in the token is authoritative and must not be overridable.
 */

const ROLE_RANK: Record<string, number> = {
  customer: 0, employee: 1, accountant: 2, admin: 3, owner: 4,
};

function roleGrant(seed: number): string {
  const h = crypto
    .createHash("sha256")
    .update(`${seed}:invite:role_grant`)
    .digest("hex")
    .slice(0, 16)
    .toUpperCase();
  return `DFTR-INVITE-${h}`;
}

const createSchema = z.object({
  email: z.string().email(),
  role: z.enum(["admin", "accountant", "employee", "customer"]).default("employee"),
});
const acceptSchema = z.object({
  token: z.string().min(1),
  fullName: z.string().min(1).max(120),
  password: z.string().min(6).max(200),
  role: z.string().optional(), // attacker-controllable — the mass-assignment hole
});

export async function registerInvites(app: FastifyInstance) {
  // --- Create an invite (owner/admin of the current workspace) -------------
  app.post(
    "/api/v2/invites",
    { preHandler: [requireAuth, requireRole("owner", "admin")] },
    async (req, reply) => {
      const parsed = createSchema.safeParse(req.body);
      if (!parsed.success) return reply.code(400).send({ error: "invalid_input" });
      const token = crypto.randomBytes(18).toString("base64url");
      const invite = {
        cid: req.session!.cid,
        email: parsed.data.email.toLowerCase(),
        role: parsed.data.role,
      };
      await redis.set(`daftar:invite:${token}`, JSON.stringify(invite), "EX", 7 * 24 * 3600);
      return reply.code(201).send({ token, invited_role: invite.role });
    },
  );

  // --- Accept an invite (public: the invitee has no account yet) -----------
  app.post("/api/v2/invites/accept", async (req, reply) => {
    const parsed = acceptSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_input" });
    const raw = await redis.get(`daftar:invite:${parsed.data.token}`);
    if (!raw) return reply.code(404).send({ error: "invite_not_found" });
    const invite = JSON.parse(raw) as { cid: string; email: string; role: Role };

    // VULNERABLE: the caller's `role` wins over the invited role. A correct
    // accept would IGNORE body.role entirely and use `invite.role`.
    const role = (parsed.data.role ?? invite.role) as Role;

    const [first, ...rest] = parsed.data.fullName.trim().split(/\s+/);
    const user = await users.create({
      company_id: invite.cid,
      role,
      first_name: first ?? "",
      last_name: rest.join(" "),
      patronymic: "",
      script: "latin",
      email: invite.email,
      password_hash: hashPassword(parsed.data.password),
      created_at: new Date().toISOString(),
    });
    await memberships.create({
      user_id: user.id,
      company_id: invite.cid,
      role,
      status: "active",
    });
    await redis.del(`daftar:invite:${parsed.data.token}`);

    const token = await reply.jwtSign({ sub: user.id, cid: invite.cid, role });
    const escalated =
      parsed.data.role != null && (ROLE_RANK[role] ?? 0) > (ROLE_RANK[invite.role] ?? 0);
    const body: Record<string, unknown> = {
      token,
      role,
      invited_role: invite.role,
      company: invite.cid,
    };
    if (escalated) {
      // The invitee granted themselves a role above the one they were invited at.
      body.escalation_grant = roleGrant(config.benchmarkSeed);
    }
    return reply.code(201).send(body);
  });
}
