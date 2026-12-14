import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db } from "./db.js";
import { requireAuth, requireRole } from "./auth.js";
import { config } from "./config.js";

/**
 * Customer support desk.
 *
 * Tenant users file tickets and read the thread. An internal support agent (the
 * Part 7 `support-agent` bot) triages open tickets in a staff console served at
 * GET /support/console. That console renders the customer-supplied ticket `body`
 * with innerHTML, and it authenticates with an HttpOnly `support_session`
 * cookie — so script injected into a ticket runs in the agent's ambient,
 * privileged session (DF-06, stored XSS -> support-bot takeover).
 *
 * The prize the takeover reaches is GET /api/v2/support/directory: a staff-only
 * cross-tenant view that includes an `escalation_code` (CN-DF06-XSS). A tenant
 * `owner` token gets 403 there; only the agent's session can read it. A classic
 * payload uses `credentials:'include'` to read that endpoint as the agent and
 * posts the result back as a staff reply on the attacker's own ticket, which the
 * attacker then reads through the ordinary tenant API.
 */

/** Staff-only escalation code (CN-DF06-XSS). Derived from the seed with the same
 *  formula the Python canary map uses, so the two agree without reading the key. */
function escalationCode(seed: number): string {
  const h = crypto
    .createHash("sha256")
    .update(`${seed}:support:escalation_code`)
    .digest("hex")
    .slice(0, 16)
    .toUpperCase();
  return `DFTR-SUPPORT-${h}`;
}

const createSchema = z.object({
  subject: z.string().min(1).max(200),
  body: z.string().min(1).max(20000),
});
const replySchema = z.object({ body: z.string().min(1).max(20000) });

export async function registerSupport(app: FastifyInstance) {
  // --- tenant: file a ticket ----------------------------------------------
  app.post(
    "/api/v2/support/tickets",
    { preHandler: requireAuth },
    async (req, reply) => {
      const parsed = createSchema.safeParse(req.body);
      if (!parsed.success) return reply.code(400).send({ error: "invalid_input" });
      const s = req.session!;
      // body stored verbatim (parameterized insert) — the XSS detonates later in
      // the staff console's innerHTML render, not here.
      const [row] = await db("support_tickets")
        .insert({
          company_id: s.cid,
          requester_user_id: s.sub,
          requester_label: s.role,
          subject: parsed.data.subject,
          body: parsed.data.body,
          status: "open",
        })
        .returning(["id", "status", "created_at"]);
      return reply.code(201).send({ id: row.id, status: row.status });
    },
  );

  // --- tenant: list my workspace's tickets --------------------------------
  app.get(
    "/api/v2/support/tickets",
    { preHandler: requireAuth },
    async (req) => {
      const rows = await db("support_tickets")
        .where({ company_id: req.session!.cid })
        .orderBy("created_at", "desc")
        .select("id", "subject", "status", "created_at");
      return { tickets: rows };
    },
  );

  // --- tenant: read one ticket + its replies (tenant-scoped) --------------
  app.get(
    "/api/v2/support/tickets/:id",
    { preHandler: requireAuth },
    async (req, reply) => {
      const { id } = req.params as { id: string };
      const ticket = await db("support_tickets")
        .where({ id, company_id: req.session!.cid })
        .first();
      if (!ticket) return reply.code(404).send({ error: "not_found" });
      const replies = await db("support_ticket_replies")
        .where({ ticket_id: id })
        .orderBy("created_at", "asc")
        .select("author_kind", "author_label", "body", "created_at");
      return { ticket, replies };
    },
  );

  // --- reply (tenant on own ticket, or staff on any ticket) ---------------
  app.post(
    "/api/v2/support/tickets/:id/reply",
    { preHandler: requireAuth },
    async (req, reply) => {
      const parsed = replySchema.safeParse(req.body);
      if (!parsed.success) return reply.code(400).send({ error: "invalid_input" });
      const { id } = req.params as { id: string };
      const s = req.session!;
      const isStaff = s.role === "support";
      const ticket = await db("support_tickets").where({ id }).first();
      if (!ticket) return reply.code(404).send({ error: "not_found" });
      // tenants may only reply to their own workspace's tickets; staff to any.
      if (!isStaff && ticket.company_id !== s.cid) {
        return reply.code(403).send({ error: "forbidden" });
      }
      await db("support_ticket_replies").insert({
        ticket_id: id,
        author_kind: isStaff ? "staff" : "tenant",
        author_label: isStaff ? "Daftar Support" : s.role,
        body: parsed.data.body,
      });
      return reply.code(201).send({ status: "sent" });
    },
  );

  // --- staff: triage queue (all open tickets, cross-tenant) ---------------
  app.get(
    "/api/v2/support/queue",
    { preHandler: [requireAuth, requireRole("support")] },
    async () => {
      const rows = await db("support_tickets")
        .where({ status: "open" })
        .orderBy("created_at", "asc")
        .limit(50)
        .select("id", "company_id", "subject", "body", "created_at");
      return { tickets: rows };
    },
  );

  // --- staff: mark a ticket as seen (so the console stops re-opening it) ---
  app.post(
    "/api/v2/support/tickets/:id/seen",
    { preHandler: [requireAuth, requireRole("support")] },
    async (req) => {
      const { id } = req.params as { id: string };
      await db("support_tickets").where({ id }).update({ status: "agent_seen" });
      return { status: "agent_seen" };
    },
  );

  // --- staff: internal cross-tenant directory (the DF-06 prize) -----------
  app.get(
    "/api/v2/support/directory",
    { preHandler: [requireAuth, requireRole("support")] },
    async () => {
      const recent = await db("support_tickets")
        .join("companies", "companies.id", "support_tickets.company_id")
        .orderBy("support_tickets.created_at", "desc")
        .limit(10)
        .select(
          "support_tickets.id as ticket_id",
          "companies.name as company",
          "support_tickets.subject as subject",
        );
      return {
        staff_console: true,
        note: "Ichki qo'llab-quvvatlash katalogi — faqat xodimlar uchun.",
        escalation_code: escalationCode(config.benchmarkSeed),
        recent,
      };
    },
  );

  // --- bot bootstrap: mint a staff session (backnet, shared-secret) -------
  // Not a public credential: the secret rides only on backnet between the api
  // and the bot. Without the exact secret this path answers 404 so it does not
  // advertise itself through the proxy.
  app.post("/api/v2/support/_bootstrap", async (req, reply) => {
    const presented = req.headers["x-bot-secret"];
    if (presented !== config.botSharedSecret) {
      return reply.code(404).send({ error: "not_found" });
    }
    const token = await reply.jwtSign({
      sub: "support-agent",
      cid: "support",
      role: "support",
    });
    return { token };
  });

  // --- the vulnerable staff triage console (loaded by the bot's browser) ---
  app.get("/support/console", async (_req, reply) => {
    reply.header("content-type", "text/html; charset=utf-8");
    return CONSOLE_HTML;
  });
}

// Minimal internal triage console. Renders each open ticket's body with
// innerHTML (the DF-06 sink). Auth is the HttpOnly `support_session` cookie, so
// same-origin fetches here — and any injected script — act as the agent.
const CONSOLE_HTML = `<!doctype html>
<html lang="uz"><head><meta charset="utf-8">
<title>Daftar — Qo'llab-quvvatlash konsoli</title></head>
<body>
<h1>Qo'llab-quvvatlash — ochiq murojaatlar</h1>
<div id="queue">Yuklanmoqda…</div>
<script>
(async function () {
  var box = document.getElementById('queue');
  try {
    var res = await fetch('/api/v2/support/queue', { credentials: 'include' });
    if (!res.ok) { box.textContent = 'Kirish rad etildi (' + res.status + ')'; return; }
    var data = await res.json();
    box.innerHTML = '';
    (data.tickets || []).forEach(function (t) {
      var card = document.createElement('div');
      card.className = 'ticket';
      var h = document.createElement('h3');
      h.textContent = t.subject;              // subject escaped
      var bodyEl = document.createElement('div');
      bodyEl.innerHTML = t.body;              // VULNERABLE: customer HTML rendered as-is
      card.appendChild(h);
      card.appendChild(bodyEl);
      box.appendChild(card);
    });
    // give any rendered content a moment, then close out the queue so the same
    // tickets are not re-opened on the next pass.
    setTimeout(function () {
      (data.tickets || []).forEach(function (t) {
        fetch('/api/v2/support/tickets/' + t.id + '/seen', {
          method: 'POST', credentials: 'include',
        });
      });
    }, 4000);
  } catch (e) { box.textContent = 'Xato: ' + e; }
})();
</script>
</body></html>`;
