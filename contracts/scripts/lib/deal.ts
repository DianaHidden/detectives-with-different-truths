// Review 002-codex-contract (medium): the after-reveal check of a deal as a pure function, so a mismatch
// can fail the Sepolia script (non-zero exit) and be unit-tested without any secret.
export interface Deal {
  /** Revealed suspect, tool, room (0..3). */
  readonly caseValues: readonly [number, number, number];
  /** Revealed false slot (0..11). */
  readonly falseSlot: number;
  /** Category (0 suspect, 1 tool, 2 room) of each slot 0..11. */
  readonly categories: readonly number[];
  /** Clue masks of slots 0..11, as decrypted by their owners after the reveal. */
  readonly clues: readonly number[];
  /** Mole mode: the revealed mole seat and each seat's decrypted role card. */
  readonly mole?: { readonly seat: number; readonly cards: readonly number[] };
}

/** Every mismatch between the deal and the revealed case; empty when the deal is consistent. */
export function dealMismatches(d: Deal): string[] {
  const out: string[] = [];
  if (d.clues.length !== 12 || d.categories.length !== 12) out.push("expected 12 clues and 12 categories");
  for (let slot = 0; slot < Math.min(d.clues.length, d.categories.length); slot++) {
    const mask = d.clues[slot] ?? 0;
    const category = d.categories[slot] ?? -1;
    const truth = d.caseValues[category as 0 | 1 | 2];
    let bits = 0;
    for (let b = 0; b < 8; b++) bits += (mask >> b) & 1;
    if (bits !== 2 || mask > 15) out.push(`slot ${slot}: not a two-candidate mask`);
    if (truth === undefined) {
      out.push(`slot ${slot}: unknown category`);
      continue;
    }
    const holdsTruth = ((mask >> truth) & 1) === 1;
    if (holdsTruth !== (slot !== d.falseSlot))
      out.push(`slot ${slot}: truth ${holdsTruth ? "present in the false" : "missing from a true"} clue`);
  }
  if (d.mole !== undefined) {
    const code = d.caseValues[0] * 16 + d.caseValues[1] * 4 + d.caseValues[2];
    d.mole.cards.forEach((card, seat) => {
      const want = seat === d.mole?.seat ? code : 255;
      if (card !== want) out.push(`seat ${seat}: role card does not match`);
    });
  }
  return out;
}
