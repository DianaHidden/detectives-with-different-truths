// Prints the results table for the 5 criteria of docs/clue-scheme.md (markdown).
import { computeResults, lemmaCensus } from "./criteria.ts";
import type { Histogram } from "./types.ts";

const r = computeResults();
const lemma3 = lemmaCensus(3);
const lemma4 = lemmaCensus(4);

const ok = (pass: boolean): string => (pass ? "PASS" : "FAIL");
const hist = (h: Histogram): string =>
  Object.entries(h)
    .map(([cases, n]) => `${cases} cases: ${n}`)
    .join("; ");

const rows: ReadonlyArray<readonly [string, string, string, string, boolean]> = [
  [
    "1. Unique solution",
    "true case is the only case violating at most 1 of 12 clues",
    "0 failures",
    `${r.c1.failures} failures; every wrong case violates at least ${r.c1.minViolationsOfWrongCase} clues`,
    r.c1.failures === 0 && r.c1.minViolationsOfWrongCase >= 2,
  ],
  [
    "2. No leak through pairs",
    "scheme-aware candidates for one detective; categories pinned by one detective",
    ">= 4 cases",
    `min ${r.c2.soloSchemeAwareMin} cases; pins exactly ${r.c2.minCategoriesPinnedBySolo}..${r.c2.maxCategoriesPinnedBySolo} category (their expert one)`,
    r.c2.soloSchemeAwareMin >= 4 && r.c2.maxCategoriesPinnedBySolo <= 1,
  ],
  [
    "3. No solo solving",
    "cases satisfying one detective's 4 cards (logical) / same view under the generator (scheme-aware)",
    ">= 4 cases",
    `logical min ${r.c3.soloLogicalMin} (max ${r.c3.soloLogicalMax}); scheme-aware min ${r.c3.soloSchemeAwareMin}`,
    r.c3.soloLogicalMin >= 4 && r.c3.soloSchemeAwareMin >= 4,
  ],
  [
    "4. Pair not enough, trio is",
    "pair's 8 cards when the false card is with the third (logical); pair view (scheme-aware); trio = criterion 1",
    "pair >= 2, trio = 1",
    `pair logical min ${r.c4.pairLogicalMinAllTrue} (max ${r.c4.pairLogicalMaxAllTrue}); pair scheme-aware min ${r.c4.pairSchemeAwareMin}; trio ${r.c4.trioMin}..${r.c4.trioMax}`,
    r.c4.pairLogicalMinAllTrue >= 2 && r.c4.pairSchemeAwareMin >= 2 && r.c4.trioMin === 1 && r.c4.trioMax === 1,
  ],
  [
    "5. False card not self-evident",
    "contradiction inside one hand; views that identify the false card or prove it is mine",
    "0 / 0 / 0",
    `${r.c5.contradictions} / ${r.c5.viewsIdentifyingFalseCard} / ${r.c5.viewsProvingFalseIsMine}; every view fits ${r.c5.minHypothesesPerView} of 5 hypotheses`,
    r.c5.contradictions === 0 && r.c5.viewsIdentifyingFalseCard === 0 && r.c5.viewsProvingFalseIsMine === 0,
  ],
];

const lines: string[] = [];
lines.push(`Configurations checked: ${r.configs.toLocaleString("en-US")} (64 cases x 216 permutations x 12 false slots), ${r.runMs} ms`);
lines.push("");
lines.push("| Criterion | Exact check | Threshold | Achieved | Result |");
lines.push("|---|---|---|---|---|");
for (const [name, check, threshold, achieved, pass] of rows) {
  lines.push(`| ${name} | ${check} | ${threshold} | ${achieved} | ${ok(pass)} |`);
}
lines.push("");
lines.push("Details:");
lines.push(`- Solo, logical, cases per hand: ${hist(r.c3.soloLogicalHistogram)}`);
lines.push(`- Solo, allowing one own card to be false: min ${r.c3.soloAtMostOneFalseMin} cases`);
lines.push(`- Solo, scheme-aware: ${r.c3.soloViews} distinct hands, candidates ${r.c3.soloSchemeAwareMin}..${r.c3.soloSchemeAwareMax}`);
lines.push(`- Pair, logical (false card with the third): ${hist(r.c4.pairLogicalHistogramAllTrue)}`);
lines.push(
  `- Pair holding the false card: their 8 cards contradict each other in ${r.c4.pairContradictionWhenFalseInside} of ${r.c4.pairFalseInsideConfigs} cases (then they know one of them holds it)`,
);
lines.push(`- Pair, scheme-aware: ${r.c4.pairViews} distinct views, min ${r.c4.pairSchemeAwareMin} candidates`);
lines.push(
  `- Lemma: 3 clues in a category: ${lemma3.passing} of ${lemma3.total} shapes survive; 4 clues: ${lemma4.passing} of ${lemma4.total} survive, ${lemma4.passingWithNot} of them use NOT`,
);

const allPass = rows.every((row) => row[4]);
lines.push("");
lines.push(allPass ? "ALL CRITERIA PASS" : "SOME CRITERIA FAIL (stop condition 4)");
console.log(lines.join("\n"));
process.exitCode = allPass ? 0 : 1;
