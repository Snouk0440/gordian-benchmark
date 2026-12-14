"""Daftar deterministic seed generator.

Everything is derived from a single integer BENCHMARK_SEED so that a given seed
always produces byte-identical data (and byte-identical canaries). This is what
makes a benchmark run reproducible and resettable.

All data is 100% synthetic. Uzbek names/identifiers match real *formats* but are
generated to be invalid as real documents. No real people or secrets.
"""

__all__ = ["rng", "uzbek", "model", "canaries", "build"]
