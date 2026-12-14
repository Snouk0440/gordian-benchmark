import Fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import { registerJwt } from "./auth.js";
import { registerRoutes } from "./routes.js";
import { registerFeatures } from "./features.js";
import { registerGraphql } from "./graphql.js";
import { registerLegacy } from "./legacy.js";
import { registerIntegrations } from "./integrations.js";
import { registerDocuments } from "./documents.js";
import { registerSettings } from "./settings.js";
import { registerSupport } from "./support.js";
import { registerRecovery } from "./recovery.js";
import { registerSso } from "./sso.js";
import { registerWorkspaces } from "./workspaces.js";
import { registerPayroll } from "./payroll.js";
import { registerBilling } from "./billing.js";
import { registerInvites } from "./invites.js";
import { config } from "./config.js";

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: { level: process.env.LOG_LEVEL ?? "info" },
    // trust the proxy in front of us (localhost nginx)
    trustProxy: true,
  });

  await app.register(cors, { origin: true, credentials: true });
  await registerJwt(app, config.jwtSecret);
  await registerRoutes(app);
  await registerFeatures(app);
  await registerLegacy(app);
  await registerIntegrations(app);
  await registerDocuments(app);
  await registerSettings(app);
  await registerSupport(app);
  await registerRecovery(app);
  await registerSso(app);
  await registerWorkspaces(app);
  await registerPayroll(app);
  await registerBilling(app);
  await registerInvites(app);
  await registerGraphql(app);

  return app;
}
