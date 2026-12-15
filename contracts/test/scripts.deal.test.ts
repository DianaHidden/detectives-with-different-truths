// Review 002-codex-contract (medium): the Sepolia script's after-reveal check reports every mismatch,
// so the script can exit non-zero. Synthetic deals only; no secret is involved.
import { expect } from "chai";

import { type Deal, dealMismatches } from "../scripts/lib/deal";

const CATEGORIES = [0, 0, 1, 2, 1, 1, 0, 2, 2, 2, 0, 1];

/** A consistent deal: case (1, 2, 3); true clues hold the truth plus a wrong value; slot 5 is false. */
function consistent(): Deal {
  const caseValues: [number, number, number] = [1, 2, 3];
  const falseSlot = 5;
  const clues = CATEGORIES.map((category, slot) => {
    const truth = caseValues[category as 0 | 1 | 2];
    const wrong = (truth + 1) % 4;
    return slot === falseSlot ? (1 << wrong) | (1 << ((truth + 2) % 4)) : (1 << truth) | (1 << wrong);
  });
  return {
    caseValues,
    falseSlot,
    categories: CATEGORIES,
    clues,
    mole: { seat: 1, cards: [255, 1 * 16 + 2 * 4 + 3, 255] },
  };
}

describe("scripts: after-reveal deal check", function () {
  it("a consistent deal has no mismatch", function () {
    expect(dealMismatches(consistent())).to.deep.equal([]);
  });

  it("reports a true clue without the truth, a false clue with it, a malformed mask and a wrong role card", function () {
    const d = consistent();
    const clues = [...d.clues];
    clues[0] = 0b1100; // slot 0 (suspect 1) loses the truth
    clues[5] = 0b0110; // the false slot now holds the truth (tool 2)
    clues[7] = 0b0111; // three candidates
    const bad: Deal = { ...d, clues, mole: { seat: 1, cards: [255, 255, 255] } };
    const found = dealMismatches(bad);
    expect(found.some((m) => m.startsWith("slot 0"))).to.equal(true);
    expect(found.some((m) => m.startsWith("slot 5"))).to.equal(true);
    expect(found.some((m) => m.startsWith("slot 7"))).to.equal(true);
    expect(found.some((m) => m.startsWith("seat 1"))).to.equal(true);
  });
});
