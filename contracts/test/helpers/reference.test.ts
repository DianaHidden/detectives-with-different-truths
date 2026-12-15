import { expect } from "chai";

import { PERMUTATIONS, SLOTS, decodeMask, generate, satisfies } from "./reference";

describe("reference generator (tools/clue-scheme) is usable from contract tests", function () {
  it("generates 12 two-value clues with exactly the false slot not containing the case", function () {
    const permutation = PERMUTATIONS[0];
    if (permutation === undefined) throw new Error("missing permutation");
    const config = {
      case: { suspect: 2, tool: 1, room: 3 },
      permutations: [permutation, permutation, permutation],
      falseSlot: 7,
    } as const;
    const clues = generate(config);
    expect(clues).to.have.length(12);
    expect(SLOTS).to.have.length(12);
    clues.forEach((clue, i) => {
      expect(decodeMask(clue.mask)).to.have.length(2);
      expect(satisfies(config.case, clue)).to.equal(i !== config.falseSlot);
    });
  });
});
