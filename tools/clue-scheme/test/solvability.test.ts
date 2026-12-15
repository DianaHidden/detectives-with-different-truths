// Exhaustive solvability test: the acceptance criteria of docs/clue-scheme.md, exact checks per
// the design research Thresholds are fixed here and must never be lowered
// (constitution IV). A failure is stop condition 4 for the owner, not something to tune away.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { computeResults } from "../src/criteria.ts";
import type { Results } from "../src/types.ts";

const SOLO_MIN_CASES = 4;
const PAIR_MIN_CASES = 2;

let r: Results;

before(() => {
  r = computeResults();
});

test("all 165,888 configurations were checked", () => {
  assert.equal(r.configs, 165_888);
});

test("criterion 1: the true case is the only case violating at most one clue", () => {
  assert.equal(r.c1.failures, 0);
  assert.ok(r.c1.minViolationsOfWrongCase >= 2);
});

test("criterion 2: no leak through pairs inside one detective's hand (scheme-aware)", () => {
  assert.ok(r.c2.soloSchemeAwareMin >= SOLO_MIN_CASES);
  assert.ok(r.c2.maxCategoriesPinnedBySolo <= 1, "a solo detective pins at most their own expert category");
});

test("criterion 3: no solo solving", () => {
  assert.ok(r.c3.soloLogicalMin >= SOLO_MIN_CASES);
  assert.ok(r.c3.soloSchemeAwareMin >= SOLO_MIN_CASES);
});

test("criterion 4: a pair is not enough, the trio is", () => {
  assert.ok(r.c4.pairLogicalMinAllTrue >= PAIR_MIN_CASES);
  assert.ok(r.c4.pairSchemeAwareMin >= PAIR_MIN_CASES);
  assert.equal(r.c4.trioMin, 1);
  assert.equal(r.c4.trioMax, 1);
});

test("criterion 5: the false clue is not self-evident", () => {
  assert.equal(r.c5.contradictions, 0);
  assert.equal(r.c5.viewsIdentifyingFalseCard, 0);
  assert.equal(r.c5.viewsProvingFalseIsMine, 0);
});
