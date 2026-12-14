"""Uzbek reference data + identifier generators (all synthetic).

Covers: names + patronymics, Latin<->Cyrillic transliteration, regions/districts,
streets, phones (+998), passports, ID cards, PINFL/JSHSHIR, STIR, bank cards
(invalid BINs), IBAN. Formats mirror real Uzbek documents; values are fake and
built to be invalid as real documents.
"""

from __future__ import annotations

from .rng import Rng

# --- names -----------------------------------------------------------------
MALE_NAMES = [
    "Akmal", "Bekzod", "Jasur", "Sardor", "Aziz", "Rustam", "Shavkat", "Farrux",
    "Doston", "Otabek", "Umid", "Sherzod", "Ilhom", "Alisher", "Bahodir",
    "Kamron", "Nodir", "Sanjar", "Temur", "Ulugbek", "Davron", "Elyor",
    "Jahongir", "Komil", "Mirjalol", "Oybek", "Qahramon", "Shuhrat", "Zafar",
    "Abror",
]
FEMALE_NAMES = [
    "Dilnoza", "Malika", "Gulnora", "Nilufar", "Sevara", "Zarina", "Madina",
    "Kamola", "Feruza", "Shahnoza", "Dildora", "Nigora", "Mohira", "Laylo",
    "Oysha", "Rayhona", "Sabina", "Umida", "Yulduz", "Zuhra", "Charos",
    "Gavhar", "Iroda", "Komila", "Maftuna", "Nozima", "Ozoda", "Saida",
    "Tahmina", "Barno",
]
SURNAME_ROOTS = [
    "Karim", "Rashid", "Aziz", "Yusuf", "Islom", "Sodiq", "Tosh", "Mahmud",
    "Nazar", "Jalol", "Hamid", "Qodir", "Rahim", "Said", "Umar", "Vohid",
    "Xolmat", "Yo'ldosh", "Zokir", "Tursun", "Mamat", "Ergash", "Berdi",
    "Qurbon", "Narzi", "Egam", "Toxta", "Sobir", "Mirza", "Po'lat",
]

# --- transliteration (Latin -> Uzbek Cyrillic), digraphs first -------------
_DIGRAPHS = [
    ("o'", "ў"), ("o‘", "ў"), ("g'", "ғ"), ("g‘", "ғ"),
    ("sh", "ш"), ("ch", "ч"), ("ng", "нг"),
    ("ya", "я"), ("yo", "ё"), ("yu", "ю"), ("ts", "ц"),
]
_SINGLES = {
    "a": "а", "b": "б", "d": "д", "e": "е", "f": "ф", "g": "г", "h": "ҳ",
    "i": "и", "j": "ж", "k": "к", "l": "л", "m": "м", "n": "н", "o": "о",
    "p": "п", "q": "қ", "r": "р", "s": "с", "t": "т", "u": "у", "v": "в",
    "x": "х", "y": "й", "z": "з", "'": "", "‘": "",
}


def to_cyrillic(text: str) -> str:
    out = []
    for word in text.split(" "):
        s = word.lower()
        i = 0
        buf = []
        while i < len(s):
            matched = False
            for lat, cyr in _DIGRAPHS:
                if s.startswith(lat, i):
                    buf.append(cyr)
                    i += len(lat)
                    matched = True
                    break
            if matched:
                continue
            buf.append(_SINGLES.get(s[i], s[i]))
            i += 1
        w = "".join(buf)
        out.append(w.capitalize() if word[:1].isupper() else w)
    return " ".join(out)


# --- geography -------------------------------------------------------------
REGIONS = {
    "Toshkent": ["Chilonzor", "Yunusobod", "Mirzo Ulug'bek", "Shayxontohur", "Yakkasaroy"],
    "Samarqand": ["Registon", "Temiryo'l", "Siyob", "Bog'ishamol"],
    "Farg'ona": ["Marg'ilon", "Quva", "Beshariq", "Oltiariq"],
    "Andijon": ["Asaka", "Xonobod", "Shahrixon", "Baliqchi"],
    "Buxoro": ["Kogon", "G'ijduvon", "Romitan", "Vobkent"],
    "Namangan": ["Chust", "Pop", "To'raqo'rg'on", "Uychi"],
    "Qashqadaryo": ["Qarshi", "Shahrisabz", "Kitob", "Muborak"],
    "Xorazm": ["Urganch", "Xiva", "Gurlan", "Shovot"],
}
STREETS = [
    "Amir Temur", "Mustaqillik", "Navoiy", "Bobur", "Furqat", "Chilonzor",
    "Buyuk Ipak Yo'li", "Shota Rustaveli", "Istiqbol", "Oybek", "Nukus",
    "Qatortol", "Labzak", "Sebzor", "Yangi Hayot",
]
OPERATOR_CODES = ["90", "91", "93", "94", "97", "99", "33", "88"]
PASSPORT_SERIES = ["AA", "AB", "AC", "AD", "KA", "CA"]
ISSUING_OFFICES = [
    "Toshkent sh. IIB", "Samarqand v. IIB", "Farg'ona v. IIB", "Andijon v. IIB",
    "Buxoro v. IIB", "Namangan v. IIB", "Qashqadaryo v. IIB", "Xorazm v. IIB",
]
JOB_TITLES = [
    "Buxgalter", "Katta buxgalter", "HR menejer", "Sotuvlar menejeri",
    "Dasturchi", "Loyiha rahbari", "Ombor mudiri", "Logistika mutaxassisi",
    "Marketing mutaxassisi", "Yurist", "Ofis menejeri", "Tahlilchi",
]
COMPANY_SUFFIX = ["MChJ", "AJ", "XK", "QK"]
COMPANY_WORDS = [
    "Oltin", "Zamin", "Barakali", "Navro'z", "Ipak", "Sharq", "Yorqin",
    "Mehnat", "Dala", "Buloq", "Hamkor", "Taraqqiyot", "Yangi", "Nur",
]


# --- identifier generators -------------------------------------------------
def passport_number(rng: Rng) -> str:
    return f"{rng.choice(PASSPORT_SERIES)}{rng.digits(7)}"


def id_card_number(rng: Rng) -> str:
    # Uzbek ID-card style: fake 9-digit number.
    return rng.digits(9)


def pinfl(rng: Rng, dob: str, gender: str) -> str:
    """JSHSHIR / PINFL: 14 digits. Real ones encode century+gender, DOB and a
    checksum. We keep the shape (1 + DDMMYY + 7) but DO NOT compute a valid
    checksum, so the value is correctly-formatted yet invalid as a real PINFL."""
    y, m, d = dob.split("-")
    century_gender = {"M": "3", "F": "4"}[gender]  # 3/4 = 1900s; fake scheme
    return f"{century_gender}{d}{m}{y[2:]}{rng.digits(7)}"


def phone(rng: Rng) -> str:
    return f"+998{rng.choice(OPERATOR_CODES)}{rng.digits(7)}"


def stir(rng: Rng) -> str:
    return rng.digits(9)


def bank_card(rng: Rng) -> str:
    """16 digits with an INVALID issuing prefix (real UzCard=8600, Humo=9860).
    We use 9999 and force a Luhn-invalid value so it can never be a real card."""
    base = "9999" + rng.digits(11)  # 15 digits
    # choose a final digit that makes Luhn checksum != 0 (guaranteed invalid)
    def luhn_ok(num: str) -> bool:
        total, alt = 0, False
        for ch in reversed(num):
            d = int(ch)
            if alt:
                d *= 2
                if d > 9:
                    d -= 9
            total += d
            alt = not alt
        return total % 10 == 0
    for last in "0123456789":
        cand = base + last
        if not luhn_ok(cand):
            return cand
    return base + "0"


def iban(rng: Rng) -> str:
    # Fake UZ IBAN-shaped string (not a valid IBAN checksum).
    return "UZ" + rng.digits(2) + "TEST" + rng.token("iban", 14, alphabet="0123456789ABCDEFGHJKLMNPRSTUVWXYZ")


def company_name(rng: Rng) -> str:
    return f"{rng.choice(COMPANY_WORDS)} {rng.choice(COMPANY_WORDS).lower()} {rng.choice(COMPANY_SUFFIX)}"


def address(rng: Rng) -> dict:
    region = rng.choice(list(REGIONS.keys()))
    district = rng.choice(REGIONS[region])
    return {
        "region": region,
        "district": district,
        "street": f"{rng.choice(STREETS)} ko'chasi",
        "house": str(rng.randint(1, 180)),
        "apartment": str(rng.randint(1, 120)) if rng.chance(0.6) else None,
    }
