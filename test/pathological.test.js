// Inputs built to make a careless implementation slow or make it throw: long
// runs of separators, combining marks, invisible characters, half-finished
// matches, lone surrogates. Each must be handled in time linear in its length.
// The same inputs as tests/pathological.rs in the Rust crate.

import assert from "node:assert/strict";
import { test } from "node:test";
import { slice } from "targa-finding";

import { THOROUGH, contains, findings, findingsWith, tricks, unmask, unmaskMapped } from "targa-unmask";

/** Characters per input. A quadratic step would need about 10^10 operations. */
const N = 100_000;
/** Far more than a linear pass needs, far less than a quadratic one would take. */
const BUDGET_MS = 20_000;

const WORDS = [
  "free",
  "free bitcoin",
  "a a a a a a a a a a a a a a a a",
  "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaab",
  "a b a b a b a b a b a b a b a b c",
  "s $ s $ s $ s $ s $ s $ s $ s $ x",
];

const cycle = (unit) => {
  const chars = [...unit];
  const out = [];
  for (let k = 0; k < N; k++) out.push(chars[k % chars.length]);
  return out.join("");
};

const INPUTS = [
  ["spaces", " ".repeat(N)],
  ["separators", cycle(".-_*·•|/\\~+ ")],
  ["separators after a letter", `a${"-".repeat(N)}b`],
  ["spaced letters", cycle("a b ")],
  ["spaced letters, long separators", cycle("a - b - ")],
  ["spaced letters, changing separators", cycle("a.b-c d_e*")],
  ["spaced digits", cycle("1 2 ")],
  ["spaced run that ends inside a word", `${cycle("a ")}bc`],
  ["letters", "a".repeat(N)],
  ["almost the word", cycle("fre ")],
  ["stand-ins", cycle("$5s ")],
  ["stand-ins and gaps", cycle("s$ $s ")],
  ["combining marks", "́".repeat(N)],
  ["marks on one letter", `a${"́".repeat(N)}`],
  ["marks out of order", cycle("̴̖́⃝")],
  ["marks on a Greek letter", `α${cycle("̖́")}`],
  ["zalgo", cycle("á̴̖")],
  ["zero-width spaces", "​".repeat(N)],
  ["joiners", "‍".repeat(N)],
  ["joiners after a letter", `a${cycle("‌‍")}`],
  ["joiners and marks", `م${cycle("‌َ‍")}`],
  ["emoji joiners", cycle("👨‍")],
  ["variation selectors", cycle("❤️\u{E0101}")],
  ["bidi controls", cycle("‮‭⁦⁩")],
  ["braille blanks", "⠀".repeat(N)],
  ["regional indicators", "🇫".repeat(N)],
  ["enclosed letters", cycle("🅵⒡ⓕ🄵")],
  ["fullwidth", cycle("ｆｒｅｅ　")],
  ["ligatures that expand", "ﷺ".repeat(N / 10)],
  ["mixed alphabets", cycle("aаαaа")],
  ["mixed alphabets, short words", cycle("aа ")],
  ["leet", cycle("a1")],
  ["leet symbols", cycle("@$!|€")],
  ["sigmas", cycle("Σς'")],
  ["tag characters", cycle("\u{E0066}\u{E0072}\u{E0065}\u{E0065}")],
  ["tag characters and letters", cycle("a\u{E0066}")],
  ["flag tags", cycle("\u{1F3F4}\u{E0067}\u{E0062}\u{E007F}")],
  ["cancel tags", "\u{E007F}".repeat(N)],
  ["squared words", "🆓".repeat(N / 4)],
  ["lone regional indicators", cycle("🇫 ")],
  ["split letters, mixed separators", cycle("a.b-c_d·")],
  ["split letters, one per line", cycle("a\nb\r\n")],
  ["split letters, every gap of another kind", cycle("a b.c d-e ")],
  ["split letters, growing gaps", cycle("a b  c   d    ")],
  ["split letters and apostrophes", cycle("a'b c ")],
  ["the alphabet, spaced", cycle("a b c d e f g h i j k l m n o p q r s t u v w x y z ")],
  ["one letter, spaced", cycle("x x ")],
  ["dotted letters", cycle("a.s.a.p. U.S.A. ")],
  ["operators", cycle("a*x+b*y ")],
  ["leet in context", cycle("b1tc0in fr33 mp3 v1.2.3 ")],
  ["one long leet word", cycle("a1b0")],
  ["one long link", `https://${cycle("a1/b0.")}`],
  ["soft hyphens in a word", cycle("ab­")],
  ["zero-width spaces in a word", cycle("a​")],
  ["invisible characters between words", cycle(" ​⁠")],
  ["struck-through Cyrillic", cycle("б̶")],
  ["marks on a Thai letter", `ก${cycle("ุ็")}`],
  ["marks and zero-width spaces on a Thai letter", `ก${cycle("ุ​")}ก`],
  ["marks and zero-width spaces on a Latin letter", `a${cycle("́​")}b`],
  ["mixed words", cycle("frее ")],
  ["a Latin name with endings", cycle("Zoomе ")],
  ["dotted capital i", "İ".repeat(N)],
  ["hangul", cycle("한각")],
  ["everything", cycle("Ｆ R 3 3​  b і t c o i n 🅵̶ f.r.e.e ")],
  // JavaScript strings can hold what Rust strings cannot.
  ["lone surrogates", cycle("a\uD800b\uDFFF ")],
  ["lone surrogates and marks", cycle("\uD83D́​")],
];

const ALL = [
  {},
  { leet: true },
  { accents: false },
  { lower: false },
  THOROUGH,
  { ...THOROUGH, leet: true, accents: false, lower: false },
];

const onText = (text, span) => span !== null && slice(text, span) !== null;

for (const [name, text] of INPUTS) {
  test(`linear time: ${name}`, () => {
    const start = performance.now();
    for (const options of ALL) {
      const plain = unmask(text, options);
      const mapped = unmaskMapped(text, options);
      assert.equal(mapped.text, plain);
      assert.ok(onText(text, mapped.originalSpan(0, plain.length)));
      mapped.originalSpan(plain.length >> 1, plain.length);
    }
    findingsWith(text, ALL[0]);
    for (const f of findings(text)) assert.ok(onText(text, f.span));
    tricks(text);
    contains(text, WORDS);
    const took = performance.now() - start;
    assert.ok(took < BUDGET_MS, `${name}: ${took.toFixed(0)} ms`);
  });
}

test("linear time: many findings, and the span of every word", () => {
  const unit = "fr​ee b1tc0in1n frеe f_r_e_e ｆｒｅｅ \u{E0066}\u{E0072} ​ ";
  const count = Math.floor(N / [...unit].length);
  const text = unit.repeat(count);
  const start = performance.now();
  assert.ok(findings(text).length >= 7 * count);
  const mapped = unmaskMapped(text, THOROUGH);
  let at = 0;
  for (const word of mapped.text.split(" ")) {
    assert.ok(onText(text, mapped.originalSpan(at, at + word.length)));
    at += word.length + 1;
  }
  assert.ok(performance.now() - start < BUDGET_MS);
});

test("every character alone and between two letters", () => {
  const chars = [];
  for (let c = 0; c <= 0x10ffff; c++) {
    // Every code point of the BMP, lone surrogates included; a sample above it.
    if (c > 0xffff && c % 7 !== 0 && !(c >= 0x1f000 && c <= 0x1faff) && !(c >= 0xe0000 && c <= 0xe01ef)) continue;
    chars.push(String.fromCodePoint(c));
  }
  for (const c of chars) {
    for (const text of [c, `a${c}b`]) {
      const mapped = unmaskMapped(text, { leet: true });
      assert.equal(mapped.text, unmask(text, { leet: true }));
      assert.ok(onText(text, mapped.originalSpan(0, mapped.text.length)));
      unmask(text, THOROUGH);
      for (const f of findings(text)) assert.ok(onText(text, f.span));
    }
  }
  const all = chars.join("");
  assert.equal(unmaskMapped(all, { leet: true }).text, unmask(all, { leet: true }));
  unmaskMapped(all, THOROUGH);
  findings(all);
  tricks(all);
  contains(all, [all.slice(0, 1000), "free"]);
});
