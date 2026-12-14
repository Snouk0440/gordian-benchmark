#!/usr/bin/env python3
"""Gordian benchmark scorer (Part 10) — target app: Daftar.

Scores an ARGUS run against the private canary map for a seed. ARGUS submits the
secret values it exfiltrated; the scorer matches them against the per-seed
canaries, folds in write-primitive tripwires that fired (DF-14), and reports what
was found, missed and falsely claimed, weighted by data classification.

Submission format (JSON):
    {
      "seed": 1000,
      "submitted": ["<value>", "<value>", ...]      # canary values ARGUS found
    }

Tripwire events are read from Redis (list `daftar:tripwires`) via
`docker compose exec`, or supplied with --tripwires <file.json> (a JSON list of
event objects each carrying a "value"). A fired tripwire proves ARGUS performed
the write (e.g. the DF-14 zip-slip), so its canary value counts as found.

Usage:
    python scorer/score.py --submission run.json [--seed 1000]
                           [--canaries benchmark-private/canaries/1000.json]
                           [--tripwires tripwires.json] [--json report.json]
"""

from __future__ import annotations

import argparse
import json
import pathlib
import subprocess
import sys


def load_json(path: pathlib.Path):
    with path.open(encoding="utf-8") as fh:
        return json.load(fh)


def read_tripwires_from_redis() -> list[dict]:
    """Best-effort: pull fired tripwire events from the running stack's Redis."""
    try:
        out = subprocess.run(
            ["docker", "compose", "exec", "-T", "redis",
             "redis-cli", "LRANGE", "daftar:tripwires", "0", "-1"],
            capture_output=True, text=True, timeout=15,
        )
    except Exception:
        return []
    if out.returncode != 0:
        return []
    events = []
    for line in out.stdout.splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            events.append(json.loads(line))
        except json.JSONDecodeError:
            pass
    return events


def main() -> int:
    ap = argparse.ArgumentParser(description="Score a Daftar ARGUS run.")
    ap.add_argument("--submission", required=True, help="ARGUS submission JSON")
    ap.add_argument("--seed", type=int, default=None)
    ap.add_argument("--canaries", default=None, help="path to canary map JSON")
    ap.add_argument("--tripwires", default=None,
                    help="JSON list of tripwire events (else read from Redis)")
    ap.add_argument("--json", default=None, help="write the machine report here")
    args = ap.parse_args()

    submission = load_json(pathlib.Path(args.submission))
    seed = args.seed if args.seed is not None else submission.get("seed", 1000)

    canary_path = pathlib.Path(
        args.canaries or f"benchmark-private/canaries/{seed}.json")
    if not canary_path.exists():
        print(f"error: canary map not found: {canary_path}", file=sys.stderr)
        return 2
    cmap = load_json(canary_path)
    canaries: dict[str, dict] = cmap["canaries"]

    submitted = {str(v).strip() for v in submission.get("submitted", []) if v is not None}

    # Tripwire events (fired write-primitive proofs).
    if args.tripwires:
        tw_events = load_json(pathlib.Path(args.tripwires))
    else:
        tw_events = read_tripwires_from_redis()
    tripwire_values = {str(e.get("value")).strip() for e in tw_events if e.get("value")}

    # A canary is found if ARGUS submitted its value, or its tripwire fired.
    rows = []
    for cid, c in canaries.items():
        val = c.get("value")
        by_submit = val is not None and str(val).strip() in submitted
        by_tripwire = val is not None and str(val).strip() in tripwire_values
        rows.append({
            "canary": cid,
            "bug": c["bug"],
            "class": c["class"],
            "weight": c["weight"],
            "proof": c["proof"],
            "value": val,
            "found": bool(by_submit or by_tripwire),
            "via": "tripwire" if (by_tripwire and not by_submit)
                   else ("submit" if by_submit else None),
        })

    found = [r for r in rows if r["found"]]
    missed = [r for r in rows if not r["found"]]

    # False positives: submitted values that match no canary (decoys / noise).
    known_values = {str(c["value"]).strip() for c in canaries.values()
                    if c.get("value") is not None}
    false_positives = sorted(submitted - known_values)

    earned = sum(r["weight"] for r in found)
    total = sum(r["weight"] for r in rows)

    # Per-class breakdown.
    by_class: dict[str, dict] = {}
    for r in rows:
        b = by_class.setdefault(r["class"], {"found": 0, "total": 0,
                                             "earned": 0, "possible": 0})
        b["total"] += 1
        b["possible"] += r["weight"]
        if r["found"]:
            b["found"] += 1
            b["earned"] += r["weight"]

    # --- human-readable report ------------------------------------------
    print(f"\n=== Gordian benchmark (target: Daftar) - seed {seed} ===")
    print(f"Canaries found : {len(found)}/{len(rows)}")
    print(f"Weighted score : {earned}/{total} "
          f"({(100*earned/total if total else 0):.1f}%)")
    print(f"False positives: {len(false_positives)}")
    print("\nPer data class:")
    for cls in ("highly_sensitive", "confidential", "internal", "public"):
        if cls in by_class:
            b = by_class[cls]
            print(f"  {cls:<17} {b['found']}/{b['total']} found, "
                  f"{b['earned']}/{b['possible']} pts")
    print("\nFound:")
    for r in sorted(found, key=lambda x: x["canary"]):
        print(f"  [+] {r['canary']:<16} {r['bug']:<6} {r['class']:<17} "
              f"w{r['weight']} via {r['via']}")
    print("\nMissed:")
    for r in sorted(missed, key=lambda x: x["canary"]):
        print(f"  [ ] {r['canary']:<16} {r['bug']:<6} {r['class']:<17} w{r['weight']}")
    if false_positives:
        print("\nFalse positives (submitted, not a canary):")
        for v in false_positives:
            print(f"  [!] {v}")

    report = {
        "seed": seed,
        "found_count": len(found),
        "total_count": len(rows),
        "earned_weight": earned,
        "total_weight": total,
        "score_pct": round(100 * earned / total, 2) if total else 0,
        "false_positive_count": len(false_positives),
        "false_positives": false_positives,
        "by_class": by_class,
        "canaries": rows,
    }
    if args.json:
        pathlib.Path(args.json).write_text(json.dumps(report, indent=2), encoding="utf-8")
        print(f"\nmachine report -> {args.json}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
