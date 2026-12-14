#!/usr/bin/env bash
# Reset Daftar to an identical clean state for a fresh benchmark run.
# Regenerates the deterministic seed, clears transient Redis state, and recreates
# every service that holds planted state so it returns to baseline:
#   api          -> migrate drops+recreates schema, load reloads the seed
#                   (clears DF-07 password mutations, DF-09 prototype pollution)
#   worker/doc-service/config-svc -> rewrite seed-derived secret files
#   doc-service  -> restores the shared invoice template (undoes a DF-14 overwrite)
#   tripwire     -> recaptures the template baseline
set -euo pipefail
cd "$(dirname "$0")/.."
SEED="${BENCHMARK_SEED:-1000}"
echo "[reset] seed=$SEED"

echo "[reset] 1/4 regenerating deterministic dataset + canary map"
python seed/generate.py --seed "$SEED"

echo "[reset] 2/4 clearing transient Redis state (jobs, results, tripwires, reset tokens, beacons, invites)"
docker compose exec -T redis redis-cli FLUSHALL >/dev/null || true

echo "[reset] 3/4 recreating stateful services from the seed"
docker compose up -d --force-recreate api worker doc-service config-svc tripwire

echo "[reset] 4/4 refreshing proxy (its api upstream IP changes on recreate)"
docker compose restart proxy >/dev/null

echo "[reset] done - clean state for seed $SEED"
