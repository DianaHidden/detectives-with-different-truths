# Clue scheme and solvability (the central design risk)

## Goal

Players should have to talk. No clue set may let one detective solve the case alone, and the 12 clues together (minus the false one) must pin the case uniquely.

## Case space

Suspect s in {0..3}, tool t in {0..3}, room r in {0..3}. 64 cases.

## Clue types (starting proposal, the first task may change it)

Every clue is about one category and one value, stated as a fact about the true case:

- NOT: "the suspect is not X" (true if X differs from the real value)
- EITHER: "the tool is X or Y" (true if the real value is one of them)
- Same shapes for suspects, tools and rooms.
  A false clue is the same shape but with its truth flipped (for NOT: X equals the real value; for EITHER: neither X nor Y is the real value).

Clue encoding: category (0..2), type (NOT/EITHER), values, all as small encrypted integers per clue. The client decodes and renders a card.

## Generation

1. Draw the case with `randEuint8(4)` three times (exact, uniform, no bias).
2. Draw clue parameters and a false-clue slot (12 slots, owner = slot / 4). `randEuintX` needs a power-of-two bound, so 12 is not directly possible. Options: draw from 16 and reject (needs a loop, costly) or accept a small bias and document it, or use 4 x 4 (owner 0..3 skipping one value is also biased). Choose in the first task and record in the project's decision log. The false-clue slot bias must stay below 0.1% or be eliminated.
3. Build clues without branching on secret values: use `FHE.select`, `FHE.eq`, arithmetic on encrypted values. Complexity limits (HCU) per transaction apply; split generation across transactions if needed.

## Acceptance criteria (tested exhaustively in plain code before any Solidity)

Enumerate every case (64), every legal draw of clue parameters, and every position of the false clue (12). For each, check:

1. **Unique solution.** The true case is the only case that violates at most one clue (that is, consistent with 11 of 12 clues). Equivalent counting form: every wrong value in each category is excluded by at least 2 true clues, so one false clue cannot rescue a wrong case.
2. **No leak through pairs.** Two EITHER clues in the same category with different decoys intersect on the true value; the generator must avoid structures that let one detective's 4 clues alone reveal the case.
3. **No solo solving.** Any single detective's 4 clues leave at least 4 cases standing (tune the number).
4. **Pair is not enough alone, trio is.** Any two detectives together leave at least 2 cases standing even if their clues are all true; all three together (minus the false one) leave exactly 1. If 3 and 4 conflict, 4 wins; report the conflict.
5. **False clue is not self-evident.** A detective cannot tell which of their own clues is false from their own clues alone (no contradiction inside one detective's set).

Run the exhaustive test first. If criteria cannot be met with 12 clues, 3 detectives, 4x4x4, stop: write the evidence (which criteria fail and the best achievable) to the project's open questions and stop. Options for the owner: 5 clues per detective, or a relaxed criterion 3 or 4.

## Output of the first task

- A script (TypeScript or Python) in `contracts/test/` or `tools/` that runs the exhaustive check and prints counts.

## Chosen scheme (spec 001, approved by the owner 2026-12-13)

With a fixed public slot layout, where placing the false clue changes only that one card, the starting
proposal above (a mix of NOT and EITHER) cannot meet criterion 1: with the false clue in any slot, a
category needs exactly 4 clues and all of them EITHER (proof and brute-force lemma:
`tools/clue-scheme/test/lemma.test.ts`). An adaptive deal
(other cards depend on the false position) can escape this;
the owner chose the fixed layout.

- Each category has 4 EITHER clues. Detective k is the expert of category k (0 suspect, 1 tool, 2 room)
  and holds two cards in it with different decoys (they intersect on the true value). The other two
  detectives hold the same single card of that category.
- Per category a uniform random permutation assigns the three wrong values to roles a1, a2, c.
  True card for role r: {true value, r}. False card: a1 -> {a1, a2}, a2 -> {a2, a1}, c -> {c, a1}.
- Each card is stored as a 4-bit mask, so its encoding has no order.
- Slot layout and generator: research R1.2 and `tools/clue-scheme/src/scheme.ts` (reference generator).

Results of the exhaustive check (165,888 configurations): all five criteria pass; solo exactly 4 cases,
pair exactly 2, trio exactly 1. Run:
`cd tools/clue-scheme && npm ci && npm test && npm run report`.
