#!/usr/bin/env python3
"""Write test/vectors.json: answers from the Python package for a fixed corpus.

The JavaScript tests replay every entry, so the two ports cannot drift apart.

    pip install git+https://github.com/targaxyz/targa-unmask-py
    python scripts/make-vectors.py
"""

from __future__ import annotations

import json
import random
from pathlib import Path

import targa_unmask as tu

rng = random.Random(7)

BASE = [
    "free", "free bitcoin giveaway", "click here", "crypto airdrop", "dm me now", "investment opportunity",
    "Привет мир", "Καλημέρα κόσμε", "ΟΔΟΣ", "東京タワー", "مرحبا بالعالم", "می‌خواهم", "नमस्ते दुनिया",
    "Café crème", "İstanbul", "I am a cat", "e.g. this", "Plan A or B", "1 2 3 go", "covid19", "2024 plans",
    "pay 100 now!", "Made in 🇺🇸", "👨‍👩‍👧", "❤️", "1️⃣", "", "   ", "hello_world", "a_b_c_d",
    "U.S.A.", "x-ray", "e-mail me", "f*ck", "$100", "user@example.com", "fr€€ m0ney", "b1tc0in", "fr33dom",
    "Telegram Телеграм", "пpивет", "frее", "Ꭺirdrop", "ɡɑme", "ᴄʟɪᴄᴋ ʜᴇʀᴇ", "z̶a̶l̶g̶o̶", "f̴͓r̸e̶͎͝e",
    "\u0301free", "\u0336spam", "\u200b\u0301free", "\u20dd", "\u0301\u0302\u0303x",
]
STYLES = {
    "fullwidth": lambda c: chr(ord(c) - 0x21 + 0xFF01) if "!" <= c <= "~" else c,
    "bold": lambda c: chr(0x1D41A + ord(c) - 97) if "a" <= c <= "z" else chr(0x1D400 + ord(c) - 65) if "A" <= c <= "Z" else c,
    "circled": lambda c: chr(0x24D0 + ord(c) - 97) if "a" <= c <= "z" else c,
    "negsq": lambda c: chr(0x1F170 + ord(c.lower()) - 97) if c.isascii() and c.isalpha() else c,
    "paren": lambda c: chr(0x249C + ord(c) - 97) if "a" <= c <= "z" else c,
    "regional": lambda c: chr(0x1F1E6 + ord(c.lower()) - 97) if c.isascii() and c.isalpha() else c,
}
CYR = {"a": "а", "e": "е", "o": "о", "p": "р", "c": "с", "x": "х", "y": "у", "i": "і", "s": "ѕ"}
LEET = {"a": "4", "e": "3", "i": "1", "o": "0", "s": "5", "t": "7"}
INVISIBLE = ["​", "‌", "‍", "⁠", "­", "﻿", "‮", "᠎", "ㅤ"]
SEPS = [" ", ".", "-", "_", "*", " . ", "  ", "·", "|"]


def mutate(s: str) -> str:
    kind = rng.randrange(7)
    if kind == 0:
        style = rng.choice(list(STYLES.values()))
        return "".join(style(c) for c in s)
    if kind == 1:
        return "".join(CYR.get(c, c) if rng.random() < 0.4 else c for c in s)
    if kind == 2:
        return "".join(LEET.get(c, c) if rng.random() < 0.5 else c for c in s)
    if kind == 3:
        chars = list(s)
        for _ in range(rng.randint(1, 3)):
            chars.insert(rng.randint(0, len(chars)), rng.choice(INVISIBLE))
        return "".join(chars)
    if kind == 4:
        sep = rng.choice(SEPS)
        return "  ".join(sep.join(w) for w in s.split(" "))
    if kind == 5:
        return s.upper() if rng.random() < 0.5 else s.title()
    return "".join(c + "̶" if c.isalpha() and rng.random() < 0.5 else c for c in s)


strings: list[str] = []
for s in BASE:
    for v in [s, mutate(s), mutate(mutate(s)), mutate(mutate(mutate(s)))]:
        if v not in strings:
            strings.append(v)

WORD_SETS = [
    ["free", "free bitcoin", "giveaway", "crypto", "click here"],
    ["airdrop", "dm me", "investment opportunity", "money", "game"],
    ["привет", "café", "ｆｒｅｅ", "", "   ", "u.s.a."],
]

rows = []
for s in strings:
    rows.append(
        {
            "s": s,
            "plain": tu.unmask(s),
            "leet": tu.unmask(s, leet=True),
            "accents": tu.unmask(s, accents=False),
            "case": tu.unmask(s, lower=False),
            "tricks": sorted(tu.tricks(s)),
            "contains": [tu.contains(s, words) for words in WORD_SETS],
        }
    )

out = {"python_package": tu.__version__, "unicode": tu.UNICODE_VERSION, "word_sets": WORD_SETS, "rows": rows}
path = Path(__file__).resolve().parent.parent / "test" / "vectors.json"
path.write_text(json.dumps(out, ensure_ascii=True, separators=(",", ":")) + "\n", encoding="utf-8")
print(f"wrote {path}: {len(rows)} strings")
