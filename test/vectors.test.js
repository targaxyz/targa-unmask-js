// Replays answers recorded from the Python package (scripts/make-vectors.py),
// so the two ports stay in step.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { TRICKS, UNICODE_VERSION, contains, tricks, unmask } from "targa-unmask";

const v = JSON.parse(readFileSync(new URL("./vectors.json", import.meta.url), "utf8"));

test("same Unicode data as the Python package", () => {
  assert.equal(UNICODE_VERSION, v.unicode);
  assert.deepEqual([...TRICKS].sort(), ["invisible", "leet", "mixed_script", "spaced", "styled"]);
});

for (const key of ["plain", "leet", "accents", "case", "tricks", "contains"]) {
  test(`${key} matches Python (${v.rows.length} strings)`, () => {
    for (const row of v.rows) {
      const label = JSON.stringify(row.s);
      if (key === "plain") assert.equal(unmask(row.s), row.plain, label);
      if (key === "leet") assert.equal(unmask(row.s, { leet: true }), row.leet, label);
      if (key === "accents") assert.equal(unmask(row.s, { accents: false }), row.accents, label);
      if (key === "case") assert.equal(unmask(row.s, { lower: false }), row.case, label);
      if (key === "tricks") assert.deepEqual([...tricks(row.s)].sort(), row.tricks, label);
      if (key === "contains") v.word_sets.forEach((words, i) => assert.deepEqual(contains(row.s, words), row.contains[i], `${label} set ${i}`));
    }
  });
}
