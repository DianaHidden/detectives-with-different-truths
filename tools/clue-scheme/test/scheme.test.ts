import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ALL_CASES,
  PERMUTATIONS,
  SLOTS,
  decodeMask,
  generate,
  roleValues,
  satisfies,
  valueIn,
} from "../src/scheme.ts";
import { CONFIG_COUNT, allConfigs } from "../src/enumerate.ts";
import type { Category, Config } from "../src/types.ts";

function popcount4(mask: number): number {
  let n = 0;
  for (let b = 0; b < 4; b++) if ((mask >> b) & 1) n++;
  return n;
}

test("slot layout: 12 slots, owner = index / 4, research R1.2", () => {
  assert.equal(SLOTS.length, 12);
  const expected: ReadonlyArray<readonly [Category, string]> = [
    [0, "a1"], [0, "a2"], [1, "c"], [2, "c"],
    [1, "a1"], [1, "a2"], [0, "c"], [2, "c"],
    [2, "a1"], [2, "a2"], [0, "c"], [1, "c"],
  ];
  SLOTS.forEach((slot, i) => {
    assert.equal(slot.index, i);
    assert.equal(slot.owner, Math.floor(i / 4));
    assert.deepEqual([slot.category, slot.role], expected[i]);
  });
});

test("every category has exactly 4 slots: a1 and a2 held by one expert, c held by the two others", () => {
  for (const k of [0, 1, 2] as const) {
    const inCat = SLOTS.filter((s) => s.category === k);
    assert.equal(inCat.length, 4);
    const experts = inCat.filter((s) => s.role !== "c").map((s) => s.owner);
    assert.deepEqual(experts, [k, k]);
    const others = inCat.filter((s) => s.role === "c").map((s) => s.owner).sort();
    assert.deepEqual(others, [0, 1, 2].filter((d) => d !== k));
  }
});

test("6 distinct permutations of the 3 roles", () => {
  assert.equal(PERMUTATIONS.length, 6);
  const keys = new Set(PERMUTATIONS.map((p) => p.join(",")));
  assert.equal(keys.size, 6);
  for (const p of PERMUTATIONS) assert.deepEqual([...p].sort(), [0, 1, 2]);
});

test("roleValues: a1, a2, c are the three wrong values, all distinct", () => {
  for (let s = 0; s < 4; s++) {
    for (const p of PERMUTATIONS) {
      const r = roleValues(s as 0 | 1 | 2 | 3, p);
      const vals = [r.a1, r.a2, r.c];
      assert.equal(new Set(vals).size, 3);
      assert.ok(!vals.includes(s as 0 | 1 | 2 | 3));
    }
  }
});

test("enumeration covers 64 x 216 x 12 = 165,888 configurations", () => {
  assert.equal(ALL_CASES.length, 64);
  assert.equal(CONFIG_COUNT, 165_888);
  let n = 0;
  for (const _ of allConfigs()) n++;
  assert.equal(n, CONFIG_COUNT);
});

test("every clue mask has exactly two bits; true clues contain the case value, the false clue does not", () => {
  for (const config of allConfigs()) {
    const clues = generate(config);
    assert.equal(clues.length, 12);
    clues.forEach((clue, i) => {
      const slot = SLOTS[i];
      assert.ok(slot);
      assert.equal(clue.category, slot.category);
      assert.equal(popcount4(clue.mask), 2);
      assert.equal(clue.mask & ~0b1111, 0);
      assert.equal(satisfies(config.case, clue), i !== config.falseSlot);
    });
  }
});

test("false clue values follow data-model.md: a1 -> {a1,a2}, a2 -> {a2,a1}, c -> {c,a1}", () => {
  const config: Config = {
    case: { suspect: 0, tool: 1, room: 2 },
    permutations: [PERMUTATIONS[0]!, PERMUTATIONS[3]!, PERMUTATIONS[5]!],
    falseSlot: 0,
  };
  for (let f = 0; f < 12; f++) {
    const clues = generate({ ...config, falseSlot: f });
    const slot = SLOTS[f]!;
    const s = valueIn(config.case, slot.category);
    const r = roleValues(s, config.permutations[slot.category]);
    const expected = slot.role === "a1" ? [r.a1, r.a2] : slot.role === "a2" ? [r.a2, r.a1] : [r.c, r.a1];
    assert.deepEqual(decodeMask(clues[f]!.mask), [...expected].sort((x, y) => x - y));
    // every other slot is the true clue {s, decoy}
    clues.forEach((clue, i) => {
      if (i === f) return;
      const sl = SLOTS[i]!;
      const sv = valueIn(config.case, sl.category);
      const rv = roleValues(sv, config.permutations[sl.category]);
      const decoy = rv[sl.role];
      assert.deepEqual(decodeMask(clue.mask), [sv, decoy].sort((x, y) => x - y));
    });
  }
});

test("the expert's two true cards intersect exactly on the true value", () => {
  for (const config of allConfigs()) {
    if (config.falseSlot !== 11) continue; // keep slots 0..9 true
    const clues = generate(config);
    for (const k of [0, 1, 2] as const) {
      const a1 = clues[k * 4]!;
      const a2 = clues[k * 4 + 1]!;
      const both = decodeMask(a1.mask & a2.mask);
      assert.deepEqual(both, [valueIn(config.case, k)]);
    }
  }
});
