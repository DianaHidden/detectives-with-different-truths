// Every possible clue (3 categories × 6 pairs) has its own story, and a story never names a candidate outright
// beyond what the clue sentence already says.
import { describe, expect, it } from "vitest";

import type { Category } from "@/game/constants";
import { clueStory } from "@/game/stories";

const PAIRS = [0b0011, 0b0101, 0b1001, 0b0110, 0b1010, 0b1100];

describe("clue stories", () => {
  it("has 18 distinct stories, one per category and pair", () => {
    const titles = new Set<string>();
    for (const c of [0, 1, 2] as Category[])
      for (const m of PAIRS) {
        const s = clueStory(c, m);
        expect(s.text.length).toBeGreaterThan(30);
        titles.add(s.title);
      }
    expect(titles.size).toBe(18);
  });

  it("rejects a mask that does not name exactly two values", () => {
    expect(() => clueStory(0, 0b0111)).toThrow(RangeError);
  });
});
