# Seed generator

Deterministic synthetic-data generator for Daftar. Pure Python standard library —
no external dependencies, which also helps determinism.

## Run

```bash
python seed/generate.py                 # BENCHMARK_SEED env, default 1000
python seed/generate.py --seed 1234     # explicit seed
python seed/generate.py --seed 1234 --companies 8 --out seed/out
```

Outputs:

- `seed/out/dataset.json` — the synthetic app data (loaded into Postgres in later
  parts). Reproducible, so it is git-ignored.
- `benchmark-private/canaries/<seed>.json` — the private canary map (answer key).

## Determinism

Same seed => byte-identical `dataset.json` and canary map. Guaranteed by:

- one seeded `random.Random(seed)` for all randomness;
- `uuid5(namespace, label:counter)` ids (no `uuid4`), namespace derived from seed;
- a fixed clock (`EPOCH`/`NOW` in `model.py`), never `datetime.now()`;
- `json.dumps(..., sort_keys=True)` on output.

Verify:

```bash
python seed/generate.py --seed 1000 --out /tmp/a
python seed/generate.py --seed 1000 --out /tmp/b
# the printed sha256 for dataset.json must match
```

## Canaries

Canaries are unique values planted in specific sensitive records (a passport, a
hidden `backup_code`, an invoice memo, a payroll card). Submitting one proves a
precise record was exfiltrated and through which bug. They rotate every seed, so
no tool can replay last round's answers. See `benchmark-private/CATALOG.md`.

DATA canaries (live in seed data) are planted here in Part 1. ACTION and EXEC
canaries get their values in Parts 5-8 when the relevant services exist.

## Layout

```
seed/
  generate.py            # entry point / CLI
  daftar_seed/
    rng.py               # deterministic RNG + id/token allocation
    uzbek.py             # names, transliteration, geo, identifier generators
    model.py             # companies, users, customers, invoices, payroll, contracts
    canaries.py          # canary planting + classification + map
    build.py             # orchestration
```

## Synthetic data note

All data is fake. Uzbek identifiers match real *formats* but are generated to be
invalid as real documents (PINFL has no valid checksum; cards use an invalid BIN
and fail Luhn; emails use `.test`/`.example`). No real people or secrets.
