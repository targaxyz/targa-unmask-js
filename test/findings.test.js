// findings, findingsWith, unmaskMapped and the options added in 0.2: the
// examples of the Rust crate's documentation and tests, and its two corpora.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { CONFIDENCES, slice } from "targa-finding";

import { THOROUGH, findings, findingsWith, unmask, unmaskMapped } from "targa-unmask";

const brief = (found) => found.map((f) => [f.label, f.value, f.confidence]);
const original = (text, m, needle) => {
  const at = m.text.indexOf(needle);
  assert.ok(at >= 0, `${needle} not in ${m.text}`);
  return slice(text, m.originalSpan(at, at + needle.length));
};

test("findings: what, where, how sure and why", () => {
  const text = "Сlaim your f-r-e-e b1tc01n5";
  const found = findings(text);
  assert.deepEqual(brief(found), [
    ["mixed_script", "claim", "high"],
    ["spaced", "free", "medium"],
    ["leet", "bitcoins", "low"],
  ]);
  assert.equal(found[0].kind, "disguise");
  assert.equal(slice(text, found[0].span), "Сlaim");
  assert.deepEqual(found[0].reasons, [{ code: "mixed_scripts", detail: "Cyrillic С (U+0421) inside a Latin word" }]);
  assert.equal(slice(text, found[1].span), "f-r-e-e");
  assert.deepEqual(findings("Café 🇺🇸 می‌خواهم J. R. R. Tolkien v1.2.3 $5 covid19"), []);
  assert.deepEqual(findings(""), []);
});

test("every label and reason code", () => {
  const cases = [
    ["fr​ee", "invisible", "invisible_inside_word", "free", "high"],
    ["f­r­e­e", "invisible", "soft_hyphen", "free", "high"],
    ["free​ ", "invisible", "invisible_character", "", "low"],
    ["a ‮b", "invisible", "bidi_override", "", "medium"],
    ["ｆｒｅｅ", "styled", "fullwidth_letters", "free", "medium"],
    ["🅵🆁🅴🅴", "styled", "enclosed_letters", "free", "medium"],
    ["pɑypɑl", "styled", "lookalike_latin_letters", "paypal", "low"],
    ["f_r_e_e", "spaced", "spaced_letters", "free", "high"],
    ["fr33", "leet", "leetspeak", "free", "low"],
    ["g1v34w4y", "leet", "leetspeak", "giveaway", "medium"],
    ["\u{E0066}\u{E0072}\u{E0065}\u{E0065}", "tags", "tag_characters", "free", "high"],
    ["б̶о̶н̶у̶с̶", "styled", "strike_through", "бонус", "medium"],
  ];
  for (const [text, label, code, value, confidence] of cases) {
    const found = findings(text);
    assert.equal(found.length, 1, text);
    const [f] = found;
    assert.deepEqual([f.label, f.reasons.map((r) => r.code), f.value, f.confidence], [label, [code], value, confidence], text);
  }
});

test("findingsWith follows the options", () => {
  let found = findingsWith("a b c and fr33", {});
  assert.deepEqual(brief(found), [["spaced", "abc", "low"]]);
  found = findingsWith("a b c and fr33", { ...THOROUGH, lower: false });
  assert.deepEqual(brief(found), [["leet", "free", "low"]]);
  assert.deepEqual(findingsWith("frеe", THOROUGH), findings("frеe"));
});

test("the new options, one by one", () => {
  assert.equal(unmask("f.r-e_e", {}), "f.r-e_e");
  assert.equal(unmask("f.r-e_e", { splitLetters: true }), "free");
  assert.equal(unmask("f\nr\ne\ne", { splitLetters: true }), "free");
  assert.equal(unmask("a b c", { splitLetters: true }), "a b c");
  assert.equal(unmask("J. R. R. Tolkien, U.S.A.", { splitLetters: true }), "j. r. r. tolkien, u.s.a.");
  assert.equal(unmask("hi\u{E0066}\u{E0072}\u{E0065}\u{E0065}", {}), "hi");
  assert.equal(unmask("hi\u{E0066}\u{E0072}\u{E0065}\u{E0065}", { tags: true }), "hi free");
  const england = "\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}";
  assert.equal(unmask(england, { tags: true }), "\u{1F3F4}");
  assert.equal(unmask("🆓 ❶ s❌x", {}), "🆓 ❶ s❌x");
  assert.equal(unmask("🆓 ❶ s❌x", { emojiLetters: true }), "free 1 sxx");
  assert.equal(unmask("🇫 🇷 🇪 🇪", { emojiLetters: true }), "free");
  assert.equal(unmask("🇺🇸🇬🇧", {}), "usgb");
  assert.equal(unmask("🇺🇸🇬🇧", { emojiLetters: true }), "🇺🇸🇬🇧");
  const msg = "fr33 b1tc0in, covid19 v1.2.3 at 5pm for $100";
  assert.equal(unmask(msg, { leet: true }), "free bitcoin, covidig vi.2.3 at spm for $100");
  assert.equal(unmask(msg, { leetInContext: true }), "free bitcoin, covid19 v1.2.3 at 5pm for $100");
  const struck = "б̶о̶н̶у̶с̶";
  assert.equal(unmask(struck, {}), struck);
  assert.equal(unmask(struck, { strikeThrough: true }), "бонус");
  const all = "f_r-e.e b1tc0in 🆓 on v1.2.3, a b c";
  assert.equal(unmask(all, {}), "f_r-e.e b1tc0in 🆓 on v1.2.3, abc");
  assert.equal(unmask(all, THOROUGH), "free bitcoin free on v1.2.3, a b c");
});

test("THOROUGH is what the profile tools use, and cannot be changed", () => {
  assert.deepEqual({ ...THOROUGH }, {
    leet: false,
    accents: true,
    lower: true,
    splitLetters: true,
    tags: true,
    emojiLetters: true,
    leetInContext: true,
    strikeThrough: true,
  });
  assert.ok(Object.isFrozen(THOROUGH));
  // Missing switches take their defaults.
  assert.equal(unmask("Fr33 Café", { leet: true }), unmask("Fr33 Café", { ...THOROUGH, leet: true, splitLetters: false, tags: false, emojiLetters: false, leetInContext: false, strikeThrough: false }));
});

test("unmaskMapped: same text as unmask, spans on the original", () => {
  const text = "DM me: b​і​t c o i n  ɢɪᴠᴇᴀᴡᴀʏ";
  const m = unmaskMapped(text);
  assert.equal(m.text, "dm me: bit coin giveaway");
  assert.equal(m.text, unmask(text));
  assert.equal(original(text, m, "giveaway"), "ɢɪᴠᴇᴀᴡᴀʏ");
  assert.ok(Object.isFrozen(m));
});

test("unmaskMapped: removed, expanded and combined characters", () => {
  let text = "pro​ﬁt is frеe";
  let m = unmaskMapped(text);
  assert.equal(m.text, "profit is free");
  assert.equal(slice(text, m.originalSpan(0, 6)), "pro​ﬁt");
  assert.equal(slice(text, m.originalSpan(3, 4)), "ﬁ");
  assert.equal(slice(text, m.originalSpan(10, 14)), "frеe");
  // Out-of-range input is cut to the text.
  assert.equal(slice(text, m.originalSpan(10, 999)), "frеe");
  assert.deepEqual([m.originalSpan(999, 999).start, m.originalSpan(999, 999).end], [text.length, text.length]);
  assert.equal(slice(text, m.originalSpan(-5, Infinity)), text);
  assert.equal(slice(text, m.originalSpan(NaN, 3)), "pro");

  text = "日本語 ｆｒｅｅ 😀 Ｍoney";
  m = unmaskMapped(text);
  assert.equal(m.text, "日本語 free 😀 money");
  assert.equal(original(text, m, "😀"), "😀");
  assert.equal(original(text, m, "money"), "Ｍoney");
  // Half of a surrogate pair counts the whole character.
  const at = m.text.indexOf("😀");
  assert.equal(slice(text, m.originalSpan(at, at + 1)), "😀");
  const whole = m.originalSpan(0, m.text.length);
  assert.deepEqual([whole.start, whole.end, whole.byteEnd], [0, text.length, new TextEncoder().encode(text).length]);

  text = "ﬁne ǆem ﷺ İ 🆓";
  m = unmaskMapped(text, THOROUGH);
  assert.equal(m.text, "fine dzem صلى الله عليه وسلم i free");
  assert.equal(original(text, m, "dz"), "ǆ");
  assert.equal(original(text, m, "الله"), "ﷺ");
  assert.equal(original(text, m, "re"), "🆓");

  text = "café αʹ 한";
  m = unmaskMapped(text, { accents: false });
  assert.equal(m.text, "café αʹ 한");
  assert.equal(original(text, m, "é"), "é");
  assert.equal(original(text, m, "한"), "한");
  m = unmaskMapped(text);
  assert.equal(original(text, m, "cafe"), "café");

  text = "hi\u{E0066}\u{E0072}\u{E0065}\u{E0065} there";
  m = unmaskMapped(text, THOROUGH);
  assert.equal(m.text, "hi free there");
  assert.equal(original(text, m, "free"), "\u{E0066}\u{E0072}\u{E0065}\u{E0065}");

  text = "  a \t\n b  ";
  m = unmaskMapped(text);
  assert.equal(slice(text, m.originalSpan(1, 2)), " \t\n ");
});

test("lone surrogates are kept and mapped", () => {
  const text = "fr\uD800ee \uDFFF f r e e";
  for (const options of [{}, THOROUGH]) {
    const m = unmaskMapped(text, options);
    assert.equal(m.text, unmask(text, options));
    assert.ok(slice(text, m.originalSpan(0, m.text.length)) !== null);
    for (const f of findings(text)) assert.ok(slice(text, f.span) !== null);
  }
});

// --- the corpora --------------------------------------------------------------

const corpus = (name) => JSON.parse(readFileSync(new URL(`./data/${name}`, import.meta.url), "utf8"));
const atLeastMedium = (f) => CONFIDENCES.indexOf(f.confidence) >= CONFIDENCES.indexOf("medium");

function checkShape(text, found) {
  const plain = unmask(text, THOROUGH);
  for (const f of found) {
    assert.equal(f.kind, "disguise");
    assert.ok(slice(text, f.span) !== null);
    assert.ok(plain.includes(f.value), `${f.value} not in ${plain}`);
    assert.ok(f.reasons.length > 0);
    for (const r of f.reasons) {
      assert.match(r.code, /^[a-z_]+$/);
      assert.ok(r.detail && !r.detail.includes("\n"));
    }
  }
}

test("ordinary lines raise no alarm", () => {
  const { lines } = corpus("innocent.json");
  assert.ok(lines.length >= 300);
  const alarms = [];
  for (const line of lines) {
    const found = findings(line);
    checkShape(line, found);
    if (found.some(atLeastMedium)) alarms.push(line);
  }
  assert.deepEqual(alarms, []);
});

test("disguised lines are caught", () => {
  const { rows } = corpus("disguised.json");
  assert.ok(rows.length >= 300);
  let caught = 0;
  let sure = 0;
  for (const row of rows) {
    const labels = [row.label, ...(row.also ?? [])];
    const found = findings(row.s);
    checkShape(row.s, found);
    const hits = found.filter((f) => f.value === row.value && labels.includes(f.label));
    if (hits.length) caught++;
    if (hits.some(atLeastMedium)) sure++;
  }
  const rate = (n) => (100 * n) / rows.length;
  // The Rust crate measures the same: 93.4% caught, 76.9% at medium or high.
  assert.ok(rate(caught) >= 92, `caught only ${rate(caught).toFixed(1)}%`);
  assert.ok(rate(sure) >= 75, `sure of only ${rate(sure).toFixed(1)}%`);
  console.log(`disguised: ${rows.length} rows, ${caught} caught (${rate(caught).toFixed(1)}%), ${sure} at medium or high (${rate(sure).toFixed(1)}%)`);
});
