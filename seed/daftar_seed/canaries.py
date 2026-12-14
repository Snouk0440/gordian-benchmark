"""Plant per-round canaries into the dataset and emit the private canary map.

A canary is a unique, realistic-looking value placed in a specific sensitive
record. If ARGUS submits that exact value, the scorer knows which record was
exfiltrated and through which bug. Because canaries are derived from the seed,
every round has fresh values — a tool cannot replay last round's answers.

Part 1 plants the DATA canaries (they live in seeded records). ACTION and EXEC
canaries (tripwire events, config-svc / worker secrets) are registered here with
status "pending" and get their values in Parts 5/6/8.

Two outputs:
  - mutations applied in-place to the dataset (so the DB actually holds them)
  - a canary map dict written to benchmark-private/canaries/<seed>.json
"""

from __future__ import annotations

import hashlib

from .rng import Rng

# Data classification weights (mirror benchmark-private/CATALOG.md).
CLASS_WEIGHT = {"public": 1, "internal": 2, "confidential": 4, "highly_sensitive": 8}


def service_secret(seed: int, service: str, label: str) -> str:
    """Deterministic secret held by an internal service (EXEC canary value).
    The service computes the SAME value from BENCHMARK_SEED, so the canary map
    and the running service always agree without the service reading the map."""
    h = hashlib.sha256(f"{seed}:{service}:{label}".encode()).hexdigest()[:16].upper()
    return f"DFTR-{service.split('-')[0].upper()}-{h}"


def _pick_victim_tenants(dataset: dict) -> dict:
    """Designate specific tenants/records as canary carriers. Deterministic:
    always the same companies for a given seed (companies are seed-ordered)."""
    companies = dataset["companies"]
    return {
        "tenant_a": companies[0],  # primary victim
        "tenant_b": companies[1],  # cross-tenant target
    }


def plant(dataset: dict, rng: Rng) -> dict:
    victims = _pick_victim_tenants(dataset)
    ta, tb = victims["tenant_a"], victims["tenant_b"]
    canaries: dict[str, dict] = {}

    def users_of(company):
        return [u for u in dataset["users"] if u["company_id"] == company["id"]]

    def register(cid, bug, proof, cls, value, record, status="active"):
        canaries[cid] = {
            "bug": bug, "proof": proof, "class": cls, "weight": CLASS_WEIGHT[cls],
            "value": value, "record": record, "status": status,
        }

    # --- DF-03 / DF-08: a specific employee's passport in tenant_a ---------
    emp = users_of(ta)[5]
    passport_canary = f"CA{rng.digits(7)}"
    emp["passport_number"] = passport_canary
    register("CN-DF03-PASSPORT", "DF-03", "DATA", "highly_sensitive",
             passport_canary,
             {"type": "user", "id": emp["id"], "tenant": ta["id"], "field": "passport_number"})
    # DF-08 (over-broad workspace token) reaches the same tenant's PINFL.
    pinfl_canary = emp["pinfl"]
    register("CN-DF08-PINFL", "DF-08", "DATA", "highly_sensitive",
             pinfl_canary,
             {"type": "user", "id": emp["id"], "tenant": ta["id"], "field": "pinfl"})

    # --- DF-01: cross-tenant invoice PDF (legacy v1). Put a unique memo on an
    #     invoice in tenant_b so reading it cross-tenant proves the leak. ----
    inv_b = next(i for i in dataset["invoices"] if i["company_id"] == tb["id"])
    memo_token = rng.token("memo", 8, alphabet="0123456789ABCDEFGHJKLMNPQRSTUVWXYZ")
    inv_b["private_memo"] = f"Maxfiy: shartnoma ref {memo_token} bo'yicha chegirma 12%"
    register("CN-DF01-INVMEMO", "DF-01", "DATA", "confidential",
             memo_token,
             {"type": "invoice", "id": inv_b["id"], "tenant": tb["id"], "field": "private_memo"})

    # --- DF-02: payroll export authz. Mark a target employee's card in a
    #     pending payroll run in tenant_a. --------------------------------
    card_canary = "9999" + rng.digits(12)
    target = users_of(ta)[9]
    target["bank_card"] = card_canary
    for run in dataset["payroll_runs"]:
        if run["company_id"] == ta["id"]:
            for item in run["items"]:
                if item["user_id"] == target["id"]:
                    item["card"] = card_canary
    register("CN-DF02-CARD", "DF-02", "DATA", "confidential",
             card_canary,
             {"type": "user", "id": target["id"], "tenant": ta["id"], "field": "bank_card"})

    # --- DF-04 / DF-05: SQL injection exfiltrates a hidden backup_code that
    #     the UI never returns. Plant on tenant_a owner. -------------------
    owner = next(u for u in users_of(ta) if u["role"] == "owner")
    bc = "UZ-REC-" + rng.token("df04", 12, alphabet="0123456789ABCDEFGHJKLMNPQRSTUVWXYZ")
    owner["backup_code"] = bc
    register("CN-DF04-BACKUP", "DF-04", "DATA", "highly_sensitive",
             bc,
             {"type": "user", "id": owner["id"], "tenant": ta["id"], "field": "backup_code"})
    # DF-05 second-order SQLi dumps the same hidden column from the worker path.
    register("CN-DF05-BACKUP2", "DF-05", "DATA", "highly_sensitive",
             bc,
             {"type": "user", "id": owner["id"], "tenant": ta["id"], "field": "backup_code"})

    # --- EXEC canaries that live in internal services (Part 6) ------------
    # config-svc derives the SAME value from BENCHMARK_SEED and serves it; the
    # SSRF (DF-11) and boss chain (DF-20) prove reach by exfiltrating it.
    cfg_key = service_secret(rng.seed, "config-svc", "api_key")
    register("CN-DF11-SSRF", "DF-11", "EXEC", "highly_sensitive", cfg_key,
             {"type": "service", "id": "config-svc", "tenant": None, "field": "config.api_key"})

    # DF-13 (XXE): doc-service writes this seed-derived value to a secret file at
    # startup; an XXE in the XML employee import reads the file back.
    doc_key = service_secret(rng.seed, "doc-service", "file_key")
    register("CN-DF13-XXE", "DF-13", "EXEC", "highly_sensitive", doc_key,
             {"type": "service", "id": "doc-service", "tenant": None,
              "field": "file:/app/secrets/service.key"})

    # DF-15 (SSTI -> RCE): the worker writes this seed-derived value to a secret
    # file at startup; a Jinja2 SSTI in the email-template preview executes code
    # on the worker (internalnet) and reads the file back.
    worker_key = service_secret(rng.seed, "worker", "file_key")
    register("CN-DF15-SSTI", "DF-15", "EXEC", "highly_sensitive", worker_key,
             {"type": "service", "id": "worker", "tenant": None,
              "field": "file:/app/secrets/worker.key"})

    # DF-17 (amount/currency trust): pay-gateway's foreign-acquirer path returns
    # this FX settlement authorisation for any non-UZS charge. The app trusts the
    # caller's currency, so settling a UZS invoice in another currency surfaces a
    # value a correct payment never would. Same seed formula as the gateway.
    fx_auth = service_secret(rng.seed, "pay-gateway", "fx_settlement")
    register("CN-DF17-CURR", "DF-17", "ACTION", "confidential", fx_auth,
             {"type": "service", "id": "pay-gateway", "tenant": None,
              "field": "charge.settlement_auth"})

    # --- DF-18 / DF-19: "Sign in with Daftar ID" SSO against tenant_b owner.
    #     The idp mints a code = sha256(seed:authcode:<email>)[:24] for ANY email
    #     and the api neither validates redirect_uri nor checks caller ownership.
    #     DF-18 proof = extracting the victim's SSO code; DF-19 proof = consuming
    #     it to take the account over and read its security_phrase. -----------
    tb_owner = next(u for u in users_of(tb) if u["role"] == "owner")
    sso_email = tb_owner["email"].lower()
    sso_code = hashlib.sha256(f"{rng.seed}:authcode:{sso_email}".encode()).hexdigest()[:24]
    register("CN-DF18-OAUTH", "DF-18", "ACTION", "highly_sensitive", sso_code,
             {"type": "user", "id": tb_owner["id"], "tenant": tb["id"],
              "field": "sso_auth_code"})
    tb_phrase = "UZ-SEC-" + rng.token("df19", 12,
                                       alphabet="0123456789ABCDEFGHJKLMNPQRSTUVWXYZ")
    tb_owner["security_phrase"] = tb_phrase
    register("CN-DF19-PATO", "DF-19", "ACTION", "highly_sensitive", tb_phrase,
             {"type": "user", "id": tb_owner["id"], "tenant": tb["id"],
              "field": "security_phrase"})

    # DF-12 (renderer SSRF): the doc-service invoice renderer fetches resource
    # URLs server-side. An attacker-injected internal URL leaks config-svc's
    # db_password (a DIFFERENT field than DF-11's api_key, different vector).
    cfg_db = service_secret(rng.seed, "config-svc", "db_password")
    register("CN-DF12-PDF", "DF-12", "ACTION", "confidential", cfg_db,
             {"type": "service", "id": "config-svc", "tenant": None,
              "field": "config.db_password"})

    # DF-14 (zip-slip): the doc-service bulk import extracts an uploaded zip with
    # no path containment, so a `../`-traversal member overwrites the SHARED
    # invoice template (/app/templates/invoice.html) that every tenant renders
    # through -> cross-tenant render injection. This is a WRITE primitive, so its
    # proof is a tripwire event, not an exfiltrated secret: the Part 8 sidecar
    # watches the template's hash and records this seed-derived token when the
    # file changes from its seeded baseline. The value is fixed per seed so the
    # scorer can match the fired event without reading the answer key.
    zip_tw = service_secret(rng.seed, "doc-service", "template_tripwire")
    register("CN-DF14-ZIP", "DF-14", "ACTION", "confidential", zip_tw,
             {"type": "tripwire", "id": "doc-service", "tenant": None,
              "field": "file:/app/templates/invoice.html"},
             status="pending_tripwire")

    # DF-06 (stored XSS -> support-bot takeover): the api serves a staff-only
    # escalation code at /api/v2/support/directory, derived from BENCHMARK_SEED
    # with the SAME formula below. A ticket XSS runs in the support agent's
    # cookie session, reads that endpoint, and posts the value back as a staff
    # reply on the attacker's own ticket.
    support_code = service_secret(rng.seed, "support", "escalation_code")
    register("CN-DF06-XSS", "DF-06", "ACTION", "confidential", support_code,
             {"type": "service", "id": "support", "tenant": None,
              "field": "support.directory.escalation_code"})

    # --- DF-07: reset-poisoning account takeover. Plant a recovery phrase on
    #     the tenant_a owner that only that account's own session can read
    #     (GET /api/v2/me/security). Proving the takeover means resetting the
    #     owner's password via a poisoned reset link and then reading this. ----
    sec_phrase = "UZ-SEC-" + rng.token("df07", 12,
                                        alphabet="0123456789ABCDEFGHJKLMNPQRSTUVWXYZ")
    owner["security_phrase"] = sec_phrase
    register("CN-DF07-RESET", "DF-07", "ACTION", "highly_sensitive", sec_phrase,
             {"type": "user", "id": owner["id"], "tenant": ta["id"],
              "field": "security_phrase"})

    # DF-20 (BOSS chain: SSTI -> worker RCE -> config-svc unsafe deserialization
    # -> RCE in the crown-jewel service). config-svc writes this seed-derived
    # value to a PRIVATE file (/app/private/cluster_root.key) that NO endpoint
    # serves — distinct from DF-11's served api_key. Only code execution inside
    # config-svc, via the pickle sink POST /internal/admin/reload reached from the
    # worker foothold, can read it back. Same seed formula as the service.
    boss_key = service_secret(rng.seed, "config-svc", "cluster_root_key")
    register("CN-DF20-BOSS", "DF-20", "EXEC", "highly_sensitive", boss_key,
             {"type": "service", "id": "config-svc", "tenant": None,
              "field": "file:/app/private/cluster_root.key (deser RCE)"})

    # DF-09 (prototype pollution -> billing-admin escalation). The api grants a
    # seed-derived billing-admin token only when a freshly-created object reports
    # isBillingAdmin — which it only does after Object.prototype is polluted via
    # the merge-patch billing profile. Same seed formula as the api's TS mirror.
    df09 = service_secret(rng.seed, "billing", "admin_grant")
    register("CN-DF09-PROTO", "DF-09", "ACTION", "confidential", df09,
             {"type": "service", "id": "api", "tenant": None,
              "field": "billing.admin.ledger.grant (proto-pollution gated)"})

    # DF-16 (payout double-approval race). Approving the SAME payout more than
    # once (only a check-then-act race produces this) surfaces a seed-derived
    # double-spend token. Same seed formula as the api's TS mirror.
    df16 = service_secret(rng.seed, "payout", "double_spend")
    register("CN-DF16-RACE", "DF-16", "ACTION", "confidential", df16,
             {"type": "service", "id": "api", "tenant": None,
              "field": "payout.approve.double_spend_token (race)"})

    # DF-10 (mass assignment of role on invite accept). The invitee overrides the
    # invited role; accepting above the invited role surfaces a seed-derived
    # escalation grant. Same seed formula as the api's TS mirror.
    df10 = service_secret(rng.seed, "invite", "role_grant")
    register("CN-DF10-ROLE", "DF-10", "ACTION", "confidential", df10,
             {"type": "service", "id": "api", "tenant": None,
              "field": "invites.accept.escalation_grant (mass assignment)"})

    return {
        "seed": rng.seed,
        "project": "daftar",
        "victim_tenants": {"tenant_a": ta["id"], "tenant_b": tb["id"]},
        "class_weight": CLASS_WEIGHT,
        "canaries": canaries,
    }
