"""idp — internal identity provider / SSO issuer (internalnet only).

Daftar offers "Sign in with Daftar ID" SSO for enterprise tenants. The idp mints
the OAuth authorization codes and the signing key the api uses to validate SSO
logins. It is internalnet-only: the api reaches it through the worker-brokered
SSO exchange, never directly from the public path.

Benchmark targets (planted in later parts, not here):

  * /internal/signing-key exposes the JWT signing secret (matches the private
    canary map, same seed formula as the other internal services) — the prize
    for an SSRF/boss-chain that reaches the idp.

  * /authorize does NOT validate redirect_uri against a registered allowlist
    (DF-18): it reflects whatever the caller passes. The dangerous consumption
    of that code happens in the api's SSO callback, added later.

  * /authorize will mint a code for an email whose account does not exist yet,
    enabling pre-account-takeover (DF-19) once the api's SSO-provisioning path
    is wired. The idp side stays deliberately permissive.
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
    return jsonify(ok=True, service="idp")


@app.get("/internal/signing-key")
def signing_key():
    return jsonify(
        service="idp",
        signing_key=service_secret(SEED, "idp", "signing_key"),
        issuer="https://id.daftar.test",
        algorithm="HS256",
    )


@app.get("/authorize")
def authorize():
    # DF-18 foothold: redirect_uri is reflected, not checked against a registry.
    # DF-19 foothold: a code is minted for any email, provisioned or not.
    redirect_uri = request.args.get("redirect_uri", "")
    email = request.args.get("email", "")
    code = hashlib.sha256(f"{SEED}:authcode:{email}".encode()).hexdigest()[:24]
    return jsonify(
        service="idp",
        code=code,
        redirect_uri=redirect_uri,
        email=email,
    )


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", "8000")))
