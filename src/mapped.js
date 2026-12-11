// The steps of `unmask` once more, remembering where each character came from.
//
// index.js holds the fast path behind `unmask` with the original options. This
// module walks the same steps over cells (a character, the part of the
// original text it stands for, and what was done to it), which is what
// `unmaskMapped` and `findings` need. It also holds the wider rules behind the
// newer options. With the original options both paths give the same text; the
// tests compare them. A port of mapped.rs in the Rust crate: positions here
// are JavaScript string indices instead of UTF-8 bytes.

import {
  ccc,
  enclosed,
  foldWord,
  isAlnum,
  isAlpha,
  isAsciiAlpha,
  isAsciiDigit,
  isDecimal,
  isEnclosing,
  isIgnorable,
  isLeetTokenChar,
  isMark,
  isNonspacingOrEnclosing,
  isSeparator,
  isSpace,
  isUpper,
  joinerIsLegitimate,
  latinLetter,
  LEET,
  LEET_SYMBOL_SET,
  lowerOne,
  scriptOf,
  spacedRun,
  unleet,
  ZWJ,
  ZWNJ,
} from "./chars.js";

// --- what was done to a character ------------------------------------------

export const WIDE = 1;
export const FONT = 1 << 1;
export const ENCLOSED = 1 << 2;
export const SMALL_CAP = 1 << 3;
export const ODD_LATIN = 1 << 4;
export const OVERLAY = 1 << 5;
export const STACK = 1 << 6;
export const SPACED = 1 << 7;
export const MIXED = 1 << 8;
export const LEET_READ = 1 << 9;
export const LEET_STRONG = 1 << 10;
export const TAG = 1 << 11;
export const UPPER = 1 << 12;

export const STYLED = WIDE | FONT | ENCLOSED | SMALL_CAP | ODD_LATIN | OVERLAY | STACK;
export const TRICK_FLAGS = STYLED | SPACED | MIXED | LEET_READ;

// A cell: { c, start, end, flags }. `c` is one code point (or a lone
// surrogate); start..end is the part of the original text it stands for.
const cell = (c, start, end, flags = 0) => ({ c, start, end, flags });
const withChar = (x, c) => ({ c, start: x.start, end: x.end, flags: x.flags });
const flagged = (x, flags) => ({ c: x.c, start: x.start, end: x.end, flags: x.flags | flags });
const before = (x) => ({ c: x.c, start: x.start, end: x.start, flags: x.flags });
const after = (x) => ({ c: x.c, start: x.end, end: x.end, flags: x.flags });
function cover(x, other) {
  x.start = Math.min(x.start, other.start);
  x.end = Math.max(x.end, other.end);
}
function absorb(x, other) {
  cover(x, other);
  x.flags |= other.flags;
}

const charsOf = (cells) => cells.map((x) => x.c);
const cp = (ch) => ch.codePointAt(0);

// --- step 1: invisible characters ------------------------------------------

export const isTag = (ch) => cp(ch) >= 0xe0020 && cp(ch) <= 0xe007f;
const CANCEL_TAG = 0xe007f;
const BLACK_FLAG = "\u{1F3F4}";
const BRAILLE_BLANK = "⠀";

function tagAscii(ch) {
  return isTag(ch) && cp(ch) !== CANCEL_TAG ? String.fromCharCode(cp(ch) - 0xe0000) : null;
}

function isFlagTags(prev, run) {
  if (run.length === 0) return false;
  const last = run[run.length - 1][1];
  const spec = run.slice(0, -1);
  return (
    prev === BLACK_FLAG &&
    cp(last) === CANCEL_TAG &&
    spec.length >= 3 &&
    spec.length <= 6 &&
    spec.every(([, ch]) => {
      const a = tagAscii(ch);
      return a !== null && /^[a-z0-9]$/.test(a);
    })
  );
}

const isSelector = (ch) => (cp(ch) >= 0xfe00 && cp(ch) <= 0xfe0f) || (cp(ch) >= 0xe0100 && cp(ch) <= 0xe01ef);

function stripInvisible(text, tags) {
  const items = [];
  for (let at = 0; at < text.length; ) {
    const c = String.fromCodePoint(text.codePointAt(at)); // a lone surrogate stays one code unit
    items.push([at, c]);
    at += c.length;
  }
  const out = [];
  const removed = [];
  let base = null;
  let prev = null;
  for (let k = 0; k < items.length; k++) {
    const [at, c] = items[k];
    const here = cell(c, at, at + c.length);
    if (c === BRAILLE_BLANK) {
      out.push(withChar(here, " "));
      base = c;
    } else if (isTag(c)) {
      const run = [[at, c]];
      while (k + 1 < items.length && isTag(items[k + 1][1])) run.push(items[++k]);
      const last = run[run.length - 1][1];
      if (isFlagTags(prev, run)) {
        // Part of the flag: nothing to report.
      } else if (tags && run.some(([, t]) => tagAscii(t) !== null)) {
        const cellAt = ([a, t]) => cell(t, a, a + t.length);
        out.push(before(withChar(cellAt(run[0]), " ")));
        for (const tag of run) {
          const ascii = tagAscii(tag[1]);
          if (ascii !== null) out.push(flagged(withChar(cellAt(tag), ascii), TAG));
        }
        out.push(after(withChar(cellAt(run[run.length - 1]), " ")));
        base = " ";
      } else {
        for (const [a, t] of run) removed.push({ at: a, c: t });
      }
      prev = last;
      continue;
    } else if (isIgnorable(c)) {
      const next = k + 1 < items.length ? items[k + 1][1] : null;
      const legitimate = (c === ZWNJ || c === ZWJ) && joinerIsLegitimate(c, base, next);
      if (!legitimate && !isSelector(c)) removed.push({ at, c });
    } else {
      out.push(here);
      if (!isMark(c)) base = c;
    }
    prev = c;
  }
  return [out, removed];
}

// --- step 2: styled letters ------------------------------------------------

// Region codes that have a flag, one bit per second letter for each first letter.
const FLAGS = [
  0x2df597c, 0x36f7bfb, 0x3f2fded, 0x2005650, 0x01e00d5, 0x0025700, 0x15fb9fb, 0x01a3400,
  0x00f781c, 0x000d010, 0x342b1d0, 0x13e0507, 0x3fffcfd, 0x212c975, 0x0001000, 0x14e3cf1,
  0x0000001, 0x0544010, 0x3ae7fdf, 0x26a7eed, 0x3043041, 0x0102155, 0x0040020, 0x0000400,
  0x0080010, 0x0401001,
];
const REGIONAL_A = 0x1f1e6;
const isRegional = (ch) => cp(ch) >= REGIONAL_A && cp(ch) <= 0x1f1ff;
const regionalIndex = (ch) => Math.min(Math.max(cp(ch) - REGIONAL_A, 0), 25);

function showsAsFlags(run) {
  if (run.length % 2 !== 0) return false;
  for (let k = 0; k < run.length; k += 2) {
    if ((FLAGS[regionalIndex(run[k].c)] & (1 << regionalIndex(run[k + 1].c))) === 0) return false;
  }
  return true;
}

const SQUARED_WORDS = new Map([
  [0x1f18e, "AB"], [0x1f191, "CL"], [0x1f192, "COOL"], [0x1f193, "FREE"], [0x1f194, "ID"],
  [0x1f195, "NEW"], [0x1f196, "NG"], [0x1f197, "OK"], [0x1f198, "SOS"], [0x1f199, "UP"], [0x1f19a, "VS"],
]);

const DINGBAT_DIGITS = [
  [0x24eb, 0x24f4, 11], // negative circled 11-20
  [0x24f5, 0x24fe, 1], // double circled 1-10
  [0x2776, 0x277f, 1], // negative circled 1-10
  [0x2780, 0x2789, 1], // sans-serif circled 1-10
  [0x278a, 0x2793, 1], // negative sans-serif circled 1-10
  [0x1f10b, 0x1f10c, 0], // sans-serif circled 0, negative: both zero
];

function dingbatNumber(ch) {
  const code = cp(ch);
  if (code === 0x24ff) return 0;
  if (code === 0x1f51f) return 10;
  for (const [lo, hi, first] of DINGBAT_DIGITS) {
    if (code >= lo && code <= hi) return first === 0 ? 0 : first + code - lo;
  }
  return null;
}

const SYMBOL_LETTERS = new Map([
  ["⭕", "o"], ["❌", "x"], ["✕", "x"], ["✖", "x"], ["\u{1F4B2}", "s"], ["©", "c"], ["®", "r"],
]);

function plainLetters(text, emojiLetters) {
  const out = [];
  let i = 0;
  while (i < text.length) {
    const x = text[i];
    const c = x.c;
    i++;
    if (cp(c) < 0x80) {
      out.push(x);
      continue;
    }
    if (isRegional(c)) {
      const start = i - 1;
      while (i < text.length && isRegional(text[i].c)) i++;
      const run = text.slice(start, i);
      const flags = showsAsFlags(run);
      const spelled = emojiLetters ? !flags : run.length >= 3;
      if (spelled) {
        const mark = flags ? 0 : ENCLOSED;
        for (const r of run) out.push(flagged(withChar(r, String.fromCharCode(0x41 + regionalIndex(r.c))), mark));
      } else out.push(...run);
      continue;
    }
    const plain = enclosed(c);
    if (plain !== null) {
      out.push(flagged(withChar(x, plain), ENCLOSED));
      continue;
    }
    if (emojiLetters) {
      const word = SQUARED_WORDS.get(cp(c));
      if (word !== undefined) {
        out.push(before(withChar(x, " ")));
        for (const l of word) out.push(flagged(withChar(x, l), ENCLOSED));
        out.push(after(withChar(x, " ")));
        continue;
      }
      const number = dingbatNumber(c);
      if (number !== null) {
        if (number >= 10) out.push(withChar(x, String(Math.floor(number / 10))));
        out.push(withChar(x, String(number % 10)));
        continue;
      }
      const letter = SYMBOL_LETTERS.get(c);
      if (letter !== undefined) {
        const letterAt = (k) => k >= 0 && k < text.length && isAlpha(text[k].c);
        if (letterAt(i - 2) && letterAt(i)) {
          out.push(flagged(withChar(x, letter), ENCLOSED));
          continue;
        }
      }
    }
    if (c === "ª" || c === "º") {
      out.push(x);
      continue;
    }
    const p = [...c.normalize("NFKC")];
    let flags = 0;
    if (p.length === 1 && p[0] !== c && (isAsciiAlpha(p[0]) || (isAsciiDigit(p[0]) && isDecimal(c)))) {
      const code = cp(c);
      if (code >= 0xff00 && code <= 0xffef) flags = WIDE;
      else if ((code >= 0x2460 && code <= 0x24ff) || (code >= 0x1f100 && code <= 0x1f1ff)) flags = ENCLOSED;
      else flags = FONT;
    }
    out.push(flagged(x, flags));
  }
  return composeAll(decompose(out, true));
}

// --- normalization that keeps track of positions ---------------------------

function sortTail(out, from) {
  if (out.length - from < 2) return;
  const tail = out.splice(from);
  tail.sort((a, b) => ccc(a.c) - ccc(b.c)); // stable
  out.push(...tail);
}

/** Decompose every character and put combining marks in canonical order. */
function decompose(text, compatible) {
  const out = [];
  let sorted = 0;
  for (const x of text) {
    const emit = (c) => {
      if (ccc(c) === 0) {
        sortTail(out, sorted);
        out.push(withChar(x, c));
        sorted = out.length;
      } else out.push(withChar(x, c));
    };
    if (cp(x.c) < 0x80) emit(x.c);
    else for (const c of x.c.normalize(compatible ? "NFKD" : "NFD")) emit(c);
  }
  sortTail(out, sorted);
  return out;
}

/** The primary composite of two characters, or null. */
function compose(a, b) {
  if (cp(b) < 0x300) return null;
  const s = (a + b).normalize("NFC");
  const first = s.codePointAt(0);
  return s.length === (first > 0xffff ? 2 : 1) ? s : null;
}

/** Compose decomposed text; a composed character stands for all its parts. */
function composeAll(text) {
  const out = [];
  let starter = null;
  let marks = [];
  let lastClass = null;
  for (const x of text) {
    const cls = ccc(x.c);
    if (starter === null) {
      if (cls === 0) starter = { ...x };
      else out.push(x);
      continue;
    }
    const blocked = lastClass !== null && lastClass >= cls;
    if (!blocked) {
      const composed = compose(starter.c, x.c);
      if (composed !== null) {
        starter.c = composed;
        absorb(starter, x);
        continue;
      }
    }
    if (cls === 0) {
      out.push(starter);
      for (const m of marks) out.push(m);
      marks = [];
      starter = { ...x };
      lastClass = null;
    } else {
      marks.push(x);
      lastClass = cls;
    }
  }
  if (starter !== null) out.push(starter);
  for (const m of marks) out.push(m);
  return out;
}

/**
 * `text.normalize(form)`, in linear time. Engines put combining marks in
 * canonical order by insertion sort, which takes minutes on a hundred
 * thousand marks; past a long run of marks the same steps as above are used.
 */
export function normalize(text, form) {
  let run = 0;
  let long = false;
  for (const c of text) {
    run = ccc(c) === 0 ? 0 : run + 1;
    if (run > 32) {
      long = true;
      break;
    }
  }
  if (!long) return text.normalize(form);
  const cells = [];
  for (const c of text) cells.push(cell(c, 0, 0));
  const decomposed = decompose(cells, form === "NFKC" || form === "NFKD");
  const out = form === "NFD" || form === "NFKD" ? decomposed : composeAll(decomposed);
  return out.map((x) => x.c).join("");
}

/** Lower-case, with the Greek final sigma written the same way everywhere. */
function lowerCells(text, apply) {
  const out = [];
  for (let x of text) {
    if (isUpper(x.c)) x = flagged(x, UPPER);
    if (apply) {
      for (const l of x.c.toLowerCase()) out.push(withChar(x, l === "ς" ? "σ" : l));
    } else out.push(x);
  }
  return out;
}

function isSmallCap(c) {
  const code = cp(c);
  return (
    (code >= 0x1d00 && code <= 0x1d2b) ||
    [0x262, 0x26a, 0x274, 0x280, 0x28f, 0x299, 0x29c, 0x29f, 0xa730, 0xa731, 0xa7af].includes(code)
  );
}

function latinLookalikes(text) {
  const table = latinLetter();
  for (const x of text) {
    const c = x.c;
    if (cp(c) >= 0x250 && scriptOf(c) === "Latin" && table.has(c)) {
      x.c = table.get(c);
      x.flags |= isSmallCap(c) ? SMALL_CAP : ODD_LATIN;
    }
  }
}

const isOverlay = (c) => cp(c) >= 0x334 && cp(c) <= 0x338;

/** Mark the letters that carry an overlay or a stack of three or more marks. */
function markStacks(text) {
  let base = null;
  let stack = 0;
  const hits = [];
  text.forEach((x, i) => {
    for (const c of x.c.normalize("NFD")) {
      if (isNonspacingOrEnclosing(c)) {
        stack++;
        if (base !== null) {
          if (isOverlay(c)) hits.push([base, OVERLAY]);
          else if (stack >= 3) hits.push([base, STACK]);
        }
      } else {
        base = i;
        stack = 0;
      }
    }
  });
  for (const [i, flag] of hits) text[i].flags |= flag;
}

/** Drop marks on Latin letters; a dropped mark's place goes to the character before it. */
function stripAccents(text, overlays) {
  const out = [];
  let base = null; // [letter, index in out]
  let stack = 0;
  for (const x of decompose(text, false)) {
    const c = x.c;
    if (isNonspacingOrEnclosing(c)) {
      stack++;
      if (base !== null) {
        if (isOverlay(c)) out[base[1]].flags |= OVERLAY;
        else if (stack >= 3) out[base[1]].flags |= STACK;
      }
      const sc = base === null ? "Unknown" : scriptOf(base[0]);
      if (isEnclosing(c) || (overlays && isOverlay(c)) || sc === "Latin" || sc === "Common" || sc === "Unknown") {
        if (out.length) cover(out[out.length - 1], x);
        continue;
      }
    } else {
      base = [c, out.length];
      stack = 0;
    }
    out.push({ ...x });
  }
  return composeAll(decompose(out, false));
}

// --- step 3: spaced-out letters --------------------------------------------

function joinSame(text) {
  const chars = charsOf(text);
  const out = [];
  let i = 0;
  while (i < text.length) {
    const run = spacedRun(chars, i);
    if (run === null) {
      out.push(text[i]);
      i++;
      continue;
    }
    const [end, step] = run;
    const letters = [];
    for (let k = i; k < end; k += step) letters.push(text[k]);
    if (letters.filter((x) => isAlpha(x.c)).length >= 2) for (const x of letters) out.push(flagged(x, SPACED));
    else for (let k = i; k < end; k++) out.push(text[k]);
    i = end;
  }
  return out;
}

const SPLIT_EXTRA = new Set(["‐", "‑", "‒", "–", "—", "―", "‧", "∙", "⋅"]);
export const isSplitSeparator = (c) => isSeparator(c) || isSpace(c) || SPLIT_EXTRA.has(c);
export const isLineBreak = (c) => ["\n", "\r", "\v", "\f", "\x85", " ", " "].includes(c);

function gapOf(separators) {
  const gap = { space: false, punctuation: false, width: 0 };
  for (const c of separators) {
    if (isSpace(c)) {
      gap.space = true;
      gap.width += isLineBreak(c) ? 100 : 1;
    } else gap.punctuation = true;
  }
  return gap;
}

const isOperator = (c) => ["*", "+", "/", "|", "\\", "~"].includes(c);
const isApostrophe = (c) => c === "'" || c === "’" || c === "ʼ";

const VOWEL_LIKE = new Set([..."aeiouy0134аеёиоуыэюяіїєўαεηιουωάέήίόύώ"]);
const isVowelLike = (c) => VOWEL_LIKE.has(lowerOne(c));
const hasVowels = (script) => script === "Latin" || script === "Greek" || script === "Cyrillic";

/** What the wider rule knows about a run of single letters. */
export function splitWord(singles) {
  const len = singles.length;
  const letters = singles.filter((s) => isAlpha(s.c)).length;
  let alphabet = len >= 2;
  let repeated = len >= 2;
  for (let k = 0; k + 1 < len; k++) {
    const a = singles[k];
    const b = singles[k + 1];
    if (!(isAlpha(a.c) && cp(b.c) === cp(a.c) + 1)) alphabet = false;
    if (a.c !== b.c) repeated = false;
  }
  const firstLetter = singles.find((s) => isAlpha(s.c));
  const firstScript = firstLetter ? scriptOf(firstLetter.c) : "Unknown";
  const noVowel = hasVowels(firstScript) && !singles.some((s) => isVowelLike(s.c));
  const upper = letters > 0 && singles.filter((s) => isAlpha(s.c)).every((s) => (s.flags & UPPER) !== 0);
  return { len, letters, alphabet, repeated, noVowel, upper };
}

export const isWord = (w) =>
  w.len >= 4 && w.letters >= 2 && w.letters * 2 >= w.len && !w.alphabet && !w.repeated && !w.noVowel;

export const isAbbreviation = (w, dotted, dotAfter) => w.len <= 4 && (dotAfter || w.upper) && dotted.every(Boolean);

const sameChars = (a, b) => a.length === b.length && a.every((c, k) => c === b[k]);

/** The wider rule: any mix of separators, but not lists, initials or abbreviations. */
function joinSplit(text) {
  const chars = charsOf(text);
  const n = chars.length;
  const alnumAt = (k) => k >= 0 && k < n && isAlnum(chars[k]);
  const free = (k) => !(k >= 0 && k < n && (isAlnum(chars[k]) || isApostrophe(chars[k])));
  const singleAt = (k) => alnumAt(k) && free(k - 1) && free(k + 1);
  const out = [];
  let i = 0;
  while (i < n) {
    if (!singleAt(i)) {
      out.push(text[i]);
      i++;
      continue;
    }
    const singles = [i];
    let kind = null;
    let end = i + 1;
    let changedKind = false;
    let firstGap = [];
    let expression = false;
    for (;;) {
      let gapLen = 0;
      while (gapLen < 4 && end + gapLen < n && isSplitSeparator(chars[end + gapLen])) gapLen++;
      const next = end + gapLen;
      if (gapLen < 1 || gapLen > 3 || !singleAt(next)) break;
      const gapChars = chars.slice(end, next);
      const gap = gapOf(gapChars);
      if (kind === null) {
        kind = gap;
        firstGap = gapChars;
      } else {
        expression ||= !sameChars(gapChars, firstGap) && [...gapChars, ...firstGap].some(isOperator);
        if (gap.space !== kind.space || gap.punctuation !== kind.punctuation || gap.width > kind.width) {
          changedKind = true;
          break;
        }
      }
      singles.push(next);
      end = next + 1;
    }
    const word = splitWord(singles.map((k) => text[k]));
    const gaps = [];
    for (let k = 0; k + 1 < singles.length; k++) {
      const gap = chars.slice(singles[k] + 1, singles[k + 1]);
      gaps.push(gap[0] === "." && gap.slice(1).every((c) => c === " ") && gap.length <= 2);
    }
    const dotAfter = chars[end] === ".";
    if (isWord(word) && !expression && !isAbbreviation(word, gaps, dotAfter)) {
      for (const k of singles) out.push(flagged(text[k], SPACED));
      i = end;
    } else if (changedKind && singles.length <= 3) {
      const last = singles[singles.length - 1];
      for (let k = i; k < last; k++) out.push(text[k]);
      i = last;
    } else {
      for (let k = i; k < end; k++) out.push(text[k]);
      i = end;
    }
  }
  return out;
}

// --- step 4: mixed alphabets inside one word -------------------------------

function foldMixed(text) {
  const chars = charsOf(text);
  let i = 0;
  while (i < chars.length) {
    if (!isAlnum(chars[i])) {
      i++;
      continue;
    }
    const start = i;
    while (i < chars.length && isAlnum(chars[i])) i++;
    const folded = [...foldWord(chars.slice(start, i).join(""))];
    for (let k = start; k < i; k++) {
      const c = folded[k - start];
      if (text[k].c !== c) {
        text[k].c = c;
        text[k].flags |= MIXED;
      }
    }
  }
}

// --- step 5: leetspeak -----------------------------------------------------

const NOT_LEET = new Set([
  "a11y", "a1c", "c3po", "d3js", "g11n", "h1b", "h1n1", "h1z1", "hba1c", "i18n", "k3s", "l10n", "log4j", "m1a1",
  "m4a", "m4v", "mp3s", "mp4s", "s3cmd", "s3fs", "sha1sum", "slf4j", "t1d", "v1alpha1", "v1beta1", "w3c",
  "w3schools", "x11vnc",
]);

const leetLetter = (c) => LEET.get(c) ?? null;
const isStandIn = (c) => LEET.has(c);
const isTellingStandIn = (c) => "0134@!€$".includes(c) && c.length === 1;

function isLinkLike(chunk) {
  const s = chunk.join("");
  const at = chunk.indexOf("@");
  return (
    s.includes("://") ||
    s.startsWith("www.") ||
    (chunk.includes("/") && chunk.includes(".")) ||
    (at >= 0 && chunk.slice(at).includes("."))
  );
}

function isCodeLike(chunk) {
  return chunk.some(
    (c, k) => "/\\=_#<>{}[]`".includes(c) && c.length === 1 || (c === "." && k + 1 < chunk.length && isAlnum(chunk[k + 1])),
  );
}

const isAsciiHex = (c) => /^[0-9A-Fa-f]$/.test(c);

function readToken(token, cells, linkLike, codeLike) {
  const none = { leet: false, strong: false };
  const letters = token.filter(isAlpha).length;
  if (linkLike || letters < 2 || !token.some(isStandIn)) return none;
  if (token.some((c) => isAlpha(c) && cp(c) >= 0x80)) return none;
  let digits = 0;
  for (const c of token) {
    if (isAsciiDigit(c)) {
      digits++;
      if (digits >= 3 || !isStandIn(c)) return none;
    } else {
      if (isAlnum(c) && !isAlpha(c)) return none;
      digits = 0;
    }
  }
  if ((token.length >= 6 && token.every(isAsciiHex)) || (token[0] === "0" && token[1] === "x")) return none;
  const upper = (x) => (x.flags & UPPER) !== 0;
  const letterCells = cells.filter((x) => isAlpha(x.c));
  const uppers = letterCells.filter(upper).length;
  const capitalized = uppers === 1 && cells.length > 0 && upper(cells[0]);
  if (uppers !== 0 && uppers !== letters && !capitalized) return none;
  const lowered = token.map(lowerOne);
  let a = 0;
  let b = lowered.length;
  while (a < b && LEET_SYMBOL_SET.has(lowered[a])) a++;
  while (b > a && LEET_SYMBOL_SET.has(lowered[b - 1])) b--;
  const name = lowered.slice(a, b).join("");
  if (NOT_LEET.has(name) || isEpisode(name)) return none;
  let inside = 0;
  let telling = false;
  let k = 0;
  while (k < token.length) {
    if (!isStandIn(token[k])) {
      k++;
      continue;
    }
    const start = k;
    while (k < token.length && isStandIn(token[k])) k++;
    const run = token.slice(start, k);
    const afterLetter = start > 0 && isAlpha(token[start - 1]);
    if (afterLetter && k < token.length && isAlpha(token[k])) {
      inside++;
      telling ||= run.some(isTellingStandIn);
    } else if (
      afterLetter &&
      k === token.length &&
      start >= 2 &&
      run.length >= 2 &&
      ["3", "0", "€"].includes(run[0]) &&
      run.every((c) => c === run[0]) &&
      token.slice(0, start).every(isAlpha)
    ) {
      telling = true;
    }
  }
  if (!telling) return none;
  const strong = inside >= 3 && token[0] !== "@" && !codeLike && readsLikeAWord(token);
  return { leet: true, strong };
}

function isEpisode(lowered) {
  if (!lowered.startsWith("s")) return false;
  const rest = lowered.slice(1);
  const e = rest.indexOf("e");
  if (e < 0) return false;
  const number = (s) => /^[0-9]+$/.test(s);
  return number(rest.slice(0, e)) && number(rest.slice(e + 1));
}

function readsLikeAWord(token) {
  let vowel = false;
  let consonants = 0;
  for (const c of token) {
    const letter = lowerOne(leetLetter(c) ?? c);
    if ("aeiouy".includes(letter) && letter.length === 1) {
      vowel = true;
      consonants = 0;
    } else if (/^[a-z]$/.test(letter)) {
      consonants++;
      if (consonants >= 5) return false;
    } else consonants = 0;
  }
  return vowel;
}

function unleetCells(text, everywhere) {
  const chars = charsOf(text);
  const readEverywhere = everywhere ? [...unleet(chars.join(""))] : [];
  let chunkStart = 0;
  while (chunkStart < chars.length) {
    let chunkEnd = chunkStart;
    while (chunkEnd < chars.length && !isSpace(chars[chunkEnd])) chunkEnd++;
    const chunk = chars.slice(chunkStart, chunkEnd);
    const linkLike = isLinkLike(chunk);
    const codeLike = isCodeLike(chunk);
    let i = chunkStart;
    while (i < chunkEnd) {
      if (!isLeetTokenChar(chars[i])) {
        i++;
        continue;
      }
      const start = i;
      while (i < chunkEnd && isLeetTokenChar(chars[i])) i++;
      const reading = readToken(chars.slice(start, i), text.slice(start, i), linkLike, codeLike);
      const strong = reading.strong ? LEET_STRONG : 0;
      const last = i - 1;
      for (let k = start; k <= last; k++) {
        const c = chars[k];
        let read;
        if (everywhere) read = readEverywhere[k];
        else if (!reading.leet || (LEET_SYMBOL_SET.has(c) && (k === start || k === last))) read = c;
        else read = leetLetter(c) ?? c;
        if (read !== c) {
          text[k].c = read;
          text[k].flags |= LEET_READ | strong;
        }
      }
    }
    chunkStart = chunkEnd + 1;
  }
}

// --- the pipeline ----------------------------------------------------------

function collapseSpaces(text) {
  const out = [];
  let pending = null;
  for (const x of text) {
    if (isSpace(x.c)) {
      if (pending !== null) absorb(pending, x);
      else pending = withChar(x, " ");
    } else {
      if (pending !== null) {
        if (out.length) out.push(pending);
        pending = null;
      }
      out.push(x);
    }
  }
  return out;
}

/** Unmask `text`, keeping track of where every character came from. */
export function trace(text, o) {
  const [visible, removed] = stripInvisible(text, o.tags);
  const plain = plainLetters(visible, o.emojiLetters);
  let cells = lowerCells(plain, o.lower);
  latinLookalikes(cells);
  if (o.accents) cells = stripAccents(cells, o.strikeThrough);
  else markStacks(cells);
  cells = o.splitLetters ? joinSplit(cells) : joinSame(cells);
  if (o.lower) foldMixed(cells);
  if (o.leet || o.leetInContext) unleetCells(cells, o.leet);
  return { cells: collapseSpaces(cells), removed };
}
