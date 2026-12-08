/**
 * Undo the text tricks that hide words from spam filters.
 *
 * Spammers write "ｆｒｅｅ", "f r e e", "fr​ee" (with a zero-width space),
 * "frее" (with Cyrillic "е") or "fr33" so a keyword filter does not see "free".
 * `unmask` turns all of these back into plain text for matching, `contains`
 * looks for words in it, and `tricks` says which tricks were used. The
 * JavaScript port of the Python package `targa-unmask`; both give the same
 * answers.
 */

import data from "./data.js";

/** Names `tricks` can return. */
export const TRICKS = Object.freeze(["invisible", "styled", "spaced", "mixed_script", "leet"]);

/** Unicode version of the bundled script and confusables data. */
export const UNICODE_VERSION = data.unicode;

// --- data ------------------------------------------------------------------

const lazy = (make) => {
  let value;
  return () => (value ??= make());
};

const rangeMap = (packed, value) => {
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

const charMap = (packed) => {
  const map = new Map();
  for (const entry of packed.split(",")) {
    const [src, dst] = entry.split(":");
    map.set(String.fromCodePoint(parseInt(src, 16)), String.fromCodePoint(parseInt(dst, 16)));
  }
  return map;
};

const scriptTable = lazy(() => rangeMap(data.scripts, (v) => data.script_names[parseInt(v, 16)]));
const ignorableTable = lazy(() => rangeMap(data.ignorable, () => true));
const protos = lazy(() => charMap(data.protos));
const smallCaps = lazy(() => charMap(data.small_caps));

const scriptOf = (ch) => (ch ? scriptTable()(ch.codePointAt(0)) : undefined) ?? "Unknown";
const isIgnorable = (ch) => ignorableTable()(ch.codePointAt(0)) === true;

const LOOKALIKE = data.lookalike_scripts;
const LOOKALIKE_SET = new Set(LOOKALIKE);

// Character classes written to match Python's str methods and re classes.
const isAlpha = (ch) => /^\p{L}$/u.test(ch); // str.isalpha
const isMark = (ch) => /^\p{M}$/u.test(ch);
const ALNUM = "\\p{L}\\p{N}"; // re [^\W_]
const SPACE = "\\t\\n\\v\\f\\r\\x1c-\\x20\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000"; // re \s

const lower = (s) => s.toLowerCase().replaceAll("ς", "σ");
const isLower = (ch) => ch === ch.toLowerCase();

/** Lower-case letters of any look-alike alphabet that read as one plain Latin letter. */
const latinLetter = lazy(() => {
  const out = new Map();
  for (const [src, proto] of protos()) {
    const p = proto.toLowerCase();
    if (p >= "a" && p <= "z" && p.length === 1 && isLower(src)) out.set(src, p);
  }
  for (const [src, letter] of smallCaps()) out.set(src, letter);
  return out;
});

/** "prototype|script" -> the lower-case letter of that script drawn that way. */
const byProto = lazy(() => {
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

// --- step 1: invisible characters ------------------------------------------

const ZWNJ = "‌";
const ZWJ = "‍";

// Scripts whose ordinary spelling puts a zero-width (non-)joiner inside words.
const JOINER_SCRIPTS = new Set([
  "Arabic", "Syriac", "Thaana", "Nko", "Mongolian", "Devanagari", "Bengali",
  "Gurmukhi", "Gujarati", "Oriya", "Tamil", "Telugu", "Kannada", "Malayalam",
  "Sinhala", "Khmer", "Myanmar", "Tibetan",
]);

const BLANKS = new Map([["⠀", " "]]); // BRAILLE PATTERN BLANK

const isEmoji = (ch) => /^\p{So}$/u.test(ch) || (ch.codePointAt(0) >= 0x1f3fb && ch.codePointAt(0) <= 0x1f3ff);

function baseBefore(chars, i) {
  let j = i - 1;
  while (j >= 0 && (isMark(chars[j]) || isIgnorable(chars[j]))) j--;
  return j >= 0 ? chars[j] : "";
}

function legitimateJoiner(chars, i) {
  const prev = baseBefore(chars, i);
  const next = chars[i + 1] ?? "";
  if (chars[i] === ZWJ && prev && next && isEmoji(prev) && isEmoji(next)) return true;
  if (prev && JOINER_SCRIPTS.has(scriptOf(prev))) {
    return !(isAlpha(next) && !JOINER_SCRIPTS.has(scriptOf(next)));
  }
  return false;
}

function stripInvisible(text) {
  const chars = [...text];
  let out = "";
  let tricked = false;
  chars.forEach((ch, i) => {
    if (BLANKS.has(ch)) out += BLANKS.get(ch);
    else if (isIgnorable(ch)) {
      if ((ch === ZWNJ || ch === ZWJ) && legitimateJoiner(chars, i)) return;
      const cp = ch.codePointAt(0);
      // Variation selectors only pick an emoji or text form.
      if (!((cp >= 0xfe00 && cp <= 0xfe0f) || (cp >= 0xe0100 && cp <= 0xe01ef))) tricked = true;
    } else out += ch;
  });
  return [out, tricked];
}

// --- step 2: styled letters ------------------------------------------------

// Enclosed letters that NFKC leaves alone or turns into "(a)".
const ENCLOSED = [
  [0x249c, 0x24b5, "a"], // parenthesized small a-z
  [0x1f110, 0x1f129, "A"], // parenthesized capital A-Z
  [0x1f150, 0x1f169, "A"], // negative circled A-Z
  [0x1f170, 0x1f189, "A"], // negative squared A-Z
];
const REGIONAL_A = 0x1f1e6; // regional indicator symbols A-Z, used for flags
const RUN_OF_REGIONAL = /[\u{1F1E6}-\u{1F1FF}]{3,}/gu;
const NOT_STYLED = new Set(["ª", "º"]); // Spanish and Portuguese ordinals

function enclosed(ch) {
  const cp = ch.codePointAt(0);
  for (const [lo, hi, first] of ENCLOSED) {
    if (cp >= lo && cp <= hi) return String.fromCodePoint(first.codePointAt(0) + cp - lo);
  }
  return null;
}

const isAsciiAlnum = (s) => /^[A-Za-z0-9]$/.test(s);

function plainLetters(text) {
  let tricked = false;
  text = text.replace(RUN_OF_REGIONAL, (run) => {
    tricked = true;
    return [...run].map((ch) => String.fromCodePoint(0x41 + ch.codePointAt(0) - REGIONAL_A)).join("");
  });
  let out = "";
  for (const ch of text) {
    let plain = enclosed(ch);
    if (plain === null) plain = NOT_STYLED.has(ch) ? ch : ch.normalize("NFKC");
    if (plain !== ch && isAsciiAlnum(plain) && ch.codePointAt(0) > 0x7f) {
      if (/[A-Za-z]/.test(plain) || /^\p{Nd}$/u.test(ch)) tricked = true;
    }
    out += plain;
  }
  return [out.normalize("NFKC"), tricked];
}

/** Small capitals and IPA letters that pass for plain Latin ones: "ᴀ", "ɑ". */
function latinLookalikes(text) {
  const table = latinLetter();
  let out = "";
  let tricked = false;
  for (const ch of text) {
    if (ch.codePointAt(0) >= 0x250 && scriptOf(ch) === "Latin" && table.has(ch)) {
      out += table.get(ch);
      tricked = true;
    } else out += ch;
  }
  return [out, tricked];
}

/** Drop marks on Latin letters; report overlays and stacks of three or more marks. */
function stripAccents(text) {
  let out = "";
  let base = "";
  let stack = 0;
  let tricked = false;
  for (const ch of text.normalize("NFD")) {
    const enclosing = /^\p{Me}$/u.test(ch);
    if (enclosing || /^\p{Mn}$/u.test(ch)) {
      stack++;
      const cp = ch.codePointAt(0);
      if ((cp >= 0x334 && cp <= 0x338) || stack >= 3) tricked = true;
      const sc = scriptOf(base);
      if (enclosing || sc === "Latin" || sc === "Common" || sc === "Unknown") continue;
    } else {
      base = ch;
      stack = 0;
    }
    out += ch;
  }
  return [out.normalize("NFC"), tricked];
}

// --- step 3: spaced-out letters --------------------------------------------

const SPACED = new RegExp(
  `(?<![${ALNUM}])([${ALNUM}])([ .\\-_*·•|/\\\\~+]{1,3})[${ALNUM}](?:\\2[${ALNUM}])+(?![${ALNUM}])`,
  "gu",
);

function joinSpaced(text) {
  const joined = text.replace(SPACED, (whole, _first, sep) => {
    const step = [...sep].length + 1;
    const chars = [...whole].filter((_, i) => i % step === 0);
    return chars.filter(isAlpha).length < 2 ? whole : chars.join("");
  });
  return [joined, joined !== text];
}

// --- step 4: mixed alphabets inside one word -------------------------------

const WORD = new RegExp(`[${ALNUM}]+`, "gu");

function foldWord(word) {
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

function foldMixed(text) {
  const folded = text.replace(WORD, foldWord);
  return [folded, folded !== text];
}

// --- step 5: leetspeak -----------------------------------------------------

const LEET = new Map(Object.entries({
  0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", 8: "b", 9: "g",
  "@": "a", $: "s", "!": "i", "|": "l", "€": "e",
}));
const LEET_SYMBOLS = new Set(["@", "$", "!", "|"]); // punctuation too, so only read inside a word
const LEET_TOKEN = new RegExp(`(?:[${ALNUM}]|[@$!|€])+`, "gu");
const LETTER = "\\p{L}\\p{Nl}\\p{No}"; // re [^\W\d_]
const LEET_INSIDE = new RegExp(`[${LETTER}][013457890@$!|€]+(?=[${LETTER}])`, "u");

// For contains(): what may stand in for each letter.
const STAND_INS = { a: "4@", b: "8", e: "3€", g: "9", i: "1!|", l: "1|", o: "0", s: "5$", t: "7+" };

function unleet(text) {
  return text.replace(LEET_TOKEN, (tok) => {
    const chars = [...tok];
    if (!chars.some(isAlpha)) return tok;
    return chars
      .map((ch, i) => (LEET_SYMBOLS.has(ch) && !(i > 0 && i < chars.length - 1) ? ch : (LEET.get(ch) ?? ch)))
      .join("");
  });
}

// --- public API ------------------------------------------------------------

const SPACES = new RegExp(`[${SPACE}]+`, "gu");
const TRIM = new RegExp(`^[${SPACE}]+|[${SPACE}]+$`, "gu");

function steps(text, { accents, lower: lowerCase }) {
  const found = new Set();
  let t;
  [text, t] = stripInvisible(text);
  if (t) found.add("invisible");
  [text, t] = plainLetters(text);
  if (t) found.add("styled");
  if (lowerCase) text = lower(text);
  [text, t] = latinLookalikes(text);
  if (t) found.add("styled");
  const [stripped, marked] = stripAccents(text);
  if (marked) found.add("styled");
  if (accents) text = stripped;
  [text, t] = joinSpaced(text);
  if (t) found.add("spaced");
  if (lowerCase) {
    [text, t] = foldMixed(text);
    if (t) found.add("mixed_script");
  }
  return [text, found];
}

/**
 * Plain text for matching, with the tricks that hide words undone.
 *
 * Invisible characters are removed; fullwidth, mathematical, circled, squared
 * and other styled letters become plain ones; the text is lower-cased; accents
 * on Latin letters are dropped; letters spaced out with the same separator
 * ("f r e e", "f.r.e.e") are joined; inside one word that mixes look-alike
 * alphabets, the odd letters are folded into the word's main alphabet; runs of
 * whitespace become one space.
 *
 * With `leet: true` digits and symbols inside words are read as letters
 * ("fr33" -> "free"); off by default because it also changes "covid19".
 * `accents: false` keeps accents; `lower: false` keeps case and skips the
 * alphabet folding. The result is for matching, not for display.
 */
export function unmask(text, { leet = false, accents = true, lower: lowerCase = true } = {}) {
  let [out] = steps(text, { accents, lower: lowerCase });
  if (leet) out = unleet(out);
  return out.replace(SPACES, " ").replace(TRIM, "");
}

/**
 * Which of the tricks in TRICKS `text` uses: "invisible", "styled", "spaced",
 * "mixed_script", "leet".
 */
export function tricks(text) {
  const [out, found] = steps(text, { accents: true, lower: true });
  if (LEET_INSIDE.test(out)) found.add("leet");
  return found;
}

const escapeClass = (ch) => ch.replace(/[\\\]\[^-]/g, "\\$&");

const lettersFor = lazy(() => {
  const out = new Map();
  for (const [src, latin] of latinLetter()) {
    if (!out.has(latin)) out.set(latin, new Set());
    out.get(latin).add(src);
  }
  return out;
});

const patterns = new Map();

function pattern(word) {
  if (patterns.has(word)) return patterns.get(word);
  const key = unmask(word);
  let re = null;
  if (key) {
    let body = "";
    for (const ch of key) {
      if (ch === " ") {
        body += `[^${ALNUM}]*`;
        continue;
      }
      const options = new Set([ch, ...(STAND_INS[ch] ?? ""), ...(lettersFor().get(ch) ?? [])]);
      body += `[${[...options].map(escapeClass).join("")}]`;
    }
    re = new RegExp(`(?<![${ALNUM}])${body}(?![${ALNUM}])`, "u");
  }
  if (patterns.size > 4096) patterns.clear();
  patterns.set(word, re);
  return re;
}

/**
 * The `words` (or phrases) found in `text` once its tricks are undone.
 *
 * Matches whole words, ignoring case, accents, invisible characters, styled
 * and spaced-out letters, look-alike letters from other alphabets and
 * leetspeak. Words of a phrase may be joined or separated by anything that is
 * not a letter. Returns the words found, as you passed them, in your order.
 */
export function contains(text, words) {
  const plain = unmask(text);
  const found = [];
  for (const word of words) {
    const re = pattern(word);
    if (re && re.test(plain)) found.push(word);
  }
  return found;
}
