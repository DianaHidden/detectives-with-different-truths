// Reference generator of the clue scheme (research R1.2, data-model.md "Generation").
// The contract must produce exactly these clues; contract tests import this file.
import type { Case, Category, Clue, Config, Permutation, Role, Slot, Value } from "./types.ts";

const LAYOUT: ReadonlyArray<readonly [Category, Role]> = [
  [0, "a1"], [0, "a2"], [1, "c"], [2, "c"], // detective 0: suspect expert
  [1, "a1"], [1, "a2"], [0, "c"], [2, "c"], // detective 1: tool expert
  [2, "a1"], [2, "a2"], [0, "c"], [1, "c"], // detective 2: room expert
];

export const SLOTS: readonly Slot[] = LAYOUT.map(([category, role], index) => ({
  index,
  owner: Math.floor(index / 4) as 0 | 1 | 2,
  category,
  role,
}));

export const PERMUTATIONS: readonly Permutation[] = [
  [0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0],
];

export const VALUES: readonly Value[] = [0, 1, 2, 3];
export const CATEGORIES: readonly Category[] = [0, 1, 2];

export const ALL_CASES: readonly Case[] = VALUES.flatMap((suspect) =>
  VALUES.flatMap((tool) => VALUES.map((room) => ({ suspect, tool, room }))),
);

/** Case <-> 0..63 (suspect * 16 + tool * 4 + room). */
export function caseIndex(c: Case): number {
  return c.suspect * 16 + c.tool * 4 + c.room;
}

export function valueIn(c: Case, category: Category): Value {
  return category === 0 ? c.suspect : category === 1 ? c.tool : c.room;
}

export function bit(v: Value): number {
  return 1 << v;
}

function mod4(n: number): Value {
  return (n & 3) as Value;
}

/** The three wrong values of a category, assigned to roles by the permutation. */
export function roleValues(s: Value, perm: Permutation): Readonly<Record<Role, Value>> {
  const wrong = (offsetIndex: 0 | 1 | 2): Value => mod4(s + 1 + offsetIndex);
  return { a1: wrong(perm[0]), a2: wrong(perm[1]), c: wrong(perm[2]) };
}

/** The false card for a role: a1 -> {a1, a2}, a2 -> {a2, a1}, c -> {c, a1}. */
function falseMask(role: Role, r: Readonly<Record<Role, Value>>): number {
  switch (role) {
    case "a1":
    case "a2":
      return bit(r.a1) | bit(r.a2);
    case "c":
      return bit(r.c) | bit(r.a1);
  }
}

export function generate(config: Config): Clue[] {
  return SLOTS.map((slot) => {
    const s = valueIn(config.case, slot.category);
    const r = roleValues(s, config.permutations[slot.category]);
    const mask = slot.index === config.falseSlot ? falseMask(slot.role, r) : bit(s) | bit(r[slot.role]);
    return { category: slot.category, mask };
  });
}

/** Allowed values of a mask, ascending. */
export function decodeMask(mask: number): Value[] {
  return VALUES.filter((v) => (mask >> v) & 1);
}

export function satisfies(c: Case, clue: Clue): boolean {
  return ((clue.mask >> valueIn(c, clue.category)) & 1) === 1;
}
