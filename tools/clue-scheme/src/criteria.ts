// The five acceptance criteria of docs/clue-scheme.md, exact checks per research R3.
// "Logical" = cases satisfying the given cards. "Scheme-aware" = cases that could have produced
// exactly the same view under the generator, over every draw and every false slot.
import { allConfigs } from "./enumerate.ts";
import { ALL_CASES, CATEGORIES, SLOTS, caseIndex, generate, valueIn } from "./scheme.ts";
import type { Histogram, Results, Value } from "./types.ts";

const DETECTIVES = [0, 1, 2] as const;
const PAIRS: ReadonlyArray<readonly [0 | 1 | 2, 0 | 1 | 2]> = [[0, 1], [0, 2], [1, 2]];
const ALL_SLOTS_MASK = 0xfff;

function popcount(n: number): number {
  let x = n;
  let count = 0;
  while (x !== 0) {
    x &= x - 1;
    count++;
  }
  return count;
}

function ownerMask(d: number): number {
  return 0xf << (4 * d);
}

/** A set of case indices 0..63 as two 32-bit words. */
class CaseSet {
  private lo = 0;
  private hi = 0;
  add(i: number): void {
    if (i < 32) this.lo = (this.lo | (1 << i)) >>> 0;
    else this.hi = (this.hi | (1 << (i - 32))) >>> 0;
  }
  get size(): number {
    return popcount(this.lo) + popcount(this.hi);
  }
}

function bump(h: Record<number, number>, key: number): void {
  h[key] = (h[key] ?? 0) + 1;
}

/** Packs the 4-bit masks of the given slots into one integer (slot order ascending). */
function packView(masks: readonly number[], slotsMask: number): number {
  let key = 0;
  for (let i = 0; i < 12; i++) {
    if ((slotsMask >> i) & 1) key = key * 16 + (masks[i] ?? 0);
  }
  return key;
}

export function computeResults(): Results {
  const start = performance.now();

  let configs = 0;
  let c1Failures = 0;
  let minViolationsOfWrongCase = Number.POSITIVE_INFINITY;
  let trioMin = Number.POSITIVE_INFINITY;
  let trioMax = 0;

  let soloLogicalMin = Number.POSITIVE_INFINITY;
  let soloLogicalMax = 0;
  const soloLogicalHistogram: Record<number, number> = {};
  let soloAtMostOneFalseMin = Number.POSITIVE_INFINITY;
  let contradictions = 0;
  let maxPinned = 0;
  let minPinned = Number.POSITIVE_INFINITY;

  let pairLogicalMinAllTrue = Number.POSITIVE_INFINITY;
  let pairLogicalMaxAllTrue = 0;
  const pairLogicalHistogramAllTrue: Record<number, number> = {};
  let pairContradictionWhenFalseInside = 0;
  let pairFalseInsideConfigs = 0;

  // Scheme-aware maps. Solo key: detective * 2^16 + packed 4 masks. Pair key: pair * 2^32 + packed 8 masks.
  const soloViews = new Map<number, CaseSet>();
  const soloHypotheses = new Map<number, number>(); // bits 0..3: own slot j false; bit 4: none of mine
  const pairViews = new Map<number, CaseSet>();

  const violations = new Int32Array(64);

  for (const config of allConfigs()) {
    configs++;
    const clues = generate(config);
    const masks = clues.map((c) => c.mask);
    const trueIdx = caseIndex(config.case);

    // violations[c] = 12-bit set of slots whose card case c contradicts
    for (const c of ALL_CASES) {
      let v = 0;
      for (let i = 0; i < 12; i++) {
        const clue = clues[i];
        if (clue !== undefined && ((clue.mask >> valueIn(c, clue.category)) & 1) === 0) v |= 1 << i;
      }
      violations[caseIndex(c)] = v;
    }

    // Criterion 1 and trio
    let consistent = 0;
    for (let ci = 0; ci < 64; ci++) {
      const n = popcount(violations[ci] ?? ALL_SLOTS_MASK);
      if (n <= 1) consistent++;
      if (ci !== trueIdx && n < minViolationsOfWrongCase) minViolationsOfWrongCase = n;
    }
    if (consistent !== 1 || popcount(violations[trueIdx] ?? 0) !== 1) c1Failures++;
    trioMin = Math.min(trioMin, consistent);
    trioMax = Math.max(trioMax, consistent);

    const falseOwner = SLOTS[config.falseSlot]?.owner;

    // Solo: criteria 2, 3, 5
    for (const d of DETECTIVES) {
      const om = ownerMask(d);
      let satisfied = 0;
      let atMostOne = 0;
      for (let ci = 0; ci < 64; ci++) {
        const own = (violations[ci] ?? ALL_SLOTS_MASK) & om;
        if (own === 0) satisfied++;
        if (popcount(own) <= 1) atMostOne++;
      }
      const key = d * 65536 + packView(masks, om);
      const set = soloViews.get(key) ?? new CaseSet();
      set.add(trueIdx);
      soloViews.set(key, set);
      const hyp = falseOwner === d ? 1 << (config.falseSlot - 4 * d) : 1 << 4;
      soloHypotheses.set(key, (soloHypotheses.get(key) ?? 0) | hyp);

      soloLogicalMin = Math.min(soloLogicalMin, satisfied);
      soloLogicalMax = Math.max(soloLogicalMax, satisfied);
      bump(soloLogicalHistogram, satisfied);
      soloAtMostOneFalseMin = Math.min(soloAtMostOneFalseMin, atMostOne);
      if (satisfied === 0) contradictions++;

      let pinned = 0;
      for (const k of CATEGORIES) {
        let allowed = 0xf;
        for (let i = 4 * d; i < 4 * d + 4; i++) {
          if (SLOTS[i]?.category === k) allowed &= masks[i] ?? 0;
        }
        if (popcount(allowed) === 1) pinned++;
      }
      maxPinned = Math.max(maxPinned, pinned);
      minPinned = Math.min(minPinned, pinned);
    }

    // Pairs: criterion 4
    PAIRS.forEach(([d1, d2], pid) => {
      const pm = ownerMask(d1) | ownerMask(d2);
      let satisfied = 0;
      for (let ci = 0; ci < 64; ci++) {
        if (((violations[ci] ?? ALL_SLOTS_MASK) & pm) === 0) satisfied++;
      }
      if (falseOwner !== d1 && falseOwner !== d2) {
        pairLogicalMinAllTrue = Math.min(pairLogicalMinAllTrue, satisfied);
        pairLogicalMaxAllTrue = Math.max(pairLogicalMaxAllTrue, satisfied);
        bump(pairLogicalHistogramAllTrue, satisfied);
      } else {
        pairFalseInsideConfigs++;
        if (satisfied === 0) pairContradictionWhenFalseInside++;
      }
      const key = pid * 2 ** 32 + (packView(masks, pm) >>> 0);
      const set = pairViews.get(key) ?? new CaseSet();
      set.add(trueIdx);
      pairViews.set(key, set);
    });
  }

  const soloSizes = [...soloViews.values()].map((s) => s.size);
  const pairSizes = [...pairViews.values()].map((s) => s.size);
  const hyps = [...soloHypotheses.values()];
  const soloSchemeAwareMin = Math.min(...soloSizes);

  return {
    configs,
    runMs: Math.round(performance.now() - start),
    c1: { failures: c1Failures, minViolationsOfWrongCase },
    c2: { soloSchemeAwareMin, maxCategoriesPinnedBySolo: maxPinned, minCategoriesPinnedBySolo: minPinned },
    c3: {
      soloLogicalMin,
      soloLogicalMax,
      soloLogicalHistogram: soloLogicalHistogram as Histogram,
      soloAtMostOneFalseMin,
      soloSchemeAwareMin,
      soloSchemeAwareMax: Math.max(...soloSizes),
      soloViews: soloViews.size,
    },
    c4: {
      pairLogicalMinAllTrue,
      pairLogicalMaxAllTrue,
      pairLogicalHistogramAllTrue: pairLogicalHistogramAllTrue as Histogram,
      pairContradictionWhenFalseInside,
      pairFalseInsideConfigs,
      pairSchemeAwareMin: Math.min(...pairSizes),
      pairViews: pairViews.size,
      trioMin,
      trioMax,
    },
    c5: {
      contradictions,
      viewsIdentifyingFalseCard: hyps.filter((h) => popcount(h) === 1 && (h & (1 << 4)) === 0).length,
      viewsProvingFalseIsMine: hyps.filter((h) => (h & (1 << 4)) === 0).length,
      minHypothesesPerView: Math.min(...hyps.map(popcount)),
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Lemma (research R1.1): the per-category condition that criterion 1 needs, checked by brute force.
// For a category with n clues (true value s), criterion 1 requires:
//  A. false clue elsewhere: every wrong value is excluded by at least 1 true clue in the category
//     (the wrong case then also violates the false clue elsewhere: 2 violations);
//  B. false clue = clue i of this category: for some way to flip it, every wrong value w has
//     (true clues j != i excluding w) + [flipped clue excludes w] >= 2.
// Clue options: NOT x (x != s) or EITHER {s, d} (d != s). Flips: NOT x -> NOT s;
// EITHER {s, d} -> {d, e} for any wrong e != d. The generator is allowed any flip (most permissive).
// Since 12 clues over 3 categories, "no 3-clue category survives" forces 4 clues in each.

export interface LemmaCensus {
  readonly clueCount: number;
  readonly total: number;
  readonly passing: number;
  readonly passingWithNot: number;
  readonly chosenShapePasses: boolean;
}

interface LemmaClue {
  readonly kind: "NOT" | "EITHER";
  readonly mask: number;
  readonly flips: readonly number[];
}

function lemmaOptions(s: Value): LemmaClue[] {
  const wrong = ([0, 1, 2, 3] as const).filter((v) => v !== s);
  const nots: LemmaClue[] = wrong.map((x) => ({ kind: "NOT", mask: 0xf & ~(1 << x), flips: [0xf & ~(1 << s)] }));
  const eithers: LemmaClue[] = wrong.map((d) => ({
    kind: "EITHER",
    mask: (1 << s) | (1 << d),
    flips: wrong.filter((e) => e !== d).map((e) => (1 << d) | (1 << e)),
  }));
  return [...nots, ...eithers];
}

function lemmaPasses(s: Value, clues: readonly LemmaClue[]): boolean {
  const wrong = ([0, 1, 2, 3] as const).filter((v) => v !== s);
  const excludes = (mask: number, w: number): number => (((mask >> w) & 1) === 0 ? 1 : 0);
  // A
  for (const w of wrong) {
    if (clues.reduce((n, c) => n + excludes(c.mask, w), 0) < 1) return false;
  }
  // B
  return clues.every((ci, i) =>
    ci.flips.some((flipped) =>
      wrong.every((w) => {
        const others = clues.reduce((n, c, j) => n + (j === i ? 0 : excludes(c.mask, w)), 0);
        return others + excludes(flipped, w) >= 2;
      }),
    ),
  );
}

export function lemmaCensus(clueCount: number): LemmaCensus {
  let total = 0;
  let passing = 0;
  let passingWithNot = 0;
  for (const s of [0, 1, 2, 3] as const) {
    const options = lemmaOptions(s);
    const rec = (prefix: LemmaClue[]): void => {
      if (prefix.length === clueCount) {
        total++;
        if (lemmaPasses(s, prefix)) {
          passing++;
          if (prefix.some((c) => c.kind === "NOT")) passingWithNot++;
        }
        return;
      }
      for (const o of options) rec([...prefix, o]);
    };
    rec([]);
  }
  // Chosen shape: decoys a1, a2, c, c (s = 0, a1 = 1, a2 = 2, c = 3)
  const opts0 = lemmaOptions(0).filter((o) => o.kind === "EITHER");
  const either = (d: number): LemmaClue => {
    const found = opts0.find((o) => o.mask === (1 | (1 << d)));
    if (found === undefined) throw new Error("missing option");
    return found;
  };
  const chosenShapePasses = clueCount === 4 && lemmaPasses(0, [either(1), either(2), either(3), either(3)]);
  return { clueCount, total, passing, passingWithNot, chosenShapePasses };
}
