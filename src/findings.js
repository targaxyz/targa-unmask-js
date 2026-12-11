// Findings: each disguised word, where it is, how sure we are and why. A port
// of findings.rs in the Rust crate, with the same labels, values,
// confidences, reason codes and wording.

import { confidenceRank, finding, spans } from "targa-finding";

import { isAlnum, isAlpha, isIgnorable, isMark, isSpace, lowerOne, scriptOf } from "./chars.js";
import {
  ENCLOSED,
  FONT,
  isAbbreviation,
  isLineBreak,
  isSplitSeparator,
  isWord,
  LEET_READ,
  LEET_STRONG,
  MIXED,
  ODD_LATIN,
  OVERLAY,
  SMALL_CAP,
  SPACED,
  splitWord,
  STACK,
  STYLED,
  TAG,
  trace,
  TRICK_FLAGS,
  UPPER,
  WIDE,
} from "./mapped.js";

const cp = (ch) => ch.codePointAt(0);
const LOW = "low";
const MEDIUM = "medium";
const HIGH = "high";
const rankOf = confidenceRank;

const LABELS = ["tags", "invisible", "styled", "spaced", "mixed_script", "leet"];
const rank = (label) => {
  const k = LABELS.indexOf(label);
  return k < 0 ? Infinity : k;
};

// --- naming characters -----------------------------------------------------

const NAMES = new Map([
  [0x20, "space"], [0x09, "tab"], [0xa0, "no-break space"], [0xad, "soft hyphen"],
  [0x34f, "combining grapheme joiner"], [0x61c, "Arabic letter mark"],
  [0x115f, "Hangul filler"], [0x1160, "Hangul filler"], [0x3164, "Hangul filler"], [0xffa0, "Hangul filler"],
  [0x180e, "Mongolian vowel separator"], [0x200b, "zero-width space"], [0x200c, "zero-width non-joiner"],
  [0x200d, "zero-width joiner"], [0x200e, "left-to-right mark"], [0x200f, "right-to-left mark"],
  [0x202a, "left-to-right embedding"], [0x202b, "right-to-left embedding"],
  [0x202c, "pop directional formatting"], [0x202d, "left-to-right override"],
  [0x202e, "right-to-left override"], [0x2060, "word joiner"], [0x2066, "left-to-right isolate"],
  [0x2067, "right-to-left isolate"], [0x2068, "first strong isolate"], [0x2069, "pop directional isolate"],
  [0xfeff, "zero-width no-break space"],
]);

function nameOf(c) {
  const code = cp(c);
  const name = NAMES.get(code);
  if (name !== undefined) return name;
  if (code >= 0x2061 && code <= 0x2064) return "invisible operator";
  if (code >= 0xe0000 && code <= 0xe007f) return "tag character";
  if (isLineBreak(c)) return "line break";
  if (isSpace(c)) return "space";
  if (isIgnorable(c)) return "invisible character";
  return null;
}

const hex = (c) => cp(c).toString(16).toUpperCase().padStart(4, "0");

/** "а (U+0430)", "zero-width space (U+200B)". */
function show(c) {
  return `${nameOf(c) ?? c} (U+${hex(c)})`;
}

/** The first three different characters by name, then how many more. */
function showAll(chars) {
  const seen = [];
  let more = 0;
  for (const c of chars) {
    if (seen.includes(c)) continue;
    if (seen.length < 3) seen.push(c);
    else more++;
  }
  let out = seen.map(show).join(", ");
  if (more > 0) out += ` and ${more} more`;
  return out;
}

const SCRIPT_NAMES = new Set(["Latin", "Greek", "Cyrillic", "Armenian", "Cherokee", "Lisu"]);
const scriptName = (script) => (SCRIPT_NAMES.has(script) ? script : "another alphabet");

/** The character of the original text a cell stands for (the first, when several). */
function original(text, x) {
  if (x.end <= x.start) return x.c;
  return String.fromCodePoint(text.codePointAt(x.start));
}

function rangeOf(cells) {
  let start = Infinity;
  let end = -Infinity;
  for (const x of cells) {
    start = Math.min(start, x.start);
    end = Math.max(end, x.end);
  }
  if (start === Infinity) return [0, 0];
  return [start, Math.max(end, start)];
}

// --- invisible characters --------------------------------------------------

const WORDS = "words";
const UNBROKEN = "unbroken";
const OTHER = "other";
const WORD_SCRIPTS = new Set(["Latin", "Greek", "Cyrillic", "Armenian", "Hebrew", "Georgian", "Cherokee", "Lisu"]);
const UNBROKEN_SCRIPTS = new Set(["Thai", "Lao", "Tibetan", "Myanmar", "Khmer", "Hiragana", "Katakana", "Bopomofo", "Han"]);

function spacing(c) {
  if (/^[A-Za-z0-9]$/.test(c)) return WORDS;
  const sc = scriptOf(c);
  if (WORD_SCRIPTS.has(sc)) return WORDS;
  if (UNBROKEN_SCRIPTS.has(sc)) return UNBROKEN;
  return OTHER;
}

const SOFT_HYPHEN = "­";
const isOverride = (c) => c === "‭" || c === "‮";
const isBidiFormatting = (c) => {
  const code = cp(c);
  return (
    code === 0x61c || code === 0x200e || code === 0x200f || (code >= 0x202a && code <= 0x202c) || (code >= 0x2066 && code <= 0x2069)
  );
};

/**
 * The first index in `list` where `pred` is false, by the same binary search
 * as Rust's `partition_point`, so the answer is the same even where `pred`
 * does not hold for exactly a prefix (marks put in canonical order).
 */
function partitionPoint(list, pred) {
  let size = list.length;
  if (size === 0) return 0;
  let base = 0;
  while (size > 1) {
    const half = size >>> 1;
    const mid = base + half;
    if (pred(list[mid])) base = mid;
    size -= half;
  }
  return base + (pred(list[base]) ? 1 : 0);
}

const maxOf = (a, b) => (a === null || rankOf(b) > rankOf(a) ? b : a);

function invisibleInside(word, inside, out) {
  const letters = word.filter((x) => isAlpha(x.c)).length;
  const hyphens = inside.filter((r) => r.c === SOFT_HYPHEN).length;
  if (hyphens > 0) {
    out.push({
      label: "invisible",
      confidence: hyphens * 3 >= letters ? HIGH : LOW,
      code: "soft_hyphen",
      detail: `${hyphens} soft hyphen (U+00AD) inside a word of ${letters} letters`,
    });
  }
  let confidence = null;
  const named = [];
  for (const removed of inside) {
    if (removed.c === SOFT_HYPHEN) continue;
    const after = partitionPoint(word, (x) => x.start < removed.at);
    let left = null;
    for (let k = after - 1, n = 0; k >= 0 && n < 8; k--, n++) {
      if (!isMark(word[k].c)) {
        left = word[k].c;
        break;
      }
    }
    let right = null;
    for (let k = after, n = 0; k < word.length && n < 8; k++, n++) {
      if (!isMark(word[k].c)) {
        right = word[k].c;
        break;
      }
    }
    if (left === null && right === null) left = right = "́";
    else if (left === null) left = right;
    else if (right === null) right = left;
    if (isBidiFormatting(removed.c) && !(isAlpha(left) && isAlpha(right) && scriptOf(left) === scriptOf(right))) continue;
    named.push(removed.c);
    const l = spacing(left);
    const r = spacing(right);
    const here = l === WORDS && r === WORDS ? HIGH : l === UNBROKEN || r === UNBROKEN ? LOW : MEDIUM;
    confidence = maxOf(confidence, here);
  }
  if (confidence !== null) {
    out.push({
      label: "invisible",
      confidence,
      code: "invisible_inside_word",
      detail: `${showAll(named)} inside a word`,
    });
  }
}

function invisibleAlone(removed, used, out, at) {
  let i = 0;
  while (i < removed.length) {
    if (used[i]) {
      i++;
      continue;
    }
    const start = i;
    let end = removed[i].at + removed[i].c.length;
    i++;
    while (i < removed.length && !used[i] && removed[i].at === end) {
      end += removed[i].c.length;
      i++;
    }
    const run = removed.slice(start, i);
    const told = (r) => !(isBidiFormatting(r.c) || (r.c === "﻿" && r.at === 0));
    const count = run.filter(told).length;
    if (count === 0) continue;
    const chars = showAll(run.filter(told).map((r) => r.c));
    let why;
    if (run.some((r) => isOverride(r.c))) {
      why = { label: "invisible", confidence: MEDIUM, code: "bidi_override", detail: `${chars} reverses the order the text is shown in` };
    } else if (count >= 4) {
      why = { label: "invisible", confidence: MEDIUM, code: "invisible_run", detail: `${count} invisible characters in a row: ${chars}` };
    } else {
      why = { label: "invisible", confidence: LOW, code: "invisible_character", detail: `${chars} between words` };
    }
    out.push(finish("", at(run[0].at, end), [why]));
  }
}

// --- styled letters --------------------------------------------------------

const KINDS = [
  [WIDE, "fullwidth_letters", "fullwidth", 3],
  [FONT, "styled_letters", "styled", 3],
  [ENCLOSED, "enclosed_letters", "enclosed", 3],
  [SMALL_CAP, "small_capitals", "small capital", 3],
  [ODD_LATIN, "lookalike_latin_letters", "phonetic", Infinity],
  [OVERLAY, "strike_through", "struck-through", 3],
  [STACK, "stacked_marks", "mark-stacked", 2],
];

function styled(text, word, cjk, out) {
  const counted = (flags) => {
    let count = 0;
    let last = null;
    for (const x of word) {
      if ((x.flags & flags) !== 0 && isAlpha(x.c) && last !== x.start) {
        count++;
        last = x.start;
      }
    }
    return count;
  };
  const fancy = counted(FONT | ENCLOSED | SMALL_CAP) + (cjk ? 0 : counted(WIDE));
  for (const [flag, code, name, enough] of KINDS) {
    if (!word.some((x) => (x.flags & flag) !== 0)) continue;
    let sure;
    if (flag === OVERLAY || flag === STACK) sure = counted(flag) >= enough;
    else if (flag === WIDE && cjk) sure = false;
    else if (flag === ODD_LATIN) sure = false;
    else sure = fancy >= enough;
    let detail;
    if (flag === OVERLAY) detail = "letters with a strike-through or other overlay mark";
    else if (flag === STACK) detail = "letters under a stack of three or more marks";
    else {
      const chars = word.filter((x) => (x.flags & flag) !== 0).map((x) => original(text, x));
      detail = `${name} ${showAll(chars)} for plain letters`;
    }
    out.push({ label: "styled", confidence: sure ? MEDIUM : LOW, code, detail });
  }
}

// --- spaced-out letters ----------------------------------------------------

const ONE_LETTER_WORDS = new Set([..."aeiouyабвжзийкосуяіηοή"]);
const PUNCTUATION_DELIBERATE = new Set(["_", "*", "·", "•", "‧", "∙", "⋅"]);

function spaced(text, word, out) {
  const singles = word.filter((x) => (x.flags & SPACED) !== 0);
  const split = splitWord(singles);
  if (split.len < 2) return;
  const separators = [];
  let allSpace = true;
  let allHyphen = true;
  const dotted = [];
  for (let k = 0; k + 1 < singles.length; k++) {
    const a = singles[k];
    const b = singles[k + 1];
    const between = a.end <= b.start ? text.slice(a.end, b.start) : "";
    const gap = [...between].filter(isSplitSeparator);
    allSpace &&= gap.every(isSpace);
    allHyphen &&= gap.length === 1 && gap[0] === "-";
    dotted.push(gap[0] === "." && gap.length <= 2 && gap.slice(1).every((c) => c === " "));
    for (let c of gap) {
      if (isLineBreak(c)) c = "\n";
      if (separators.length < 8 && !separators.includes(c)) separators.push(c);
    }
  }
  const punctuation = separators.filter((c) => !isSpace(c));
  const allDotted = dotted.every(Boolean);
  const last = singles[singles.length - 1];
  const dotAfter = text.startsWith(".", last.end);
  const firstLetter = singles.find((x) => isAlpha(x.c));
  const firstScript = firstLetter ? scriptOf(firstLetter.c) : "Common";
  const notes = singles.every((x) => {
    const l = lowerOne(x.c);
    return l.length === 1 && l >= "a" && l <= "g";
  });
  const ordinary =
    split.len <= 3 ||
    !isWord(split) ||
    isAbbreviation(split, dotted, dotAfter) ||
    (allSpace && singles.every((x) => ONE_LETTER_WORDS.has(lowerOne(x.c)))) ||
    (allSpace && firstScript === "Hangul") ||
    (split.upper && !allSpace && split.len <= 5) ||
    (split.upper && (allHyphen || allDotted)) ||
    (split.upper && allSpace && (split.len <= 4 || notes));
  const deliberate =
    punctuation.some((c) => PUNCTUATION_DELIBERATE.has(c)) ||
    punctuation.length >= 2 ||
    ((allDotted || allHyphen) && !split.upper && split.len >= 5);
  out.push({
    label: "spaced",
    confidence: ordinary ? LOW : deliberate ? HIGH : MEDIUM,
    code: "spaced_letters",
    detail: `${split.len} single characters separated by ${showAll(separators)}`,
  });
}

// --- mixed alphabets -------------------------------------------------------

const ENDINGS = new Set([
  "а", "у", "е", "ы", "и", "я", "ю", "і", "ом", "ов", "ам", "ах", "ой", "ем", "ка", "ки", "ку", "ке", "ів", "ами",
]);

function isNameWithEnding(text, word) {
  const originals = word.map((x) => original(text, x));
  const split = originals.findIndex((c) => scriptOf(c) === "Cyrillic");
  if (split < 0) return false;
  const name = originals.slice(0, split);
  const endingCells = word.slice(split);
  const ending = originals.slice(split).map(lowerOne).join("");
  return (
    name.length >= 3 &&
    name.every((c) => isAlpha(c) && scriptOf(c) === "Latin") &&
    (word[0].flags & UPPER) !== 0 &&
    endingCells.every((x) => (x.flags & UPPER) === 0) &&
    ENDINGS.has(ending)
  );
}

function mixed(text, word, out) {
  const folded = [];
  word.forEach((x, k) => {
    if ((x.flags & MIXED) !== 0) folded.push(k);
  });
  if (folded.length === 0) return;
  const first = folded[0];
  const firstCell = word[first];
  const count = folded.length;
  const into = scriptOf(firstCell.c);
  const from = scriptOf(lowerOne(original(text, firstCell)));
  const symbol =
    count === 1 &&
    from === "Greek" &&
    into === "Latin" &&
    (word.slice(0, first).every((x) => !isAlpha(x.c)) || word.slice(first + 1).every((x) => !isAlpha(x.c)));
  const ordinary = symbol || (into === "Latin" && isNameWithEnding(text, word));
  const chars = folded.map((k) => original(text, word[k]));
  out.push({
    label: "mixed_script",
    confidence: ordinary ? LOW : HIGH,
    code: "mixed_scripts",
    detail: `${scriptName(from)} ${showAll(chars)} inside a ${scriptName(into)} word`,
  });
}

// --- leetspeak -------------------------------------------------------------

function leet(text, word, out) {
  const read = word.filter((x) => (x.flags & LEET_READ) !== 0);
  if (read.length === 0) return;
  const strong = read.some((x) => (x.flags & LEET_STRONG) !== 0);
  const pairs = [];
  let more = 0;
  for (const x of read) {
    const pair = `${show(original(text, x))} read as ${x.c}`;
    if (pairs.includes(pair)) continue;
    if (pairs.length < 3) pairs.push(pair);
    else more++;
  }
  let detail = pairs.join(", ");
  if (more > 0) detail += ` and ${more} more`;
  out.push({ label: "leet", confidence: strong ? MEDIUM : LOW, code: "leetspeak", detail });
}

// --- putting it together ---------------------------------------------------

function finish(value, span, reasons) {
  reasons.sort((a, b) => rankOf(b.confidence) - rankOf(a.confidence) || rank(a.label) - rank(b.label));
  const label = reasons.length ? reasons[0].label : "invisible";
  let confidence = reasons.length ? reasons[0].confidence : LOW;
  if (reasons.some((why) => rankOf(why.confidence) >= rankOf(MEDIUM) && why.label !== label)) confidence = HIGH;
  return finding("disguise", label, value, {
    span,
    confidence,
    reasons: reasons.map((why) => ({ code: why.code, detail: why.detail })),
  });
}

function tagsFinding(run, at) {
  const value = run.map((x) => x.c).join("");
  let count = 0;
  let last = null;
  for (const x of run) {
    if (last !== x.start) {
      count++;
      last = x.start;
    }
  }
  const why = {
    label: "tags",
    confidence: HIGH,
    code: "tag_characters",
    detail: `${count} invisible tag characters (U+E0020 to U+E007E) spell out hidden text`,
  };
  return finish(value.trim(), at(...rangeOf(run)), [why]);
}

const CJK = new Set(["Han", "Hiragana", "Katakana", "Bopomofo", "Hangul"]);

export function findCells(text, options) {
  const { cells, removed } = trace(text, options);
  const sp = spans(text);
  const at = (start, end) => sp.span(start, end);
  const used = new Array(removed.length).fill(false);
  let cjk = null;
  const out = [];
  let i = 0;
  while (i < cells.length) {
    const start = i;
    if ((cells[i].flags & TAG) !== 0) {
      while (i < cells.length && (cells[i].flags & TAG) !== 0) i++;
      out.push(tagsFinding(cells.slice(start, i), at));
      continue;
    }
    if (!isAlnum(cells[i].c)) {
      i++;
      continue;
    }
    while (i < cells.length && (isAlnum(cells[i].c) || isMark(cells[i].c)) && (cells[i].flags & TAG) === 0) i++;
    const word = cells.slice(start, i);
    const [spanStart, spanEnd] = rangeOf(word);
    // Invisible characters strictly inside the word.
    const lo = partitionPoint(removed, (r) => r.at <= spanStart);
    const hi = Math.max(lo, partitionPoint(removed, (r) => r.at < spanEnd));
    let flags = 0;
    for (const x of word) flags |= x.flags;
    if ((flags & TRICK_FLAGS) === 0 && lo === hi) continue;
    const reasons = [];
    if (lo < hi) {
      used.fill(true, lo, hi);
      invisibleInside(word, removed.slice(lo, hi), reasons);
    }
    if ((flags & STYLED) !== 0) {
      if (cjk === null) {
        cjk = false;
        for (const c of text) {
          if (CJK.has(scriptOf(c))) {
            cjk = true;
            break;
          }
        }
      }
      styled(text, word, cjk, reasons);
    }
    if ((flags & SPACED) !== 0) spaced(text, word, reasons);
    if ((flags & MIXED) !== 0) mixed(text, word, reasons);
    if ((flags & LEET_READ) !== 0) leet(text, word, reasons);
    if (reasons.length === 0) continue;
    out.push(finish(word.map((x) => x.c).join(""), at(spanStart, spanEnd), reasons));
  }
  invisibleAlone(removed, used, out, at);
  out.sort((a, b) => a.span.start - b.span.start || a.span.end - b.span.end);
  return out;
}
