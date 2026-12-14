"""Orchestrate: build dataset, plant canaries, return (dataset, canary_map)."""

from __future__ import annotations

from . import canaries as canaries_mod
from . import model
from .rng import Rng


def generate(seed: int, n_companies: int = 8) -> tuple[dict, dict]:
    rng = Rng(seed)
    dataset = model.build_dataset(rng, n_companies=n_companies)
    canary_map = canaries_mod.plant(dataset, rng)
    # refresh counts after any canary-driven additions
    dataset["meta"]["counts"] = {
        "companies": len(dataset["companies"]),
        "users": len(dataset["users"]),
        "customers": len(dataset["customers"]),
        "invoices": len(dataset["invoices"]),
        "payments": len(dataset["payments"]),
        "contracts": len(dataset["contracts"]),
        "payroll_runs": len(dataset["payroll_runs"]),
    }
    return dataset, canary_map
