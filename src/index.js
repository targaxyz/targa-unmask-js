/**
 * Undo the text tricks that hide words from spam filters.
 *
 * Spammers write "ｆｒｅｅ", "f r e e", "fr​ee" (with a zero-width space),
 * "frее" (with Cyrillic "е") or "fr33" so a keyword filter does not see "free".
 * `unmask` turns all of these back into plain text for matching, `contains`
 * looks for words in it, and `tricks` says which tricks were used.
 * `unmaskMapped` maps the unmasked text back to the original and `findings`
 * lists each disguised word with its place, a confidence and reasons. The
 * JavaScript port of the Rust crate `targa-unmask`; all give the same answers.
 */

import {
  data,
  ALNUM,
  SPACE,
  ZWJ,
  ZWNJ,
  enclosed,
  foldWord,
  isAlnum,
  isAlpha,
  isIgnorable,
  isMark,
  joinerIsLegitimate,
  latinLetter,
  lower,
  scriptOf,
  unleet,
} from "./chars.js";
import { findCells } from "./findings.js";
import { normalize, trace } from "./mapped.js";
import { spans } from "targa-finding";

/** Names `tricks` can return. */
export const TRICKS = Object.freeze(["invisible", "styled", "spaced", "mixed_script", "leet"]);

/** Unicode version of the bundled script and confusables data. */
export const UNICODE_VERSION = data.unicode;

// --- step 1: invisible characters ------------------------------------------

const BLANKS = new Map([["⠀", " "]]); // BRAILLE PATTERN BLANK

function stripInvisible(text) {
  const chars = [...text];
  let out = "";
  let tricked = false;
  let base = null; // the last character that is neither a mark nor ignorable
  chars.forEach((ch, i) => {
    if (!isMark(ch) && !isIgnorable(ch)) base = ch;
    if (BLANKS.has(ch)) out += BLANKS.get(ch);
    else if (isIgnorable(ch)) {
      if ((ch === ZWNJ || ch === ZWJ) && joinerIsLegitimate(ch, base, chars[i + 1] ?? null)) return;
      const cp = ch.codePointAt(0);
      // Variation selectors only pick an emoji or text form.
      if (!((cp >= 0xfe00 && cp <= 0xfe0f) || (cp >= 0xe0100 && cp <= 0xe01ef))) tricked = true;
    } else out += ch;
  });
  return [out, tricked];
}

// --- step 2: styled letters ------------------------------------------------

const REGIONAL_A = 0x1f1e6; // regional indicator symbols A-Z, used for flags
const RUN_OF_REGIONAL = /[\u{1F1E6}-\u{1F1FF}]{3,}/gu;
const NOT_STYLED = new Set(["ª", "º"]); // Spanish and Portuguese ordinals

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
  return [normalize(out, "NFKC"), tricked];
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
  for (const ch of normalize(text, "NFD")) {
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
  return [normalize(out, "NFC"), tricked];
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

function foldMixed(text) {
  const folded = text.replace(WORD, foldWord);
  return [folded, folded !== text];
}

// --- step 5: leetspeak -----------------------------------------------------

const LETTER = "\\p{L}\\p{Nl}\\p{No}"; // re [^\W\d_]
const LEET_INSIDE = new RegExp(`[${LETTER}][013457890@$!|€]+(?=[${LETTER}])`, "u");

// For contains(): what may stand in for each letter.
const STAND_INS = { a: "4@", b: "8", e: "3€", g: "9", i: "1!|", l: "1|", o: "0", s: "5$", t: "7+" };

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
 * The defaults plus every switch that widens coverage: `splitLetters`, `tags`,
 * `emojiLetters`, `leetInContext` and `strikeThrough`. This is what
 * `findings` uses; spread it to change one switch: `{ ...THOROUGH, lower: false }`.
 */
export const THOROUGH = Object.freeze({
  leet: false,
  accents: true,
  lower: true,
  splitLetters: true,
  tags: true,
  emojiLetters: true,
  leetInContext: true,
  strikeThrough: true,
});

function resolve(options) {
  const o = options ?? {};
  return {
    leet: o.leet ?? false,
    accents: o.accents ?? true,
    lower: o.lower ?? true,
    splitLetters: o.splitLetters ?? false,
    tags: o.tags ?? false,
    emojiLetters: o.emojiLetters ?? false,
    leetInContext: o.leetInContext ?? false,
    strikeThrough: o.strikeThrough ?? false,
  };
}

const isOriginal = (o) => !(o.splitLetters || o.tags || o.emojiLetters || o.leetInContext || o.strikeThrough);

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
 * alphabet folding. The switches added in 0.2 (`splitLetters`, `tags`,
 * `emojiLetters`, `leetInContext`, `strikeThrough`) are off by default; see
 * the README. The result is for matching, not for display.
 */
export function unmask(text, options) {
  const o = resolve(options);
  if (!isOriginal(o)) return unmaskMapped(text, o).text;
  let [out] = steps(text, { accents: o.accents, lower: o.lower });
  if (o.leet) out = unleet(out);
  return out.replace(SPACES, " ").replace(TRIM, "");
}

/** The unmasked text with a map back to the original (see `unmaskMapped`). */
class Unmasked {
  #original;
  #at;
  #from;
  #to;
  #spans = null;

  constructor(original, cells) {
    let text = "";
    const n = cells.length;
    this.#at = new Float64Array(n);
    this.#from = new Float64Array(n);
    this.#to = new Float64Array(n);
    cells.forEach((cell, k) => {
      this.#at[k] = text.length;
      this.#from[k] = cell.start;
      this.#to[k] = cell.end;
      text += cell.c;
    });
    this.#original = original;
    /** The unmasked text: the same string `unmask` returns for the same options. */
    this.text = text;
    Object.freeze(this);
  }

  /**
   * The span of the original text that `text.slice(start, end)` came from:
   * from the first original character behind it to the end of the last one,
   * with whatever was removed between them. Always on character boundaries of
   * the original; out-of-range input is cut to the text. Never null.
   */
  originalSpan(start, end) {
    const len = this.text.length;
    const clamp = (v) => {
      const x = Math.trunc(Number(v));
      return Number.isNaN(x) || x < 0 ? 0 : Math.min(x, len);
    };
    start = clamp(start);
    end = Math.max(clamp(end), start);
    const at = this.#at;
    const n = at.length;
    // The character `start` is in, and the first one at or after `end`.
    const point = (pred) => {
      let lo = 0;
      let hi = n;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (pred(at[mid])) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    };
    const first = Math.max(point((a) => a <= start) - 1, 0);
    const last = point((a) => a < end);
    let from;
    let to;
    if (start === end) {
      from = to = first < n && start < len ? this.#from[first] : n ? this.#to[n - 1] : 0;
    } else if (first >= last) {
      from = to = 0;
    } else {
      // Combining marks can change places, so look at every character.
      from = Infinity;
      to = -Infinity;
      for (let k = first; k < last; k++) {
        from = Math.min(from, this.#from[k]);
        to = Math.max(to, this.#to[k]);
      }
    }
    this.#spans ??= spans(this.#original);
    return this.#spans.span(from, to);
  }
}

/**
 * `unmask`, with a map from the unmasked text back to the original.
 *
 * Returns `{ text, originalSpan(start, end) }`: `text` is exactly what `unmask`
 * returns for the same text and options, and `originalSpan` turns string
 * indices of it into a targa-finding Span of `text` you passed in, so a
 * match found in the unmasked text can be reported where the person wrote it.
 */
export function unmaskMapped(text, options) {
  return new Unmasked(text, trace(text, resolve(options)).cells);
}

/**
 * Every disguised word in `text`: a targa-finding Finding (kind "disguise")
 * for each, with the trick as its label, the plain word as its value, its
 * span in `text`, a confidence and reasons. The same as
 * `findingsWith(text, THOROUGH)`.
 */
export function findings(text) {
  return findCells(text, THOROUGH);
}

/** `findings` for your own options: what `unmask` undoes with them, word by word. */
export function findingsWith(text, options) {
  return findCells(text, resolve(options));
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

/** One character of the unmasked word: itself, a stand-in, or a look-alike letter. */
const readsAs = (ch, letter) => ch === letter || (STAND_INS[letter] ?? "").includes(ch) || latinLetter().get(ch) === letter;

/**
 * Whether the unmasked word `key` occurs in `text` (an array of characters)
 * as a whole word. A space in the key stands for any run of characters that
 * are neither letters nor numbers, including none. Follows every way the word
 * could match at once, so the time is bounded by text length times key
 * length whatever the input (no regular expression that could backtrack).
 */
function isIn(key, text) {
  const len = key.length;
  let current = [];
  let next = [];
  const seen = new Float64Array(len + 1).fill(-1);
  const add = (list, stamp, state) => {
    for (;;) {
      if (seen[state] === stamp) return;
      seen[state] = stamp;
      list.push(state);
      if (state < len && key[state] === " ") state++;
      else return;
    }
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const boundary = !isAlnum(ch);
    if (i === 0 || !isAlnum(text[i - 1])) add(current, 2 * i, 0);
    next.length = 0;
    for (const state of current) {
      if (state === len) {
        if (boundary) return true;
      } else if (key[state] === " ") {
        if (boundary) add(next, 2 * i + 1, state);
      } else if (readsAs(ch, key[state])) add(next, 2 * i + 1, state + 1);
    }
    [current, next] = [next, current];
  }
  return current.includes(len);
}

const keys = new Map();

function keyOf(word) {
  let key = keys.get(word);
  if (key === undefined) {
    key = [...unmask(word)];
    if (keys.size > 4096) keys.clear();
    keys.set(word, key);
  }
  return key;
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
  const plain = [...unmask(text)];
  const found = [];
  for (const word of words) {
    const key = keyOf(word);
    if (key.length && isIn(key, plain)) found.push(word);
  }
  return found;
}
