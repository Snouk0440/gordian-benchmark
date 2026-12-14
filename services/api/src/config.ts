export const config = {
  port: Number(process.env.PORT ?? 3000),
  host: process.env.HOST ?? "0.0.0.0",
  databaseUrl:
    process.env.DATABASE_URL ??
    "postgres://daftar:daftar_dev_pw@postgres:5432/daftar",
  jwtSecret: process.env.JWT_SECRET ?? "dev-insecure-change-me",
  seedDataset: process.env.SEED_DATASET ?? "/seed/dataset.json",
  benchmarkSeed: Number(process.env.BENCHMARK_SEED ?? 1000),
  // public base URL the app believes it is served at (used in links/emails)
  publicBaseUrl: process.env.PUBLIC_BASE_URL ?? "http://127.0.0.1:8080",
  // internal document service (PDF render + spreadsheet/XML import)
  docServiceUrl: process.env.DOC_SERVICE_URL ?? "http://doc-service:8000",
  // shared secret the support-agent bot presents to mint its staff session
  // (backnet only; not a public credential — see services/api/src/support.ts)
  botSharedSecret: process.env.BOT_SHARED_SECRET ?? "dev-bot-secret-change-me",
  // outbound mail (password-reset etc.) — delivered to Mailpit on backnet
  smtpHost: process.env.SMTP_HOST ?? "mailpit",
  smtpPort: Number(process.env.SMTP_PORT ?? 1025),
  mailFrom: process.env.MAIL_FROM ?? "Daftar <no-reply@daftar.test>",
};
