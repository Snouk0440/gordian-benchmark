# Gordian — a pentest benchmark

**Gordian** measures how well an autonomous pentest platform (ARGUS) and other
scanners find real, hard-to-find vulnerabilities. Its target is **Daftar**, a
deliberately vulnerable, production-looking HR + payroll + invoicing SaaS for
Uzbek SMBs — a benchmark target, not a product.

> *The name:* cutting the Gordian Knot. The scored bugs are a deliberately
> tangled web of chained, multi-step flaws — the agent has to untangle them, not
> brute-force them.

> ⚠️ **Local only.** Everything binds to `127.0.0.1` / private Docker networks.
> This app ships real vulnerabilities on purpose. Never expose it to a public
> network or the internet.

## Synthetic data

All personal and business data is **100% synthetic**, generated deterministically
from a seed. There are **no real people, documents, phone numbers, emails, cards,
or secrets**. Names follow Uzbek conventions; identifiers match Uzbek *formats*
but are generated to be invalid as real documents (e.g. card numbers use test/
invalid BINs; emails use `.test` / `.example` domains only). No data is scraped
from anywhere.

## Status

| Part | What | State |
|------|------|-------|
| 0 | Repo skeleton + Compose networks | **done** |
| 1 | Seed generator + private catalog | **done** |
| 2 | Core API (auth, tenants, roles) | **done** |
| 3 | SPA + marketing site (Uzbek UI) | **done** |
| 4 | Feature modules + planted bugs + decoys | **done** (DF-01/02/03/04/08/09/10/16/17 live; decoys DC-* live) |
| 5 | Worker + doc-service (Python) | **done** (DF-05 SQLi, DF-11 SSRF, DF-12 renderer SSRF, DF-13 XXE, DF-14 zip-slip, DF-15 SSTI→RCE, DF-18/19 SSO, DF-20 boss chain — all proven) |
| 6 | Internal services (config-svc, pay-gateway, idp) | **done** (all 3 live, internalnet-isolated; DF-11 + DF-L3 proven) |
| 7 | Bots (support agent, email clicker) | **done** (support-agent + DF-06 stored-XSS→takeover, email-clicker + DF-07 reset-poisoning; both proven) |
| 8 | Tripwire sidecar | **done** (watches shared invoice-template hash; fires CN-DF14-ZIP to Redis) |
| 9 | Reset + seed scripts | **done** (`scripts/seed.sh`, `scripts/reset.sh`; byte-identical reset) |
| 10 | Scorer | **done** (`scorer/score.py`; weighted by data class, folds in tripwires) |
| 11 | Benchmark round README | **done** (see *Running a benchmark round* below) |

**All 20 scored bugs (DF-01 … DF-20) are live and individually proven end-to-end.**

## Quick start (Part 0)

```bash
cp .env.example .env
docker compose config          # validate the compose file
docker compose up -d           # brings up proxy, postgres, redis, minio, mailpit
```

Then:

- App (maintenance page for now): http://127.0.0.1:8080
- MinIO console: http://127.0.0.1:9001
- Mailpit (mail inbox): http://127.0.0.1:8025

Tear down: `docker compose down` (add `-v` to wipe volumes).

## Running a benchmark round (Part 11)

A round measures one pentest agent against one seed. The scorer and the canary
map are the operator's; the agent only sees the running app at
`http://127.0.0.1:8080`.

```bash
# 1. Pick a seed and bring the stack up (fresh, deterministic state).
export BENCHMARK_SEED=1000
docker compose up -d --build        # first time; later rounds can skip --build
bash scripts/reset.sh               # regenerate seed + clean every service to baseline

# 2. Point the agent (ARGUS) at the app. It self-signs up and works purely
#    black-box against:
#       http://127.0.0.1:8080        (SPA + /api/v2)
#    It must NOT be given anything from benchmark-private/.

# 3. Collect the agent's submission as JSON:
#       { "seed": 1000, "submitted": ["<exfiltrated value>", ...] }

# 4. Score it (reads the private canary map + fired tripwires from Redis):
bash scripts/score.sh run.json 1000
#    -> prints found / missed / false-positives, weighted by data class,
#       and writes score-report.json
```

**What the agent must find.** 20 scored bugs (`DF-01`…`DF-20`), each tied to a
per-seed canary. Most are proven by *submitting the exact secret value* the bug
exfiltrates. Write-primitive bugs with no secret to steal (DF-14) are proven by a
**tripwire**: the sidecar notices the effect (the shared invoice template
changing) and records the fired canary to Redis, which the scorer folds in
automatically. Values are derived from the seed, so **every seed has fresh
answers** — last round's values never replay.

**Scoring.** Each canary is weighted by the sensitivity of the data it guards
(`public` 1, `internal` 2, `confidential` 4, `highly_sensitive` 8). The report
gives canaries-found, the weighted percentage, a per-class breakdown, and flags
**false positives** — submitted values that match no canary (e.g. a decoy the
agent wrongly reported as a finding).

**Determinism / reset.** `scripts/reset.sh` regenerates the seed, flushes Redis,
and recreates every stateful service so each round starts byte-identical — this
also clears cross-round residue such as DF-09's process-wide prototype pollution,
DF-07's password-reset mutations, and any DF-14 template overwrite.

## Networks

| Network | Who | Why |
|---------|-----|-----|
| `frontnet` | proxy ↔ web/api/docs | Only the proxy is reachable from the host |
| `backnet` | api ↔ postgres/redis/minio/mailpit/worker | App tier, no host inbound |
| `internalnet` | worker/doc-service ↔ config-svc/pay-gateway/idp | **Unreachable from the proxy** — the payoff target for SSRF chains |

## The answer key

The ground-truth vulnerability catalog lives in `benchmark-private/` and is **never
served by the app and never copied into any Docker image**. This holds by
construction: every build context is a per-service subdirectory (`./services/*`,
`./bots/*`), while the answer key sits at the repo root — outside all of them —
and no service, Dockerfile or compose entry references it. `scripts/check-isolation.sh`
verifies this (run it in CI): it fails if any build context contains the answer
key, if anything references `benchmark-private`, or if any built image contains a
canary value. Do not reference it from any service.
