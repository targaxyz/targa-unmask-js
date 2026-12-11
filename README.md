# targa-unmask (JavaScript)

[![Tests](https://github.com/targaxyz/targa-unmask-js/actions/workflows/test.yml/badge.svg)](https://github.com/targaxyz/targa-unmask-js/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

Undo the text tricks that hide words from a spam filter, in JavaScript and TypeScript.

Spammers write "ｆｒｅｅ", "f r e e", "fr​ee" (with a zero-width space inside),
"frее" (with a Cyrillic "е"), "🅵🆁🅴🅴" or "fr33" so a keyword filter never
sees "free". This library turns all of these back into plain text, finds your
words in it, tells you which tricks a message used, and points at each
disguised word in the original text:

- **Invisible characters**: zero-width spaces and joiners, soft hyphens,
  bidi controls and other characters that render as nothing. Joiners that
  Persian, Hindi and similar scripts or emoji sequences need are not counted
  as tricks.
- **Spaced-out letters**: "f r e e", "f.r.e.e", "f-r-e-e" are joined; with
  `splitLetters`, also mixed separators ("f.r-e_e") and one letter per line.
- **Styled letters**: fullwidth, mathematical bold and italic, circled,
  squared, parenthesized, small capitals and emoji letters become plain.
- **Mixed alphabets**: in a word that mixes look-alike alphabets, the odd
  letters are folded into the word's main one ("frее" becomes "free").
- **Leetspeak**: digits and symbols standing in for letters ("fr33", "b1tc0in");
  with `leetInContext`, only where the context shows it, never in prices,
  dates or versions.
- **Hidden text** in invisible Unicode tag characters, with `tags`.
- **Emoji letters**: squared words (🆓), lone regional-indicator letters,
  circled digits, and ⭕ ❌ 💲 between letters, with `emojiLetters`.
- **Accents and strike-through**: "frée", "f̶r̶e̶e̶" and stacked marks.

One dependency ([`targa-finding`](https://www.npmjs.com/package/targa-finding),
the result type shared by the Targa tools), ES modules, TypeScript types
included. Node.js 18+, Deno, Bun and browsers. The JavaScript port of the Rust
crate [`targa-unmask`](https://github.com/targaxyz/targa-unmask-rs) 0.2: the
tests replay the Rust crate's answers (findings, unmasked text and every
original span) and the answers recorded from the Python package, so all give
the same results.

## Install

```sh
npm install targa-unmask
```

It is on npm as [`targa-unmask`](https://www.npmjs.com/package/targa-unmask) and works with pnpm, yarn, Bun and Deno (`npm:targa-unmask`).

## Example

```js
import { contains, tricks, unmask } from "targa-unmask";

const msg = "Ｆ R 3 3  b і t c o i n   g i v e a w a y"; // fullwidth, leet, Cyrillic і, spacing

unmask(msg);                 // 'fr33 bitcoin giveaway'
unmask(msg, { leet: true }); // 'free bitcoin giveaway'
contains(msg, ["free bitcoin", "giveaway", "loan"]); // ['free bitcoin', 'giveaway']
tricks(msg);                 // Set { 'styled', 'spaced', 'mixed_script' }

unmask("frее 🅲🆁🆈🅿🆃🅾 fr​ee"); // 'free crypto free'
```

### Findings and positions

```js
import { findings, unmaskMapped } from "targa-unmask";

const text = "Сlaim your f-r-e-e b1tc01n5";
findings(text).map((f) => [f.label, f.value, f.confidence]);
// [['mixed_script', 'claim', 'high'], ['spaced', 'free', 'medium'], ['leet', 'bitcoins', 'low']]

const [first] = findings(text);
text.slice(first.span.start, first.span.end); // 'Сlaim'
first.reasons; // [{ code: 'mixed_scripts', detail: 'Cyrillic С (U+0421) inside a Latin word' }]

// Run your own matcher on the unmasked text, report where the person wrote it.
const unmasked = unmaskMapped("Сlaim your f-r-e-e coins");
const at = unmasked.text.indexOf("free");
const span = unmasked.originalSpan(at, at + 4); // { start: 11, end: 18, byteStart: 12, byteEnd: 19, ... }
```

Each finding is a plain object from
[`targa-finding`](https://www.npmjs.com/package/targa-finding):
`{ kind: "disguise", label, value, span, confidence, reasons }`. The label is
the trick (`"invisible"`, `"styled"`, `"spaced"`, `"mixed_script"`, `"leet"`,
or `"tags"` for hidden tag text), the value the plain word (empty for
invisible characters between words), the span its place in your text as
string indices, UTF-8 bytes and code points. `"high"` means honest text almost
never looks like this; `"low"` that it often does. `toRust(finding)` from
targa-finding gives exactly the JSON the Rust crate writes.

## API

| Function | What it returns |
|---|---|
| `unmask(text, options?)` | Plain lower-case text for matching, with the tricks undone and whitespace collapsed. Not for display. |
| `unmaskMapped(text, options?)` | `{ text, originalSpan(start, end) }`: the same text as `unmask`, and the span of the original that `text.slice(start, end)` came from, removed, expanded ("ﬁ") and combined characters included. |
| `findings(text)` | A finding for each disguised word, in text order, using `THOROUGH`. |
| `findingsWith(text, options?)` | `findings` for your own options: what `unmask` undoes with them, word by word. |
| `contains(text, words)` | The words or phrases from `words` found in `text` as whole words, tolerant of every trick above. In your order, as you passed them. |
| `tricks(text)` | A `Set` of the tricks used: `"invisible"`, `"styled"`, `"spaced"`, `"mixed_script"`, `"leet"`. |
| `THOROUGH` | The default options plus the five switches below, all on: what `findings` uses. Spread it to change one: `{ ...THOROUGH, lower: false }`. |
| `TRICKS` | All trick names. |
| `UNICODE_VERSION` | Version of the bundled script and confusables data. |

Options (all optional):

| Option | Default | What it does |
|---|---|---|
| `leet` | `false` | Read digits and symbols inside words as letters ("fr33" becomes "free", but "covid19" becomes "covidig" too). |
| `accents` | `true` | Drop accents and marks on Latin letters. |
| `lower` | `true` | Lower-case, and fold look-alike letters in mixed-alphabet words. |
| `splitLetters` | `false` | Join four or more single letters split by any mix of separators, one per line included; leave lists ("a b c"), initials ("J. R. R. Tolkien"), abbreviations ("U.S.A."), stutters and arithmetic alone. |
| `tags` | `false` | Decode text hidden in Unicode tag characters (U+E0020 to U+E007E) as a word of its own; subdivision flags stay flags. |
| `emojiLetters` | `false` | Lone regional-indicator letters, squared words (🆓 is "free"), circled digits (❶ is "1"), ⭕ ❌ 💲 © ® between letters; runs that show as flags stay flags. |
| `leetInContext` | `false` | Read leetspeak only where a stand-in sits between letters or a word ends in "33", "00" or "€€"; plain numbers, prices, dates, versions, links, hex and mixed-case names stay. `leet` wins. |
| `strikeThrough` | `false` | Drop a strike-through in every script ("б̶о̶н̶у̶с̶" becomes "бонус"), not only on Latin letters. |

The five switches added in 0.2 are off by default, so `unmask` gives the
answers it always gave. `unmask` reads leetspeak only with `leet: true`, because it also changes
ordinary words that contain digits ("covid19" becomes "covidig"). `contains`
does not need it: it lets "3" stand for "e" while matching each word, so
"fr33" matches "free" and "covid19" stays as it is.

## In a Telegram bot

With [grammY](https://grammy.dev):

```js
import { Bot } from "grammy";
import { contains } from "targa-unmask";

const BLOCKED = ["free crypto", "airdrop", "dm me", "investment opportunity"];
const bot = new Bot(process.env.BOT_TOKEN);

bot.on(["message:text", "message:caption"], async (ctx) => {
  const text = ctx.message.text ?? ctx.message.caption;
  if (contains(text, BLOCKED).length) await ctx.deleteMessage();
});

bot.start();
```

`tricks()` is a signal of its own: ordinary messages rarely spell words out
letter by letter or hide zero-width spaces inside them. Use it to send a
message for review rather than to delete it on its own.

## Limits

- It undoes tricks; it does not decide what is spam. You choose the words
  and what to do with a match.
- The output is for matching. It drops case and accents and may change
  ordinary text: "U S A" becomes "usa", two flags side by side such as
  "🇺🇸🇬🇧" become "usgb" (a single flag is kept).
- Mixed-alphabet folding works inside one word. A word written entirely in
  another alphabet ("сrурtо", all Cyrillic) is left as it is by `unmask`,
  because real Russian, Greek or Armenian text must stay intact; `contains`
  still matches it against a Latin word.
- Only Latin, Cyrillic, Greek, Armenian, Cherokee and Lisu letters are
  folded, using Unicode's confusables data. Look-alikes from other scripts,
  pictures of text and words split across several messages are out of scope.
- Accents are dropped only on Latin letters. Marks in other scripts are part
  of the spelling and are kept.
- Spaced-out letters are joined when three or more single characters are
  separated by the same separator and at least two of them are letters.
- Leetspeak covers the common substitutions (0 o, 1 i, 3 e, 4 a, 5 s, 7 t,
  8 b, 9 g, @ a, $ s, ! i, | l, € e), not every variant.
- Styled-letter folding uses your JavaScript engine's Unicode normalization,
  so very new characters depend on the engine version.
- There is no limit on input length: every function runs in time linear in
  the length of the text (for `contains`, times the length of each word),
  with hand-written scanners instead of regular expressions that could
  backtrack. A run of `n` combining marks on one letter is sorted in
  `n log n`. Spans are never null and fall on character boundaries of your
  text, lone surrogates included.

## Alternatives

- [`obscenity`](https://www.npmjs.com/package/obscenity): a profanity filter
  with an English word list and transformers for look-alike letters and
  repeated characters. Choose it when you want a ready-made swear-word filter.
- [`decancer`](https://www.npmjs.com/package/decancer): turns styled and
  confusable text into plain text with a Rust core shipped as native
  binaries. A good fit when you want that one cleaning step compiled.
- [`any-ascii`](https://www.npmjs.com/package/any-ascii) and
  [`transliteration`](https://www.npmjs.com/package/transliteration):
  transliterate any text to ASCII. The right choice for slugs; they also turn
  real Russian or Chinese into Latin letters, which a filter usually does not
  want.
- This library: no dependencies or binaries, keeps real text in other
  alphabets intact, handles spacing, invisible characters and leetspeak, and
  tells you which tricks were used.

## Unicode data

`src/data.js` is built from the Python package's `data.json` (the same as
the Rust crate's `data/data.json`), which comes from the Unicode Character
Database and UTS #39 confusables, **Unicode version 18.0.0**; `src/ccc.js`
holds the canonical combining classes (Unicode 16.0.0, from Python's
`unicodedata`). © Unicode, Inc., used under the Unicode License v3
([LICENSE-UNICODE](LICENSE-UNICODE)). To refresh them:
`node scripts/build-data.mjs <tag> && python3 scripts/build-ccc.py && npm test`.
`test/vectors.json` holds answers recorded from the Python package
(`python scripts/make-vectors.py`); `test/rust.json` holds the Rust crate's
answers (`scripts/rust-dump`); `test/data/disguised.json` and `test/data/innocent.json`
are the shared corpora from [targa-testdata](https://github.com/targaxyz/targa-testdata), the same as the Rust crate replays (93.4% of the disguised lines caught, 76.9% at
medium or high; no ordinary line above low).

## License

MIT, see [LICENSE](LICENSE). Unicode data under the Unicode License v3, see
[LICENSE-UNICODE](LICENSE-UNICODE).

Made by [Targa](https://targa.dev), the Telegram anti-spam bot that protects whole groups.
