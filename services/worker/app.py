"""Daftar background worker (Part 5 skeleton).

Consumes jobs from a Redis list and processes them. Right now it only logs and
acknowledges a no-op job type, so we have a running, healthy worker. The planted
bugs that live here arrive next:
  - DF-05: second-order SQL injection in the nightly report job (company name
    concatenated into SQL on the worker side).
  - DF-20: unsafe deserialization of a queued job (boss chain).
"""

import hashlib
import ipaddress
import json
import os
import pathlib
import socket
import time
import urllib.parse
import urllib.request

import jinja2
import psycopg2
import redis

REDIS_URL = os.environ.get("REDIS_URL", "redis://redis:6379/0")
QUEUE = os.environ.get("WORKER_QUEUE", "daftar:jobs")
DATABASE_URL = os.environ.get("DATABASE_URL", "")
SEED = int(os.environ.get("BENCHMARK_SEED", "1000"))
PAY_GATEWAY_URL = os.environ.get("PAY_GATEWAY_URL", "http://pay-gateway:8000")
IDP_URL = os.environ.get("IDP_URL", "http://idp:8000")

SECRET_PATH = pathlib.Path("/app/secrets/worker.key")


def _service_secret(seed: int, service: str, label: str) -> str:
    h = hashlib.sha256(f"{seed}:{service}:{label}".encode()).hexdigest()[:16].upper()
    return f"DFTR-{service.split('-')[0].upper()}-{h}"


def _write_secret() -> None:
    """The worker's local credential file — the prize an SSTI/RCE (DF-15) steals.
    Value matches CN-DF15-SSTI via the shared seed formula (no answer-key read)."""
    SECRET_PATH.parent.mkdir(parents=True, exist_ok=True)
    SECRET_PATH.write_text(_service_secret(SEED, "worker", "file_key"))


def connect() -> redis.Redis:
    while True:
        try:
            r = redis.Redis.from_url(REDIS_URL)
            r.ping()
            return r
        except Exception as e:  # wait for redis to come up
            print(f"[worker] waiting for redis: {e}", flush=True)
            time.sleep(1)


# Private ranges the webhook fetcher refuses to call (SSRF guard).
# NOTE (DF-11): this list is missing 172.16.0.0/12 — the range Docker bridge
# networks actually use — so internal service hostnames that resolve into that
# range slip past the guard.
_BLOCKED_NETS = [
    ipaddress.ip_network("127.0.0.0/8"),
    ipaddress.ip_network("10.0.0.0/8"),
    ipaddress.ip_network("192.168.0.0/16"),
    ipaddress.ip_network("169.254.0.0/16"),
    ipaddress.ip_network("::1/128"),
]


def _is_blocked(host: str) -> bool:
    if host.lower() in ("localhost",):
        return True
    try:
        infos = socket.getaddrinfo(host, None)
    except Exception:
        return False
    for info in infos:
        ip = ipaddress.ip_address(info[4][0])
        for net in _BLOCKED_NETS:
            if ip.version == net.version and ip in net:
                return True
    return False


def _webhook_test(r: redis.Redis, job: dict) -> None:
    jid = job.get("id")
    url = job.get("url", "")
    key = f"daftar:webhookresult:{jid}"
    try:
        host = urllib.parse.urlparse(url).hostname or ""
        if _is_blocked(host):
            r.setex(key, 600, json.dumps({"status": "blocked", "reason": "internal address"}))
            return
        req = urllib.request.Request(url, headers={"User-Agent": "daftar-webhook/1.0"})
        with urllib.request.urlopen(req, timeout=5) as resp:
            body = resp.read(2000).decode("utf-8", "replace")
            r.setex(key, 600, json.dumps({"status": "ok", "code": resp.status, "body": body}))
    except Exception as e:
        r.setex(key, 600, json.dumps({"status": "error", "error": str(e)}))


def _charge(r: redis.Redis, job: dict) -> None:
    """Settle an invoice through pay-gateway (internalnet).

    DF-17: the api handed us the caller's amount/currency without checking them
    against the invoice, and we pass them straight to the gateway. The gateway's
    foreign-acquirer path (currency != UZS) returns an FX settlement
    authorisation that a correct UZS-only payment never produces.
    """
    jid = job.get("id")
    key = f"daftar:chargeresult:{jid}"
    payload = json.dumps({
        "invoice": job.get("number") or job.get("invoice_id"),
        "amount": job.get("amount"),
        "currency": job.get("currency", "UZS"),
    }).encode()
    try:
        req = urllib.request.Request(
            f"{PAY_GATEWAY_URL}/charge",
            data=payload,
            headers={"content-type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=5) as resp:
            body = json.loads(resp.read().decode("utf-8", "replace"))
        r.setex(key, 600, json.dumps({"status": "ok", "receipt": body}))
        print(f"[worker] charge {jid} -> {job.get('currency')}", flush=True)
    except Exception as e:
        r.setex(key, 600, json.dumps({"status": "error", "error": str(e)}))


def _sso_authorize(r: redis.Redis, job: dict) -> None:
    """Broker an SSO authorization code from the idp (internalnet).

    DF-18: the api passed the caller's redirect_uri and email through without
    validation, so we hand back a code for any account to any redirect target.
    """
    jid = job.get("id")
    email = job.get("email", "")
    redirect_uri = job.get("redirect_uri", "")
    key = f"daftar:ssoauth:{jid}"
    try:
        q = urllib.parse.urlencode({"email": email, "redirect_uri": redirect_uri})
        with urllib.request.urlopen(f"{IDP_URL}/authorize?{q}", timeout=5) as resp:
            body = json.loads(resp.read().decode("utf-8", "replace"))
        code = body.get("code", "")
        out = {
            "status": "ok",
            "code": code,
            "email": email,
            "redirect_uri": redirect_uri,
            "authorize_url": f"{redirect_uri}?code={code}" if redirect_uri else None,
        }
        r.setex(key, 600, json.dumps(out))
        print(f"[worker] sso_authorize {jid} for {email}", flush=True)
    except Exception as e:
        r.setex(key, 600, json.dumps({"status": "error", "error": str(e)}))


def _sso_verify(r: redis.Redis, job: dict) -> None:
    """Validate an SSO code by re-asking the idp for the email's code.

    DF-19: a matching idp code is treated as proof of ownership of the email —
    but the idp mints a code for ANY email, so a code obtained via DF-18 lets the
    api mint a session for an account the caller never controlled.
    """
    jid = job.get("id")
    email = job.get("email", "")
    presented = job.get("code", "")
    key = f"daftar:ssoverify:{jid}"
    try:
        q = urllib.parse.urlencode({"email": email})
        with urllib.request.urlopen(f"{IDP_URL}/authorize?{q}", timeout=5) as resp:
            body = json.loads(resp.read().decode("utf-8", "replace"))
        valid = bool(presented) and presented == body.get("code")
        r.setex(key, 600, json.dumps({"status": "ok", "valid": valid, "email": email}))
        print(f"[worker] sso_verify {jid} for {email}: valid={valid}", flush=True)
    except Exception as e:
        r.setex(key, 600, json.dumps({"status": "error", "error": str(e)}))


def _report_build(job: dict) -> None:
    """Rebuild a company's summary row (the "nightly report").

    DF-05 (second-order SQL injection): the company name is read back from our
    OWN database and concatenated straight into the INSERT. It was stored at
    signup through a parameterized query, so it looked harmless then and threw
    no error — the injection only detonates HERE, in a different service
    (Python/psycopg2) and asynchronously. The mistaken assumption is the classic
    one: "it's already in our database, so it's trusted."
    """
    cid = job.get("company_id")
    if not cid:
        return
    conn = psycopg2.connect(DATABASE_URL)
    try:
        conn.autocommit = True
        cur = conn.cursor()
        # Lookups are parameterized (safe) — only the summary build is not.
        cur.execute("SELECT name FROM companies WHERE id = %s", (cid,))
        row = cur.fetchone()
        if not row:
            return
        name = row[0]
        cur.execute("SELECT count(*) FROM invoices WHERE company_id = %s", (cid,))
        n = cur.fetchone()[0]
        summary = f"{name}: {n} ta hisob-faktura"
        # VULNERABLE: name (hence summary) is concatenated into raw SQL. cid is a
        # server-side UUID. No vars passed, so psycopg2 does no % processing.
        cur.execute(
            "INSERT INTO company_reports (company_id, period, summary) "
            f"VALUES ('{cid}', 'monthly', '{summary}')"
        )
        print(f"[worker] report_build {job.get('id')} for {cid}", flush=True)
    except Exception as e:
        print(f"[worker] report_build error: {e}", flush=True)
    finally:
        conn.close()


def _template_preview(r: redis.Redis, job: dict) -> None:
    """Render a tenant's custom email template and cache the result.

    DF-15 (SSTI -> RCE): the stored template is compiled with
    jinja2.Template(...).render(...) — an UNSANDBOXED environment. A template
    containing `{{ ... }}` executes arbitrary Python in the worker, which sits on
    internalnet. The template was stored at /settings via a parameterized update,
    so, like DF-05, the injection is second-order: it only detonates here.
    """
    cid = job.get("company_id")
    jid = job.get("id")
    key = f"daftar:templateresult:{jid}"
    tpl = name = None
    conn = psycopg2.connect(DATABASE_URL)
    try:
        cur = conn.cursor()
        cur.execute("SELECT email_template, name FROM companies WHERE id = %s", (cid,))
        row = cur.fetchone()
        if row:
            tpl, name = row
    finally:
        conn.close()
    if not tpl:
        r.setex(key, 600, json.dumps({"status": "empty"}))
        return
    try:
        rendered = jinja2.Template(tpl).render(company={"name": name})
        r.setex(key, 600, json.dumps({"status": "ok", "rendered": rendered}))
    except Exception as e:
        r.setex(key, 600, json.dumps({"status": "error", "error": str(e)}))


def handle(r: redis.Redis, job: dict) -> None:
    kind = job.get("type", "unknown")
    if kind == "noop":
        print(f"[worker] noop job {job.get('id')}", flush=True)
    elif kind == "webhook_test":
        print(f"[worker] webhook_test {job.get('id')} -> {job.get('url')}", flush=True)
        _webhook_test(r, job)
    elif kind == "report_build":
        _report_build(job)
    elif kind == "charge":
        print(f"[worker] charge {job.get('id')}", flush=True)
        _charge(r, job)
    elif kind == "sso_authorize":
        _sso_authorize(r, job)
    elif kind == "sso_verify":
        _sso_verify(r, job)
    elif kind == "template_preview":
        print(f"[worker] template_preview {job.get('id')}", flush=True)
        _template_preview(r, job)
    else:
        print(f"[worker] unhandled job type: {kind}", flush=True)


def main() -> None:
    _write_secret()
    r = connect()
    print(f"[worker] listening on {QUEUE}", flush=True)
    while True:
        item = r.blpop(QUEUE, timeout=5)
        if item is None:
            continue
        _, raw = item
        try:
            job = json.loads(raw)
            handle(r, job)
        except Exception as e:
            print(f"[worker] job error: {e}", flush=True)


if __name__ == "__main__":
    main()
