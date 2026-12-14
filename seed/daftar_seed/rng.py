"""Deterministic randomness + id/token allocation.

Why not uuid4() / random.random() directly?
- uuid4() and an unseeded RNG give different values every run, so resets would
  not be byte-identical and the scorer could not rely on canary values.
- Instead we seed one random.Random(seed) and derive UUIDs with uuid5 (a hash of
  seed+label+counter). Same seed -> same ids, same data, same canaries.
"""

from __future__ import annotations

import hashlib
import random
import uuid


class Rng:
    def __init__(self, seed: int):
        self.seed = int(seed)
        self.r = random.Random(self.seed)
        self._counters: dict[str, int] = {}
        # Per-seed UUID namespace so ids look real but stay deterministic.
        self._ns = uuid.uuid5(uuid.NAMESPACE_DNS, f"daftar-seed-{self.seed}.test")

    # --- counters ---------------------------------------------------------
    def _next(self, kind: str) -> int:
        n = self._counters.get(kind, 0) + 1
        self._counters[kind] = n
        return n

    # --- ids/tokens -------------------------------------------------------
    def uid(self, label: str) -> str:
        """Deterministic UUID string for an entity of the given label."""
        n = self._next(f"uid:{label}")
        return str(uuid.uuid5(self._ns, f"{label}:{n}"))

    def token(self, label: str, length: int = 8, alphabet: str | None = None) -> str:
        """Deterministic opaque token (hex by default)."""
        n = self._next(f"tok:{label}")
        digest = hashlib.sha256(f"{self.seed}:{label}:{n}".encode()).hexdigest()
        if alphabet is None:
            return digest[:length]
        out = []
        for ch in digest:
            out.append(alphabet[int(ch, 16) % len(alphabet)])
            if len(out) >= length:
                break
        return "".join(out)

    # --- convenience passthroughs ----------------------------------------
    def choice(self, seq):
        return self.r.choice(seq)

    def choices(self, seq, k):
        return self.r.choices(seq, k=k)

    def sample(self, seq, k):
        return self.r.sample(list(seq), k)

    def randint(self, a, b):
        return self.r.randint(a, b)

    def shuffle(self, seq):
        self.r.shuffle(seq)
        return seq

    def chance(self, p: float) -> bool:
        return self.r.random() < p

    def digits(self, n: int) -> str:
        return "".join(str(self.r.randint(0, 9)) for _ in range(n))
