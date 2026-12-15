// Lemma (research R1.1): with NOT and EITHER clues only, and the false clue placed in any slot,
// criterion 1 can hold in a category only if that category has 4 clues, all EITHER.
// Brute force over every one-category configuration instead of trusting the written argument.
import { test } from "node:test";
import assert from "node:assert/strict";
import { lemmaCensus } from "../src/criteria.ts";

test("3 clues in a category: no configuration survives every false-slot position", () => {
  const census = lemmaCensus(3);
  assert.ok(census.total > 0);
  assert.equal(census.passing, 0);
});

test("4 clues in a category: only all-EITHER configurations survive", () => {
  const census = lemmaCensus(4);
  assert.ok(census.passing > 0, "the chosen scheme's category shape must be among the survivors");
  assert.equal(census.passingWithNot, 0);
});

test("the chosen shape (decoys a1, a2, c, c) is a survivor", () => {
  const census = lemmaCensus(4);
  assert.ok(census.chosenShapePasses);
});
