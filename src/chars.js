// Character data and steps shared by the fast path (index.js) and the mapped
// path (mapped.js). Internal: not part of the public API.

import cccData from "./ccc.js";
import data from "./data.js";

export { data };

// --- data ------------------------------------------------------------------

export const lazy = (make) => {
  let value;
  return () => (value ??= make());
};

export const rangeMap = (packed, value) => {
  const los = [];
  const his = [];
  const values = [];
  for (const entry of packed.split(",")) {
    const [span, v] = entry.split(":");
    const [lo, hi] = span.split("-");
    los.push(parseInt(lo, 16));
    his.push(parseInt(hi ?? lo, 16));
    values.push(value(v));
  }
  return (cp) => {
    let a = 0;
    let b = los.length - 1;
    while (a <= b) {
      const mid = (a + b) >> 1;
      if (cp < los[mid]) b = mid - 1;
      else if (cp > his[mid]) a = mid + 1;
      else return values[mid];
    }
    return undefined;
  };
};

export const charMap = (packed) => {
  const map = new Map();
  for (const entry of packed.split(",")) {
    const [src, dst] = entry.split(":");
    map.set(String.fromCodePoint(parseInt(src, 16)), String.fromCodePoint(parseInt(dst, 16)));
  }
  return map;
};

export const scriptTable = lazy(() => rangeMap(data.scripts, (v) => data.script_names[parseInt(v, 16)]));
export const ignorableTable = lazy(() => rangeMap(data.ignorable, () => true));
export const protos = lazy(() => charMap(data.protos));
export const smallCaps = lazy(() => charMap(data.small_caps));

export const scriptOf = (ch) => (ch ? scriptTable()(ch.codePointAt(0)) : undefined) ?? "Unknown";
export const isIgnorable = (ch) => ignorableTable()(ch.codePointAt(0)) === true;

export const LOOKALIKE = data.lookalike_scripts;
export const LOOKALIKE_SET = new Set(LOOKALIKE);

// Character classes written to match Python's str methods and re classes.
export const isAlpha = (ch) => /^\p{L}$/u.test(ch); // str.isalpha
export const isMark = (ch) => /^\p{M}$/u.test(ch);
export const ALNUM = "\\p{L}\\p{N}"; // re [^\W_]
export const SPACE = "\\t\\n\\v\\f\\r\\x1c-\\x20\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000"; // re \s

export const lower = (s) => s.toLowerCase().replaceAll("ς", "σ");
export const isLower = (ch) => ch === ch.toLowerCase();

/** Lower-case letters of any look-alike alphabet that read as one plain Latin letter. */
export const latinLetter = lazy(() => {
  const out = new Map();
  for (const [src, proto] of protos()) {
    const p = proto.toLowerCase();
    if (p >= "a" && p <= "z" && p.length === 1 && isLower(src)) out.set(src, p);
  }
  for (const [src, letter] of smallCaps()) out.set(src, letter);
  return out;
});

/** "prototype|script" -> the lower-case letter of that script drawn that way. */
export const byProto = lazy(() => {
  const pairs = [...protos()];
  for (const p of new Set(protos().values())) pairs.push([p, p]);
  pairs.sort((x, y) => x[0].codePointAt(0) - y[0].codePointAt(0));
  const out = new Map();
  for (const [src, proto] of pairs) {
    if (!isLower(src)) continue;
    const key = `${proto.toLowerCase()}|${scriptOf(src)}`;
    if (!out.has(key)) out.set(key, src);
  }
  return out;
});

export const ZWNJ = "‌";
export const ZWJ = "‍";

// Scripts whose ordinary spelling puts a zero-width (non-)joiner inside words.
export const JOINER_SCRIPTS = new Set([
  "Arabic", "Syriac", "Thaana", "Nko", "Mongolian", "Devanagari", "Bengali",
  "Gurmukhi", "Gujarati", "Oriya", "Tamil", "Telugu", "Kannada", "Malayalam",
  "Sinhala", "Khmer", "Myanmar", "Tibetan",
]);

export const isEmoji = (ch) => /^\p{So}$/u.test(ch) || (ch.codePointAt(0) >= 0x1f3fb && ch.codePointAt(0) <= 0x1f3ff);

// Enclosed letters that NFKC leaves alone or turns into "(a)".
export const ENCLOSED = [
  [0x249c, 0x24b5, "a"], // parenthesized small a-z
  [0x1f110, 0x1f129, "A"], // parenthesized capital A-Z
  [0x1f150, 0x1f169, "A"], // negative circled A-Z
  [0x1f170, 0x1f189, "A"], // negative squared A-Z
];
export function enclosed(ch) {
  const cp = ch.codePointAt(0);
  for (const [lo, hi, first] of ENCLOSED) {
    if (cp >= lo && cp <= hi) return String.fromCodePoint(first.codePointAt(0) + cp - lo);
  }
  return null;
}

export function foldWord(word) {
  const counts = new Map();
  for (const ch of word) {
    const sc = scriptOf(ch);
    if (LOOKALIKE_SET.has(sc) && isAlpha(ch)) counts.set(sc, (counts.get(sc) ?? 0) + 1);
  }
  if (counts.size < 2) return word;
  let target = LOOKALIKE[0];
  for (const sc of LOOKALIKE) if ((counts.get(sc) ?? 0) > (counts.get(target) ?? 0)) target = sc;
  let out = "";
  for (let ch of word) {
    const sc = scriptOf(ch);
    if (LOOKALIKE_SET.has(sc) && sc !== target && isAlpha(ch)) {
      const proto = protos().get(ch) ?? ch;
      const repl = target === "Latin" ? latinLetter().get(ch) : byProto().get(`${proto.toLowerCase()}|${target}`);
      ch = repl ?? ch;
    }
    out += ch;
  }
  return out;
}

export const LEET = new Map(Object.entries({
  0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", 8: "b", 9: "g",
  "@": "a", $: "s", "!": "i", "|": "l", "€": "e",
}));
export const LEET_SYMBOLS = new Set(["@", "$", "!", "|"]); // punctuation too, so only read inside a word
export const LEET_TOKEN = new RegExp(`(?:[${ALNUM}]|[@$!|€])+`, "gu");
export function unleet(text) {
  return text.replace(LEET_TOKEN, (tok) => {
    const chars = [...tok];
    if (!chars.some(isAlpha)) return tok;
    return chars
      .map((ch, i) => (LEET_SYMBOLS.has(ch) && !(i > 0 && i < chars.length - 1) ? ch : (LEET.get(ch) ?? ch)))
      .join("");
  });
}


// --- more character classes, for the mapped path ---------------------------

const ALNUM_ONE = new RegExp(`^[${ALNUM}]$`, "u");
const SPACE_ONE = new RegExp(`^[${SPACE}]$`, "u");
export const isAlnum = (ch) => ALNUM_ONE.test(ch); // Python [^\W_]
export const isSpace = (ch) => SPACE_ONE.test(ch); // Python \s
export const isDecimal = (ch) => /^\p{Nd}$/u.test(ch);
export const isNonspacingOrEnclosing = (ch) => /^[\p{Mn}\p{Me}]$/u.test(ch);
export const isEnclosing = (ch) => /^\p{Me}$/u.test(ch);
export const isUpper = (ch) => /^\p{Uppercase}$/u.test(ch);
export const isAsciiAlpha = (ch) => /^[A-Za-z]$/.test(ch);
export const isAsciiDigit = (ch) => /^[0-9]$/.test(ch);

const cccTable = lazy(() => rangeMap(cccData.ccc, (v) => parseInt(v, 16)));
/** Canonical combining class. */
export const ccc = (ch) => (ch.codePointAt(0) < 0x300 ? 0 : (cccTable()(ch.codePointAt(0)) ?? 0));

/** The one lower-case letter `ch` becomes, or `ch` when it becomes several. */
export function lowerOne(ch) {
  const lowered = ch.toLowerCase();
  const first = lowered.codePointAt(0);
  return lowered.length === (first > 0xffff ? 2 : 1) ? lowered : ch;
}

/** A ZWNJ/ZWJ that ordinary writing or an emoji sequence puts there. */
export function joinerIsLegitimate(joiner, prev, next) {
  if (!prev) return false;
  if (joiner === ZWJ && isEmoji(prev) && next && isEmoji(next)) return true;
  if (JOINER_SCRIPTS.has(scriptOf(prev))) return !(next && isAlpha(next) && !JOINER_SCRIPTS.has(scriptOf(next)));
  return false;
}

export const isSeparator = (ch) => " .-_*·•|/\\~+".includes(ch) && ch.length === 1;

/** The spaced-out run that starts at `i` in `chars`, as [end, step], or null. */
export function spacedRun(chars, i) {
  const alnumAt = (k) => k < chars.length && isAlnum(chars[k]);
  if (!alnumAt(i) || (i > 0 && alnumAt(i - 1))) return null;
  let sepLen = 0;
  while (sepLen < 4 && i + 1 + sepLen < chars.length && isSeparator(chars[i + 1 + sepLen])) sepLen++;
  if (sepLen < 1 || sepLen > 3 || !alnumAt(i + 1 + sepLen)) return null;
  const step = sepLen + 1;
  const startsWithSep = (at) => {
    for (let k = 0; k < sepLen; k++) if (chars[at + k] !== chars[i + 1 + k]) return false;
    return true;
  };
  let end = i + 1 + step;
  let repeats = 0;
  while (startsWithSep(end) && alnumAt(end + sepLen)) {
    end += step;
    repeats++;
  }
  if (alnumAt(end)) {
    if (repeats === 0) return null;
    repeats--;
    end -= step;
  }
  return repeats >= 1 ? [end, step] : null;
}

export const LEET_SYMBOL_SET = new Set(["@", "$", "!", "|"]);
export const isLeetTokenChar = (ch) => isAlnum(ch) || LEET_SYMBOL_SET.has(ch) || ch === "€";
