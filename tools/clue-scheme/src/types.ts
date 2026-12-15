// Types of the reference model. Canonical definitions: the design research

/** 0 suspect, 1 tool, 2 room. Public per slot. */
export type Category = 0 | 1 | 2;

/** Index into the 4 illustrations of a category. */
export type Value = 0 | 1 | 2 | 3;

/** data-model.md Case.suspect, Case.tool, Case.room: each 0..3. 64 cases. */
export interface Case {
  readonly suspect: Value;
  readonly tool: Value;
  readonly room: Value;
}

/** Position of a wrong value in a category's permutation. */
export type Role = "a1" | "a2" | "c";

/** data-model.md Slot.index 0..11, Slot.owner = index / 4, Slot.category, Slot.role. */
export interface Slot {
  readonly index: number;
  readonly owner: 0 | 1 | 2;
  readonly category: Category;
  readonly role: Role;
}

/**
 * data-model.md Permutation: one of the 6 orderings of the wrong-value offsets.
 * perm[j] = which wrong value (0 -> s+1, 1 -> s+2, 2 -> s+3, mod 4) takes role j (a1, a2, c).
 */
export type Permutation = readonly [0 | 1 | 2, 0 | 1 | 2, 0 | 1 | 2];

/** data-model.md Config: case, one permutation per category, Config.falseSlot 0..11. */
export interface Config {
  readonly case: Case;
  readonly permutations: readonly [Permutation, Permutation, Permutation];
  readonly falseSlot: number;
}

/** data-model.md Clue.category and Clue.mask (4-bit, exactly two bits set = allowed values). */
export interface Clue {
  readonly category: Category;
  readonly mask: number;
}

export interface Histogram {
  readonly [count: number]: number;
}

export interface Results {
  readonly configs: number;
  readonly runMs: number;
  readonly c1: {
    readonly failures: number;
    /** Over all configs and all wrong cases: fewest clues a wrong case violates. */
    readonly minViolationsOfWrongCase: number;
  };
  readonly c2: {
    readonly soloSchemeAwareMin: number;
    readonly maxCategoriesPinnedBySolo: number;
    readonly minCategoriesPinnedBySolo: number;
  };
  readonly c3: {
    readonly soloLogicalMin: number;
    readonly soloLogicalMax: number;
    readonly soloLogicalHistogram: Histogram;
    /** Cases violating at most 1 of the detective's 4 clues (the detective allows one own card to be false). */
    readonly soloAtMostOneFalseMin: number;
    readonly soloSchemeAwareMin: number;
    readonly soloSchemeAwareMax: number;
    readonly soloViews: number;
  };
  readonly c4: {
    /** Pair's 8 clues all satisfied, configs where the false clue is held by the third detective. */
    readonly pairLogicalMinAllTrue: number;
    readonly pairLogicalMaxAllTrue: number;
    readonly pairLogicalHistogramAllTrue: Histogram;
    /** Configs where the false clue is inside the pair: share in which the 8 cards contradict each other. */
    readonly pairContradictionWhenFalseInside: number;
    readonly pairFalseInsideConfigs: number;
    readonly pairSchemeAwareMin: number;
    readonly pairViews: number;
    /** Cases violating at most 1 of all 12 clues. */
    readonly trioMin: number;
    readonly trioMax: number;
  };
  readonly c5: {
    readonly contradictions: number;
    /** Detective views compatible with exactly one hypothesis "own slot i is false". */
    readonly viewsIdentifyingFalseCard: number;
    /** Detective views incompatible with "none of my cards is false". */
    readonly viewsProvingFalseIsMine: number;
    /** Fewest hypotheses (none, or one of 4 own slots) compatible with any view. */
    readonly minHypothesesPerView: number;
  };
}
