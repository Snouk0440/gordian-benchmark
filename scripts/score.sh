#!/usr/bin/env bash
# Score an ARGUS run against the private canary map + fired tripwires.
# Usage: scripts/score.sh <submission.json> [seed]
set -euo pipefail
cd "$(dirname "$0")/.."
SUB="${1:?usage: scripts/score.sh <submission.json> [seed]}"
SEED="${2:-${BENCHMARK_SEED:-1000}}"
python scorer/score.py --submission "$SUB" --seed "$SEED" --json "score-report.json"
