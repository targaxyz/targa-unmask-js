// The Python package's tests, ported one for one.
import assert from "node:assert/strict";
import { test } from "node:test";

import { TRICKS, UNICODE_VERSION, contains, tricks, unmask } from "targa-unmask";

const ZWSP = "​";
const CYR_E = "е";
const set = (...xs) => new Set(xs);

test("unicode version", () => assert.match(UNICODE_VERSION, /^\d+\.\d+\.\d+$/));

test("styled letters", () => {
  for (const [masked, plain] of [
    ["Ｆｒｅｅ ＢＴＣ", "free btc"],
    ["𝐅𝐫𝐞𝐞 𝘽𝙏𝘾", "free btc"],
    ["ⓕⓡⓔⓔ", "free"],
    ["🅵🆁🅴🅴", "free"],
    ["🅕🅡🅔🅔", "free"],
    ["⒡⒭⒠⒠", "free"],
    ["🇫🇷🇪🇪", "free"],
    ["ᴄʟɪᴄᴋ ʜᴇʀᴇ", "click here"],
    ["ɡɑme", "game"],
  ]) {
    assert.equal(unmask(masked), plain, masked);
    assert.ok(tricks(masked).has("styled"), masked);
  }
});

test("single flag is kept", () => {
  assert.equal(unmask("Made in 🇺🇸"), "made in 🇺🇸");
  assert.deepEqual(tricks("Made in 🇺🇸"), set());
});

test("invisible characters", () => {
  for (const masked of [`fr${ZWSP}ee`, "fr­ee", "fr⁠ee", "fr‍ee"]) {
    assert.equal(unmask(masked), "free");
    assert.deepEqual(tricks(masked), set("invisible"));
  }
});

test("joiners that belong to the spelling", () => {
  assert.deepEqual(tricks("می‌خواهم"), set());
  assert.deepEqual(tricks("👨‍👩‍👧"), set());
  assert.deepEqual(tricks("fr‌ee"), set("invisible"));
  assert.deepEqual(tricks("❤️"), set());
});

test("spaced letters", () => {
  for (const [masked, plain] of [
    ["f r e e", "free"],
    ["f.r.e.e", "free"],
    ["f-r-e-e c-r-y-p-t-o", "free crypto"],
    ["f r e e   b t c", "free btc"],
    ["f  r  e  e", "free"],
    ["f * r * e * e", "free"],
  ]) {
    assert.equal(unmask(masked), plain, masked);
    assert.ok(tricks(masked).has("spaced"), masked);
  }
});

test("ordinary text is not joined", () => {
  for (const text of ["I am a cat", "e.g. this", "1 2 3 go", "a b", "Plan A or B"]) {
    assert.equal(unmask(text), text.toLowerCase());
    assert.ok(!tricks(text).has("spaced"), text);
  }
});

test("mixed-script word folds into its main alphabet", () => {
  assert.equal(unmask(`fr${CYR_E}${CYR_E}`), "free");
  assert.equal(unmask("пpивет"), "привет");
  assert.deepEqual(tricks(`fr${CYR_E}${CYR_E}`), set("mixed_script"));
});

test("real text in other alphabets is kept", () => {
  for (const text of ["Привет мир", "Καλημέρα", "東京タワー", "Telegram Телеграм", "مرحبا"]) {
    assert.equal(unmask(text, { accents: false }), text.toLowerCase().replaceAll("ς", "σ"));
    assert.deepEqual(tricks(text), set());
  }
});

test("accents", () => {
  assert.equal(unmask("Frée Café"), "free cafe");
  assert.equal(unmask("Frée Café", { accents: false }), "frée café");
  assert.equal(unmask("İstanbul"), "istanbul");
  assert.equal(unmask("नमस्ते"), "नमस्ते");
  assert.equal(unmask("Ελληνικά"), "ελληνικά");
});

test("strike-through and zalgo", () => {
  assert.equal(unmask("f̶r̶e̶e̶"), "free");
  assert.equal(unmask("f̴͓r̸e̶͎͝e"), "free");
  assert.ok(tricks("f̶r̶e̶e̶").has("styled"));
});

test("leet is opt-in", () => {
  assert.equal(unmask("fr33 b1tc0in"), "fr33 b1tc0in");
  assert.equal(unmask("fr33 b1tc0in", { leet: true }), "free bitcoin");
  assert.equal(unmask("fr€€ $1gnal", { leet: true }), "free $ignal");
  assert.equal(unmask("pay 100 now!", { leet: true }), "pay 100 now!");
  assert.ok(tricks("b1tc0in").has("leet"));
  assert.ok(tricks("fr33dom").has("leet"));
  assert.ok(!tricks("covid19").has("leet"));
});

test("case and whitespace", () => {
  assert.equal(unmask("  FREE\n\tBTC  "), "free btc");
  assert.equal(unmask("FREE BTC", { lower: false }), "FREE BTC");
  assert.equal(unmask("⠀hi"), "hi");
  assert.equal(unmask("ΟΔΟΣ"), "οδοσ");
  assert.equal(unmask(""), "");
});

test("contains", () => {
  assert.deepEqual(contains("Ｆ R 3 3  b і t c o i n giveaway!!", ["free bitcoin", "giveaway", "scam"]), ["free bitcoin", "giveaway"]);
  assert.deepEqual(contains("freedom", ["free"]), []);
  assert.deepEqual(contains("free!", ["free"]), ["free"]);
  assert.deepEqual(contains("Get сrурtо now", ["crypto"]), ["crypto"]);
  for (const text of ["free bitcoin", "free_bitcoin", "freebitcoin", "FREE-BITCOIN", "free\nbitcoin"]) {
    assert.deepEqual(contains(text, ["free bitcoin"]), ["free bitcoin"], text);
  }
  assert.deepEqual(contains("fr€€ m0ney", ["Free Money"]), ["Free Money"]);
  assert.deepEqual(contains("anything", ["", "   "]), []);
});

test("all trick names", () => {
  const everything = `𝐅𝐑𝐄𝐄 f r e e fr${ZWSP}ee fr${CYR_E}e b1tc0in`;
  assert.deepEqual(tricks(everything), new Set(TRICKS));
});
