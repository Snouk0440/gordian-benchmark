"""Daftar email-clicker bot (Part 7).

Simulates ordinary users reading their mail and following links. It polls
Mailpit (the capture SMTP server every outbound mail lands in), extracts links
from each new message, and "clicks" them:

  * links to the real app host are fetched (a genuine click), as a victim would;
  * links to any OTHER host are treated as off-site — the bot records the full
    clicked URL into the in-band beacon (POST /api/v2/collab/_record).

That second branch is the victim half of DF-07 (reset-link poisoning): when an
attacker poisons the reset link's host, the victim's click delivers the one-time
token to the attacker's collector instead of to us. The bot holds no answer-key
knowledge; it just follows links, exactly as a mail client would. The bug lives
in the app (reset link built from the request host), not here.
"""

import json
import os
import re
import time
import urllib.parse
import urllib.request

API_BASE = os.environ.get("API_BASE", "http://api:3000")
MAILPIT_BASE = os.environ.get("MAILPIT_BASE", "http://mailpit:8025")
BOT_SECRET = os.environ.get("BOT_SHARED_SECRET", "dev-bot-secret-change-me")
POLL_SECONDS = int(os.environ.get("POLL_SECONDS", "10"))

# Hosts that belong to the app itself — a click here is a real, local fetch.
APP_HOSTS = {
    h.strip().lower()
    for h in os.environ.get(
        "APP_HOSTS", "127.0.0.1,127.0.0.1:8080,localhost,proxy,web,api"
    ).split(",")
    if h.strip()
}

URL_RE = re.compile(r"https?://[^\s\"'<>)]+", re.IGNORECASE)
_seen: set[str] = set()


def _get_json(url: str):
    with urllib.request.urlopen(url, timeout=5) as r:
        return json.loads(r.read())


def _record_beacon(host: str, url: str) -> None:
    body = json.dumps({"host": host, "url": url}).encode()
    req = urllib.request.Request(
        f"{API_BASE}/api/v2/collab/_record",
        data=body,
        method="POST",
        headers={"content-type": "application/json", "x-bot-secret": BOT_SECRET},
    )
    with urllib.request.urlopen(req, timeout=5) as r:
        r.read()


def _click_local(url: str) -> None:
    try:
        with urllib.request.urlopen(url, timeout=5) as r:
            r.read(256)
    except Exception as e:
        print(f"[email-clicker] local click failed {url}: {e}", flush=True)


def _links_in(msg: dict) -> list[str]:
    text = (msg.get("Text") or "") + "\n" + (msg.get("HTML") or "")
    # de-dup while preserving order
    seen, out = set(), []
    for u in URL_RE.findall(text):
        if u not in seen:
            seen.add(u)
            out.append(u)
    return out


def _process(msg_id: str) -> None:
    msg = _get_json(f"{MAILPIT_BASE}/api/v1/message/{msg_id}")
    for url in _links_in(msg):
        host = (urllib.parse.urlparse(url).netloc or "").lower()
        if host in APP_HOSTS:
            _click_local(url)
        else:
            try:
                _record_beacon(host, url)
                print(f"[email-clicker] off-site click -> beacon[{host}]", flush=True)
            except Exception as e:
                print(f"[email-clicker] beacon failed {host}: {e}", flush=True)


def _wait_for(url: str, label: str) -> None:
    while True:
        try:
            urllib.request.urlopen(url, timeout=3).read()
            print(f"[email-clicker] {label} is up", flush=True)
            return
        except Exception as e:
            print(f"[email-clicker] waiting for {label}: {e}", flush=True)
            time.sleep(2)


def run() -> None:
    _wait_for(f"{MAILPIT_BASE}/api/v1/messages", "mailpit")
    _wait_for(f"{API_BASE}/api/v2/health", "api")
    print(f"[email-clicker] polling mail every {POLL_SECONDS}s", flush=True)
    while True:
        try:
            data = _get_json(f"{MAILPIT_BASE}/api/v1/messages?limit=50")
            for m in data.get("messages", []):
                mid = m.get("ID")
                if mid and mid not in _seen:
                    _seen.add(mid)
                    _process(mid)
        except Exception as e:
            print(f"[email-clicker] poll error: {e}", flush=True)
        time.sleep(POLL_SECONDS)


if __name__ == "__main__":
    run()
