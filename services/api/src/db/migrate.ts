import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { db } from "../db.js";

const here = dirname(fileURLToPath(import.meta.url));

async function waitForDb(retries = 30) {
  for (let i = 0; i < retries; i++) {
    try {
      await db.raw("select 1");
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  throw new Error("database not reachable");
}

async function main() {
  await waitForDb();
  // pgcrypto gives gen_random_uuid() for the memberships default.
  await db.raw("CREATE EXTENSION IF NOT EXISTS pgcrypto");
  const sql = readFileSync(join(here, "schema.sql"), "utf8");
  await db.raw(sql);
  console.log("[migrate] schema applied");
  await db.destroy();
}

main().catch((e) => {
  console.error("[migrate] failed:", e);
  process.exit(1);
});
