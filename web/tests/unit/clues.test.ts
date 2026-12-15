import { describe, expect, it } from "vitest";

import { clueSentence, decodeMask, roleCardText, slotCategory, slotOwner, caseText } from "@/game/clues";
import { SUSPECTS, TOOLS, ROOMS, categoryItems } from "@/game/constants";

// Reference layout: tools/clue-scheme/src/scheme.ts (LAYOUT).
const REFERENCE_CATEGORIES = [0, 0, 1, 2, 1, 1, 0, 2, 2, 2, 0, 1];

describe("slot layout", () => {
  it("matches the reference scheme", () => {
    for (let slot = 0; slot < 12; slot++) {
      expect(slotCategory(slot)).toBe(REFERENCE_CATEGORIES[slot]);
      expect(slotOwner(slot)).toBe(Math.floor(slot / 4));
    }
  });
});

describe("clue sentences (spec 003 req. 15)", () => {
  it("say the two candidates of every two-value mask in every category", () => {
    const nouns = ["suspect", "tool", "room"] as const;
    for (const category of [0, 1, 2] as const) {
      const items = categoryItems(category);
      for (let a = 0; a < 4; a++) {
        for (let b = a + 1; b < 4; b++) {
          const mask = (1 << a) | (1 << b);
          expect(decodeMask(mask)).toEqual([a, b]);
          expect(clueSentence(category, mask)).toBe(
            `The ${nouns[category]} is ${items[a]!.phrase} or ${items[b]!.phrase}.`,
          );
        }
      }
    }
  });
  it("reads well for the example in DESIGN.md", () => {
    expect(clueSentence(1, (1 << 2) | (1 << 3))).toBe("The tool is the rope or the bolt cutter.");
  });
  it("refuses masks that are not exactly two values", () => {
    for (const mask of [0, 1, 7, 15, 16]) expect(() => clueSentence(0, mask)).toThrow();
  });
});

describe("role card (Mole mode)", () => {
  it("255 means honest", () => {
    expect(roleCardText(255)).toEqual({ mole: false, text: "You are an honest detective." });
  });
  it("0..63 means mole and names the case", () => {
    for (let code = 0; code < 64; code++) {
      const s = code >> 4;
      const t = (code >> 2) & 3;
      const r = code & 3;
      expect(roleCardText(code)).toEqual({
        mole: true,
        text: `You are the mole. The case: ${caseText(s, t, r)}.`,
      });
    }
    expect(caseText(0, 2, 3)).toBe(`${SUSPECTS[0]!.name} with ${TOOLS[2]!.phrase} in ${ROOMS[3]!.phrase}`);
  });
  it("refuses other values", () => {
    expect(() => roleCardText(64)).toThrow();
  });
});
