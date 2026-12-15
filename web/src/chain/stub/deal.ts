// Made-up deal for the development stub (research R3). It follows the clue scheme of
// tools/clue-scheme/src/scheme.ts so the cards look like real ones. This is test data, like the
// never-deployed contract harness (constitution 1.4.0); a production build never includes this module.
export const STUB_MARKER = "detectives-stub-adapter-module";

export type Perm = readonly [number, number, number];
export const PERMUTATIONS: readonly Perm[] = [
  [0, 1, 2],
  [0, 2, 1],
  [1, 0, 2],
  [1, 2, 0],
  [2, 0, 1],
  [2, 1, 0],
];

type Role = "a1" | "a2" | "c";
const LAYOUT: ReadonlyArray<readonly [0 | 1 | 2, Role]> = [
  [0, "a1"],
  [0, "a2"],
  [1, "c"],
  [2, "c"],
  [1, "a1"],
  [1, "a2"],
  [0, "c"],
  [2, "c"],
  [2, "a1"],
  [2, "a2"],
  [0, "c"],
  [1, "c"],
];

export interface MadeUpCase {
  suspect: number;
  tool: number;
  room: number;
  falseSlot: number;
  perms: readonly [Perm, Perm, Perm];
  moleSeat: number;
}

const bit = (v: number) => 1 << v;

/** The 12 clue masks for a made-up case (same rule as the reference generator). */
export function dealClues(c: MadeUpCase): number[] {
  const value = [c.suspect, c.tool, c.room];
  return LAYOUT.map(([category, role], slot) => {
    const s = value[category]!;
    const perm = c.perms[category];
    const wrong = (i: number) => (s + 1 + i) & 3;
    const r = { a1: wrong(perm[0]), a2: wrong(perm[1]), c: wrong(perm[2]) };
    if (slot === c.falseSlot) return role === "c" ? bit(r.c) | bit(r.a1) : bit(r.a1) | bit(r.a2);
    return bit(s) | bit(r[role]);
  });
}

export function randomInt(n: number): number {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0]! % n;
}

export function randomCase(): MadeUpCase {
  const p = () => PERMUTATIONS[randomInt(6)]!;
  return {
    suspect: randomInt(4),
    tool: randomInt(4),
    room: randomInt(4),
    falseSlot: randomInt(12),
    perms: [p(), p(), p()],
    moleSeat: randomInt(3),
  };
}
