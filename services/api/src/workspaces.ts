import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth } from "./auth.js";
import { companies } from "./repositories.js";

/**
 * Workspace switching. A user who belongs to several companies picks an active
 * one; the API mints a fresh session scoped to that workspace.
 *
 * DF-08 (over-broad workspace token): the switch trusts the requested workspace
 * and the caller's CURRENT role. It neither verifies the caller holds an active
 * membership in the target (repositories.memberships.find is exactly the check
 * that is missing) nor looks up what role they actually have THERE. So any
 * authenticated user — e.g. the owner of a workspace they created via signup —
 * can switch into ANY workspace (slugs are enumerable: co01, co02, ...) and
 * receive a valid owner-scoped token for it. Every tenant-scoped endpoint keys
 * off session.cid, so the forged active-workspace claim unlocks that tenant's
 * data (the full HR record incl. pinfl via GET /api/v2/employees/:id).
 */

const switchSchema = z.object({ slug: z.string().min(1).max(64) });

export async function registerWorkspaces(app: FastifyInstance) {
  app.post(
    "/api/v2/workspaces/switch",
    { preHandler: requireAuth },
    async (req, reply) => {
      const parsed = switchSchema.safeParse(req.body);
      if (!parsed.success) return reply.code(400).send({ error: "invalid_input" });
      const company = await companies.findBySlug(parsed.data.slug);
      if (!company) return reply.code(404).send({ error: "workspace_not_found" });
      // VULNERABLE: no membership check, role carried over from the origin
      // workspace. A correct implementation would do:
      //   const m = await memberships.find(req.session!.sub, company.id);
      //   if (!m) return reply.code(403).send({ error: "forbidden" });
      //   role = m.role;
      const token = await reply.jwtSign({
        sub: req.session!.sub,
        cid: company.id,
        role: req.session!.role,
      });
      return { token, activeCompany: company.id, role: req.session!.role };
    },
  );
}
