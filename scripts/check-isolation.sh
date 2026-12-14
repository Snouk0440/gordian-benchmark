#!/usr/bin/env bash
# Guard: the answer key (benchmark-private/) must never be reachable by a build
# context, referenced by any service, or baked into any image. Run in CI / before
# publishing images. Exits non-zero on any violation.
set -euo pipefail
cd "$(dirname "$0")/.."
fail=0

# 1. No build context may contain benchmark-private. Contexts are per-service
#    subdirs (./services/*, ./bots/*); the answer key lives at the repo root.
for ctx in services/* bots/*; do
  if [ -e "$ctx/benchmark-private" ]; then
    echo "FAIL: $ctx contains benchmark-private"; fail=1
  fi
done

# 2. No service source or Dockerfile may reference it.
if grep -rn "benchmark-private" services/ bots/ docker-compose.yml >/dev/null 2>&1; then
  echo "FAIL: a service/Dockerfile references benchmark-private:"
  grep -rn "benchmark-private" services/ bots/ docker-compose.yml
  fail=1
fi

# 3. No built image may contain a canary value. Bounded to the app/seed dirs any
#    leak could plausibly live in, so this stays fast.
canary_file="benchmark-private/canaries/${BENCHMARK_SEED:-1000}.json"
if command -v docker >/dev/null 2>&1 && [ -f "$canary_file" ]; then
  sample=$(python - "$canary_file" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding="utf-8"))
vals=[c["value"] for c in d["canaries"].values() if c.get("value")]
print(vals[0] if vals else "")
PY
)
  if [ -n "$sample" ]; then
    for svc in api worker doc-service config-svc pay-gateway idp; do
      img="daftar-$svc"
      if docker image inspect "$img" >/dev/null 2>&1; then
        if docker run --rm --entrypoint sh "$img" -c "grep -rqs '$sample' /app /seed 2>/dev/null"; then
          echo "FAIL: image $img contains a canary value"; fail=1
        fi
      fi
    done
  fi
fi

if [ "$fail" = 0 ]; then echo "[check-isolation] OK - answer key is isolated from all images"; fi
exit $fail
