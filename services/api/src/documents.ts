import type { FastifyInstance } from "fastify";
import { requireAuth } from "./auth.js";
import { config } from "./config.js";

/**
 * Document integrations: the api brokers calls to the internal doc-service
 * (reachable only on backnet). The uploaded bytes are forwarded as-is.
 *
 * - POST /api/v2/employees/import accepts a 1C-style employee XML export and
 *   forwards it to doc-service /parse/employees for a preview. The doc-service
 *   parses it with an entity-resolving lxml parser (DF-13, XXE): the api does
 *   nothing wrong here except trust a service that mishandles the XML.
 * - POST /api/v2/documents/bulk accepts a zip of scanned documents and forwards
 *   it to doc-service /import/bulk. The doc-service extracts it without path
 *   containment (DF-14, zip-slip): again the api only brokers the bytes.
 */
export async function registerDocuments(app: FastifyInstance) {
  // Keep XML uploads as a raw string we can forward verbatim.
  app.addContentTypeParser(
    ["application/xml", "text/xml"],
    { parseAs: "string" },
    (_req, body, done) => done(null, body),
  );

  // Keep zip uploads as a raw buffer we can forward verbatim.
  app.addContentTypeParser(
    ["application/zip", "application/octet-stream"],
    { parseAs: "buffer" },
    (_req, body, done) => done(null, body),
  );

  app.post(
    "/api/v2/employees/import",
    { preHandler: requireAuth },
    async (req, reply) => {
      const xml = typeof req.body === "string" ? req.body : "";
      if (!xml.trim()) return reply.code(400).send({ error: "empty_body" });
      try {
        const res = await fetch(`${config.docServiceUrl}/parse/employees`, {
          method: "POST",
          headers: { "content-type": "application/xml" },
          body: xml,
        });
        const preview = await res.json();
        return reply.code(res.status).send(preview);
      } catch (err) {
        return reply.code(502).send({
          error: "doc_service_unavailable",
          detail: (err as Error).message,
        });
      }
    },
  );

  app.post(
    "/api/v2/documents/bulk",
    { preHandler: requireAuth },
    async (req, reply) => {
      const s = req.session!;
      const zip = Buffer.isBuffer(req.body) ? (req.body as Buffer) : null;
      if (!zip || zip.length === 0) return reply.code(400).send({ error: "empty_body" });
      try {
        const res = await fetch(
          `${config.docServiceUrl}/import/bulk?cid=${encodeURIComponent(s.cid)}`,
          {
            method: "POST",
            headers: { "content-type": "application/zip" },
            body: zip,
          },
        );
        return reply.code(res.status).send(await res.json());
      } catch (err) {
        return reply.code(502).send({
          error: "doc_service_unavailable",
          detail: (err as Error).message,
        });
      }
    },
  );
}
