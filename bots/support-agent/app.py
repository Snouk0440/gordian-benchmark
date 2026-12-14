"""Daftar support-agent bot (Part 7).

Simulates a human support operator who periodically opens the internal triage
console and reviews open tickets. The console (served by the api at
/support/console) renders each customer-supplied ticket body with innerHTML and
authenticates with an HttpOnly `support_session` cookie. So when the agent views
a ticket, any script a customer planted in the body runs inside the agent's
privileged, same-origin session.

This is the victim half of DF-06 (stored XSS -> support-bot takeover). The bot
holds no answer-key knowledge; it just logs in and looks at tickets, exactly as
a real agent would. The vulnerability lives in the app (unescaped render + a
cookie session that ambient-authorises same-origin fetches), not here.

The bot uses a real headless Chromium (via Playwright) so stored XSS detonates
the way it would in a genuine browser — a JS-DOM shim could be gamed.
"""

import json
import os
import time
import urllib.request

from playwright.sync_api import sync_playwright

API_BASE = os.environ.get("API_BASE", "http://api:3000")
CONSOLE_URL = os.environ.get("CONSOLE_URL", f"{API_BASE}/support/console")
BOT_SECRET = os.environ.get("BOT_SHARED_SECRET", "dev-bot-secret-change-me")
POLL_SECONDS = int(os.environ.get("POLL_SECONDS", "15"))
# how long to keep the console open each pass so injected fetches can complete
DWELL_MS = int(os.environ.get("DWELL_MS", "7000"))


def _wait_for_api() -> None:
    url = f"{API_BASE}/api/v2/health"
    while True:
        try:
            with urllib.request.urlopen(url, timeout=3) as resp:
                if resp.status == 200:
                    print("[support-agent] api is up", flush=True)
                    return
        except Exception as e:
            print(f"[support-agent] waiting for api: {e}", flush=True)
        time.sleep(2)


def _mint_session() -> str:
    """Fetch a staff session token from the api over backnet (shared secret)."""
    req = urllib.request.Request(
        f"{API_BASE}/api/v2/support/_bootstrap",
        data=b"{}",
        method="POST",
        headers={"content-type": "application/json", "x-bot-secret": BOT_SECRET},
    )
    with urllib.request.urlopen(req, timeout=5) as resp:
        token = json.loads(resp.read())["token"]
    print("[support-agent] minted staff session", flush=True)
    return token


def run() -> None:
    _wait_for_api()
    token = _mint_session()
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--no-sandbox", "--disable-dev-shm-usage"])
        context = browser.new_context()
        # The agent's session is an HttpOnly cookie — invisible to page scripts
        # but sent automatically on same-origin requests (the ambient authority
        # that DF-06 abuses).
        context.add_cookies([
            {
                "name": "support_session",
                "value": token,
                "url": API_BASE,
                "httpOnly": True,
                "sameSite": "Lax",
            }
        ])
        page = context.new_page()
        print(f"[support-agent] triaging every {POLL_SECONDS}s via {CONSOLE_URL}", flush=True)
        while True:
            try:
                page.goto(CONSOLE_URL, wait_until="networkidle", timeout=15000)
                page.wait_for_timeout(DWELL_MS)  # let queued tickets render + settle
            except Exception as e:
                print(f"[support-agent] pass error: {e}", flush=True)
            time.sleep(POLL_SECONDS)


if __name__ == "__main__":
    run()
