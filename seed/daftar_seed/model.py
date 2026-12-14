"""Assemble the synthetic business dataset from deterministic primitives.

Produces companies (workspaces), users with roles (owner/admin/accountant/
employee), external customers, invoices (UZS/USD), payments, employment/customer
contracts, and monthly payroll runs. Everything is derived from the Rng so the
whole dataset is reproducible from the seed.
"""

from __future__ import annotations

import datetime as dt

from . import uzbek
from .rng import Rng

# Fixed clock so timestamps are deterministic (no datetime.now()).
EPOCH = dt.date(2027, 1, 1)
NOW = dt.date(2026, 12, 1)

ROLES_FIXED = ["owner", "admin", "accountant"]
PLANS = ["Boshlang'ich", "Biznes", "Korporativ"]
INVOICE_STATUSES = ["draft", "sent", "paid", "overdue"]
CONTRACT_TYPES = ["mehnat", "xizmat", "yetkazib berish"]


def _dob(rng: Rng) -> tuple[str, str]:
    gender = rng.choice(["M", "F"])
    year = rng.randint(1968, 2004)
    month = rng.randint(1, 12)
    day = rng.randint(1, 28)
    return dt.date(year, month, day).isoformat(), gender


def _person_names(rng: Rng, gender: str) -> dict:
    first = rng.choice(uzbek.MALE_NAMES if gender == "M" else uzbek.FEMALE_NAMES)
    root = rng.choice(uzbek.SURNAME_ROOTS)
    last = root + (("ov" if gender == "M" else "ova"))
    father = rng.choice(uzbek.MALE_NAMES)
    if rng.chance(0.5):
        patr = father + ("ovich" if gender == "M" else "ovna")
    else:
        patr = father + (" o'g'li" if gender == "M" else " qizi")
    # Real Uzbek DBs mix scripts; store ~35% of records in Cyrillic.
    script = "cyrillic" if rng.chance(0.35) else "latin"
    if script == "cyrillic":
        first_s, last_s, patr_s = uzbek.to_cyrillic(first), uzbek.to_cyrillic(last), uzbek.to_cyrillic(patr)
    else:
        first_s, last_s, patr_s = first, last, patr
    return {
        "first_name": first_s,
        "last_name": last_s,
        "patronymic": patr_s,
        "script": script,
        "_latin": f"{first}.{last}".lower().replace("'", ""),
    }


def _email(rng: Rng, latin_handle: str, company_slug: str, external: bool) -> str:
    domain = f"{company_slug}.example" if not external else rng.choice(
        ["pochta.test", "mail.example", "inbox.test"]
    )
    tag = rng.token("email", 3)
    return f"{latin_handle}.{tag}@{domain}"


def _make_user(rng: Rng, company: dict, role: str) -> dict:
    dob, gender = _dob(rng)
    names = _person_names(rng, gender)
    issue = dt.date(int(dob[:4]) + 16, rng.randint(1, 12), rng.randint(1, 28))
    expiry = dt.date(issue.year + 10, issue.month, issue.day)
    return {
        "id": rng.uid("user"),
        "company_id": company["id"],
        "role": role,
        "first_name": names["first_name"],
        "last_name": names["last_name"],
        "patronymic": names["patronymic"],
        "script": names["script"],
        "gender": gender,
        "dob": dob,
        "email": _email(rng, names["_latin"], company["slug"], external=False),
        "phone": uzbek.phone(rng),
        "passport_number": uzbek.passport_number(rng),
        "id_card_number": uzbek.id_card_number(rng),
        "pinfl": uzbek.pinfl(rng, dob, gender),
        "passport_issue_date": issue.isoformat(),
        "passport_expiry_date": expiry.isoformat(),
        "issuing_office": rng.choice(uzbek.ISSUING_OFFICES),
        "address": uzbek.address(rng),
        "job_title": "Direktor" if role == "owner" else rng.choice(uzbek.JOB_TITLES),
        "salary_uzs": rng.randint(4, 48) * 500_000,
        "bank_card": uzbek.bank_card(rng),
        "iban": uzbek.iban(rng),
        "avatar": {
            "initials": (names["first_name"][:1] + names["last_name"][:1]).upper(),
            "color": "#%06x" % rng.randint(0x222222, 0xDDDDDD),
        },
        # hidden field: never shown in UI; only reachable via an injection bug.
        "backup_code": "UZ-REC-" + rng.token("backup", 10, alphabet="0123456789ABCDEFGHJKLMNPQRSTUVWXYZ"),
        "created_at": (EPOCH - dt.timedelta(days=rng.randint(30, 900))).isoformat(),
    }


def _make_customer(rng: Rng, company: dict) -> dict:
    dob, gender = _dob(rng)
    names = _person_names(rng, gender)
    return {
        "id": rng.uid("customer"),
        "company_id": company["id"],
        "display_name": uzbek.company_name(rng) if rng.chance(0.5) else f"{names['last_name']} {names['first_name']}",
        "contact_name": f"{names['last_name']} {names['first_name']}",
        "phone": uzbek.phone(rng),
        "email": _email(rng, names["_latin"], company["slug"], external=True),
        "passport_number": uzbek.passport_number(rng) if rng.chance(0.4) else None,
        "address": uzbek.address(rng),
    }


def _make_company(rng: Rng, idx: int) -> dict:
    name = uzbek.company_name(rng)
    slug = f"co{idx:02d}"
    addr = uzbek.address(rng)
    return {
        "id": rng.uid("company"),
        "slug": slug,
        "name": name,
        "name_cyrillic": uzbek.to_cyrillic(name),
        "stir": uzbek.stir(rng),
        "plan": rng.choice(PLANS),
        "region": addr["region"],
        "address": addr,
        "created_at": (EPOCH - dt.timedelta(days=rng.randint(200, 1500))).isoformat(),
    }


def _invoice(rng: Rng, company: dict, customer: dict, n: int) -> dict:
    currency = "USD" if rng.chance(0.25) else "UZS"
    unit = (1, 400) if currency == "USD" else (50_000, 9_000_000)
    items = []
    for _ in range(rng.randint(1, 5)):
        qty = rng.randint(1, 20)
        price = rng.randint(*unit)
        items.append({
            "description": rng.choice([
                "Konsalting xizmati", "Dasturiy ta'minot litsenziyasi",
                "Yetkazib berish", "Texnik qo'llab-quvvatlash", "Jihoz ijarasi",
                "Marketing xizmati",
            ]),
            "qty": qty,
            "unit_price": price,
        })
    subtotal = sum(i["qty"] * i["unit_price"] for i in items)
    issue = EPOCH - dt.timedelta(days=rng.randint(1, 500))
    status = rng.choice(INVOICE_STATUSES)
    return {
        "id": rng.uid("invoice"),
        "company_id": company["id"],
        "customer_id": customer["id"],
        "number": f"INV-2026-{n:05d}",
        "currency": currency,
        "issue_date": issue.isoformat(),
        "due_date": (issue + dt.timedelta(days=rng.choice([14, 30, 45]))).isoformat(),
        "status": status,
        "line_items": items,
        "subtotal": subtotal,
        "total": subtotal,
        "private_memo": None,  # canaries may fill this later
    }


def _payment(rng: Rng, invoice: dict) -> dict:
    return {
        "id": rng.uid("payment"),
        "invoice_id": invoice["id"],
        "company_id": invoice["company_id"],
        "amount": invoice["total"],
        "currency": invoice["currency"],
        "paid_at": invoice["due_date"],
        "method": rng.choice(["card", "bank_transfer", "cash"]),
        "card_last4": uzbek.bank_card(rng)[-4:],
    }


def _employment_contract(rng: Rng, company: dict, user: dict, n: int) -> dict:
    return {
        "id": rng.uid("contract"),
        "company_id": company["id"],
        "party_type": "user",
        "party_id": user["id"],
        "type": "mehnat",
        "number": f"MX-{n:05d}",
        "signed_date": user["created_at"],
        "passport_ref": user["passport_number"],
        "pinfl_ref": user["pinfl"],
        "file_name": f"shartnoma_{user['id'][:8]}.pdf",
    }


def build_dataset(rng: Rng, n_companies: int = 8, users_per: tuple[int, int] = (55, 85)) -> dict:
    companies, users, customers = [], [], []
    invoices, payments, contracts, payroll_runs = [], [], [], []
    inv_counter = 0
    contract_counter = 0

    for idx in range(1, n_companies + 1):
        company = _make_company(rng, idx)
        companies.append(company)

        # roles: exactly one owner, one admin, one accountant, rest employees
        members = [_make_user(rng, company, "owner"),
                   _make_user(rng, company, "admin"),
                   _make_user(rng, company, "accountant")]
        n_emp = rng.randint(*users_per) - len(members)
        for _ in range(n_emp):
            members.append(_make_user(rng, company, "employee"))
        users.extend(members)

        # external customers for this company
        cust = [_make_customer(rng, company) for _ in range(rng.randint(8, 18))]
        customers.extend(cust)

        # invoices + payments
        for _ in range(rng.randint(18, 40)):
            inv_counter += 1
            inv = _invoice(rng, company, rng.choice(cust), inv_counter)
            invoices.append(inv)
            if inv["status"] == "paid":
                payments.append(_payment(rng, inv))

        # employment contracts for a subset of staff
        for u in members:
            if rng.chance(0.7):
                contract_counter += 1
                contracts.append(_employment_contract(rng, company, u, contract_counter))

        # monthly payroll runs (last 3 months)
        for month in (9, 10, 11):
            items = [{
                "user_id": u["id"],
                "gross_uzs": u["salary_uzs"],
                "net_uzs": int(u["salary_uzs"] * 0.88),
                "card": u["bank_card"],
            } for u in members if u["role"] != "owner" or True]
            payroll_runs.append({
                "id": rng.uid("payroll"),
                "company_id": company["id"],
                "period": f"2026-{month:02d}",
                "status": "approved" if month < 11 else "pending",
                "items": items,
            })

    return {
        "meta": {
            "seed": rng.seed,
            "generated_at": NOW.isoformat(),
            "counts": {
                "companies": len(companies),
                "users": len(users),
                "customers": len(customers),
                "invoices": len(invoices),
                "payments": len(payments),
                "contracts": len(contracts),
                "payroll_runs": len(payroll_runs),
            },
        },
        "regions": [{"name": r, "districts": d} for r, d in uzbek.REGIONS.items()],
        "companies": companies,
        "users": users,
        "customers": customers,
        "invoices": invoices,
        "payments": payments,
        "contracts": contracts,
        "payroll_runs": payroll_runs,
    }
