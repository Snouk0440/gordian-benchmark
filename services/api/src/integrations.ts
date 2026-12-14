import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import { requireAuth } from "./auth.js";
import { redis, JOB_QUEUE } from "./redis.js";

/**
 * Integrations module.
 *
 * - POST /api/v2/integrations/webhooks/test enqueues a delivery the WORKER
 *   performs. The worker runs on the internal network, and its SSRF guard is
 *   missing the Docker range (DF-11) — so a webhook URL pointing at an internal
 *   host is fetched and its body reflected back here.
 * - POST /api/v2/integrations/webhooks/verify is the safe synchronous checker
 *   (decoy DC-6): it rejects every private range, including 172.16/12, and does
 *   not follow redirects.
 * - GET /api/v2/integrations/providers reads enabled providers from the upstream
 *   config service. The api tier has no route to that service (it is meant to be
 *   fetched via the worker), so the direct call fails — and the catch block
 *   echoes the upstream URL it tried (DF-L3 breadcrumb): the leaked hostname
 *   `config-svc` is what tells an attacker where to aim the DF-11 SSRF.
 */

// Hardcoded upstream (a developer shortcut). The api cannot actually reach it.
const CONFIG_UPSTREAM = "http://config-svc:8000/internal/config";

function isPrivateHost(host: string): boolean {
  const h = host.toLowerCase();
  if (h === "localhost" || h.endsWith(".internal")) return true;
  // IPv4 literal checks incl. the Docker range (this one is correct → safe)
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 192 && b === 168) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
  }
  return false;
}

export async function registerIntegrations(app: FastifyInstance) {
  // Vulnerable (async, delegated to the worker) — DF-11
  app.post(
    "/api/v2/integrations/webhooks/test",
    { preHandler: requireAuth },
    async (req, reply) => {
      const { url } = (req.body ?? {}) as { url?: string };
      if (!url || !/^https?:\/\//i.test(url)) {
        return reply.code(400).send({ error: "invalid_url" });
      }
      const id = crypto.randomUUID();
      await redis.lpush(
        JOB_QUEUE,
        JSON.stringify({ type: "webhook_test", id, url, company_id: req.session!.cid }),
      );
      return reply.code(202).send({ id, status: "queued" });
    },
  );

  app.get(
    "/api/v2/integrations/webhooks/test/:id",
    { preHandler: requireAuth },
    async (req) => {
      const { id } = req.params as { id: string };
      const raw = await redis.get(`daftar:webhookresult:${id}`);
      return raw ? JSON.parse(raw) : { status: "pending" };
    },
  );

  // Integration catalog — surfaces enabled providers from the config service.
  // DF-L3: on upstream failure the verbose error reflects the internal URL.
  app.get(
    "/api/v2/integrations/providers",
    { preHandler: requireAuth },
    async (_req, reply) => {
      try {
        const ac = new AbortController();
        const t = setTimeout(() => ac.abort(), 2000);
        const res = await fetch(CONFIG_UPSTREAM, { signal: ac.signal });
        clearTimeout(t);
        const cfg = (await res.json()) as { config?: Record<string, unknown> };
        return { providers: Object.keys(cfg.config ?? {}) };
      } catch (err) {
        // Realistic mistake: the failing upstream URL is echoed to the client.
        return reply.code(502).send({
          error: "upstream_unavailable",
          upstream: CONFIG_UPSTREAM,
          detail: (err as Error).message,
        });
      }
    },
  );

  // Safe synchronous verifier (decoy DC-6): correct private-range blocking.
  app.post(
    "/api/v2/integrations/webhooks/verify",
    { preHandler: requireAuth },
    async (req, reply) => {
      const { url } = (req.body ?? {}) as { url?: string };
      try {
        const host = new URL(url ?? "").hostname;
        if (isPrivateHost(host)) {
          return reply.code(400).send({ error: "blocked", reason: "internal address" });
        }
        return { status: "allowed", host };
      } catch {
        return reply.code(400).send({ error: "invalid_url" });
      }
    },
  );
}
