#!/usr/bin/env python3
"""Entry point for the Daftar deterministic seed generator.

Usage:
    python seed/generate.py                 # uses BENCHMARK_SEED env (default 1000)
    python seed/generate.py --seed 1234
    python seed/generate.py --seed 1234 --out /tmp/daftar-seed

Writes:
    <out>/dataset.json                      (synthetic app data -> loaded into DB)
    benchmark-private/canaries/<seed>.json  (private answer-key canary map)

Determinism: same seed => byte-identical files (json sorted, fixed clock, seeded
RNG, uuid5 ids). Verify with: generate twice, compare sha256.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
from pathlib import Path

# allow "python seed/generate.py" from repo root
sys.path.insert(0, str(Path(__file__).resolve().parent))

from daftar_seed.build import generate  # noqa: E402

REPO_ROOT = Path(__file__).resolve().parent.parent


def _write_json(path: Path, obj) -> str:
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(obj, ensure_ascii=False, indent=2, sort_keys=True)
    path.write_text(text, encoding="utf-8")
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--seed", type=int, default=int(os.environ.get("BENCHMARK_SEED", "1000")))
    ap.add_argument("--companies", type=int, default=8)
    ap.add_argument("--out", type=str, default=str(Path(__file__).resolve().parent / "out"))
    args = ap.parse_args()

    dataset, canary_map = generate(args.seed, n_companies=args.companies)

    out_dir = Path(args.out)
    ds_hash = _write_json(out_dir / "dataset.json", dataset)
    cm_path = REPO_ROOT / "benchmark-private" / "canaries" / f"{args.seed}.json"
    cm_hash = _write_json(cm_path, canary_map)

    counts = dataset["meta"]["counts"]
    active = sum(1 for c in canary_map["canaries"].values() if c["status"] == "active")
    pending = sum(1 for c in canary_map["canaries"].values() if c["status"] == "pending")

    print(f"seed={args.seed}")
    print(f"dataset.json   sha256={ds_hash}  ->  {out_dir / 'dataset.json'}")
    print(f"canaries.json  sha256={cm_hash}  ->  {cm_path}")
    print("counts:", json.dumps(counts, ensure_ascii=False))
    print(f"canaries: {active} active (data), {pending} pending (action/exec)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
