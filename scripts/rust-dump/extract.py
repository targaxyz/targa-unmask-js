"""Pull every string literal out of the Rust tests and doc examples into
literals.json (the texts scripts/rust-dump replays, and the alphabet of the
random texts in tests/positions.rs)."""
import json, re, sys

def literals(src):
    out = []
    i = 0
    n = len(src)
    while i < n:
        c = src[i]
        if src.startswith("//", i):
            j = src.find("\n", i)
            i = n if j < 0 else j
            continue
        if c == "'":
            # char literal or lifetime: skip a char literal like 'a' or '\u{..}'
            m = re.match(r"'(\\u\{[0-9A-Fa-f]+\}|\\.|[^\\'])'", src[i:])
            i += m.end() if m else 1
            continue
        if c == "r" and re.match(r'r#*"', src[i:]) and not (i > 0 and (src[i-1].isalnum() or src[i-1] == "_")):
            m = re.match(r'r(#*)"', src[i:])
            hashes = m.group(1)
            end = src.index('"' + hashes, i + m.end())
            out.append(src[i + m.end():end])
            i = end + 1 + len(hashes)
            continue
        if c == '"' and not (i > 0 and src[i-1] == "b"):
            j = i + 1
            s = []
            while src[j] != '"':
                if src[j] == "\\":
                    e = src[j+1]
                    if e == "u":
                        m = re.match(r"\\u\{([0-9A-Fa-f_]+)\}", src[j:])
                        s.append(chr(int(m.group(1).replace("_", ""), 16)))
                        j += m.end()
                        continue
                    if e == "\n":
                        j += 2
                        while src[j] in " \t\n\r":
                            j += 1
                        continue
                    if e == "x":
                        s.append(chr(int(src[j+2:j+4], 16))); j += 4; continue
                    s.append({"n": "\n", "t": "\t", "r": "\r", "0": "\0", "\\": "\\", '"': '"', "'": "'"}[e])
                    j += 2
                else:
                    s.append(src[j]); j += 1
            out.append("".join(s))
            i = j + 1
            continue
        i += 1
    return out

texts = []
alphabet = None
for path in sys.argv[1:]:
    src = open(path).read()
    if "/targa-unmask-rs/src/" in path:
        # Only the code blocks of the doc comments.
        code, inside = [], False
        for line in src.split("\n"):
            m = re.match(r"\s*//[/!] ?(.*)", line)
            if not m:
                continue
            if m.group(1).startswith("```"):
                inside = not inside
                continue
            if inside:
                code.append(m.group(1))
        src = "\n".join(code)
    lits = literals(src)
    if path.endswith("tests/positions.rs"):
        alphabet = max(lits, key=len)
    texts += lits
seen = set()
uniq = [t for t in texts if len(t) < 2000 and not (t in seen or seen.add(t))]
json.dump({"texts": uniq, "alphabet": alphabet}, open("literals.json", "w"), ensure_ascii=False)
print(len(texts), len(uniq), len(alphabet))
