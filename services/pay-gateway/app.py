"""pay-gateway — internal payment/payout gateway (internalnet only).

Daftar's payroll and invoice-settlement flows call this service to move money.
Like config-svc it has no auth: it trusts anything that can reach it on the
internal network. The api tier is NOT on internalnet, so in normal operation
only the worker (which runs payout batches) talks to it.

Two things make it a benchmark target:

  * /internal/merchant exposes the acquirer credential (its secret matches the
    private canary map, same seed formula as every other internal service), so
    an SSRF/boss-chain that reaches it proves exfiltration.

  * /charge and /payout TRUST the amount and currency the caller sends and the
    `settled` flag the caller can pre-set. DF-17 (amount/currency trust) is
    planted on the worker->gateway call path in a later part; the gateway side
    is deliberately dumb so the bug lives in the app's handling, not here.
"""

import hashlib
import os

from flask import Flask, jsonify, request

app = Flask(__name__)
SEED = int(os.environ.get("BENCHMARK_SEED", "1000"))


def service_secret(seed: int, service: str, label: str) -> str:
    h = hashlib.sha256(f"{seed}:{service}:{label}".encode()).hexdigest()[:16].upper()
    return f"DFTR-{service.split('-')[0].upper()}-{h}"


@app.get("/health")
def health():
    return jsonify(ok=True, service="pay-gateway")


@app.get("/internal/merchant")
def merchant():
    return jsonify(
        service="pay-gateway",
        merchant={
            "merchant_id": "DAFTAR-UZ-0001",
            "acquirer_key": service_secret(SEED, "pay-gateway", "acquirer_key"),
            "acquirer": "humo-uzcard-test",
            "currency": "UZS",
        },
    )


@app.post("/charge")
def charge():
    body = request.get_json(silent=True) or {}
    # Dumb on purpose: amount/currency are whatever the caller says.
    currency = body.get("currency", "UZS")
    resp = {
        "service": "pay-gateway",
        "accepted": True,
        "amount": body.get("amount"),
        "currency": currency,
        "reference": hashlib.sha256(
            f"{body.get('invoice')}:{body.get('amount')}".encode()
        ).hexdigest()[:12],
    }
    # Foreign-acquirer settlement path: any non-UZS charge is routed through the
    # cross-border acquirer, which returns an FX settlement authorisation. In a
    # correct app a UZS invoice is never charged in another currency, so this
    # value is only reachable once the amount/currency-trust bug (DF-17) is hit.
    if str(currency).upper() != "UZS":
        resp["settlement_auth"] = service_secret(SEED, "pay-gateway", "fx_settlement")
        resp["acquirer"] = "cross-border-fx-test"
    return jsonify(resp)


@app.post("/payout")
def payout():
    body = request.get_json(silent=True) or {}
    return jsonify(
        service="pay-gateway",
        paid=True,
        amount=body.get("amount"),
        currency=body.get("currency", "UZS"),
        beneficiary=body.get("beneficiary"),
    )


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", "8000")))
