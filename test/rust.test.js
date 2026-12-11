// Replays what the Rust crate targa-unmask 0.2.0 answers (test/rust.json,
// written by scripts/rust-dump): findings, findingsWith, and unmaskMapped's
// text and original spans, compared as UTF-8 byte offsets.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { toRust } from "targa-finding";

import { findings, findingsWith, unmask, unmaskMapped } from "targa-unmask";

const rust = JSON.parse(readFileSync(new URL("./rust.json", import.meta.url), "utf8"));
const OPTIONS = rust.options;

function checkMapped(s, name, want) {
  const options = OPTIONS[name];
  const m = unmaskMapped(s, options);
  assert.equal(m.text, want.text, `${name} text of ${JSON.stringify(s)}`);
  assert.equal(unmask(s, options), want.text, `${name} unmask of ${JSON.stringify(s)}`);
  const whole = m.originalSpan(0, m.text.length);
  assert.deepEqual([whole.byteStart, whole.byteEnd], want.whole, `${name} whole span of ${JSON.stringify(s)}`);
  if (want.chars) {
    const got = [];
    for (let i = 0; i < m.text.length; ) {
      const len = m.text.codePointAt(i) > 0xffff ? 2 : 1;
      const sp = m.originalSpan(i, i + len);
      got.push(sp.byteStart, sp.byteEnd);
      i += len;
    }
    assert.deepEqual(got, want.chars, `${name} character spans of ${JSON.stringify(s)}`);
  }
  if (want.words) {
    let at = 0;
    const got = m.text.split(" ").map((w) => {
      const sp = m.originalSpan(at, at + w.length);
      const empty = m.originalSpan(at, at);
      const row = [sp.byteStart, sp.byteEnd, empty.byteStart];
      at += w.length + 1;
      return row;
    });
    assert.deepEqual(got, want.words.map((w) => w.slice(2)), `${name} word spans of ${JSON.stringify(s)}`);
  }
}

for (const [group, rows] of Object.entries(rust.groups)) {
  test(`${group}: findings and findingsWith give Rust's findings (${rows.length} texts)`, () => {
    for (const row of rows) {
      assert.deepEqual(findings(row.s).map(toRust), row.findings, `findings of ${JSON.stringify(row.s)}`);
      for (const [name, want] of Object.entries(row.with)) {
        assert.deepEqual(
          findingsWith(row.s, OPTIONS[name]).map(toRust),
          want,
          `findingsWith ${name} of ${JSON.stringify(row.s)}`,
        );
      }
    }
  });

  test(`${group}: unmaskMapped gives Rust's text and spans (${rows.length} texts)`, () => {
    for (const row of rows) for (const [name, want] of Object.entries(row.mapped)) checkMapped(row.s, name, want);
  });
}
