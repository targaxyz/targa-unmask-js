# Changelog

All notable changes to this package. Versions follow [semantic versioning](https://semver.org).

## 0.2.0 (2026-12-11)

The features of the Rust crate targa-unmask 0.2, with the same answers: the
tests replay the Rust crate's findings, unmasked text and original spans for
its corpora, its test texts and random texts. `unmask`, `contains` and
`tricks` give the same answers as in 0.1.0; `test/vectors.json` passes
unchanged.

- `unmaskMapped(text, options)`: the text `unmask` returns, with
  `originalSpan(start, end)` mapping string indices of it to a targa-finding
  span of the original, through removed, expanded and combined characters.
- `findings(text)` and `findingsWith(text, options)`: a targa-finding
  `Finding` (kind `"disguise"`) for each disguised word, with the trick as
  label, the plain word, its span, a confidence and reasons with stable codes.
- New options, all off by default: `splitLetters`, `tags`, `emojiLetters`,
  `leetInContext`, `strikeThrough`; `THOROUGH` turns them all on.
- `contains` matches with a hand-written scanner instead of a regular
  expression, and invisible joiners and long runs of combining marks are
  handled in linear time: some long inputs used to take minutes.
- New dependency: `targa-finding`.

## 0.1.0 (2026-12-08)

- JavaScript port of targa-unmask 0.1.0
