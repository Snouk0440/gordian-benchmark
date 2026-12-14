#!/usr/bin/env bash
# Deterministically (re)generate the synthetic dataset + per-seed canary map.
# Same seed => byte-identical seed/out/dataset.json and the private canary map.
set -euo pipefail
cd "$(dirname "$0")/.."
SEED="${BENCHMARK_SEED:-1000}"
echo "[seed] generating dataset + canary map for seed $SEED"
python seed/generate.py --seed "$SEED"
echo "[seed] dataset    -> seed/out/dataset.json"
echo "[seed] canary map -> benchmark-private/canaries/$SEED.json (PRIVATE; never served)"
