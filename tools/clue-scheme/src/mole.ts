// "Mole" mode analysis (docs/game-rules.md, Mole). One of the 3 detectives is secretly
// the mole (uniform, independent of the deal). Exhaustive over every configuration (165,888) and
// every mole seat (3): how many cases remain for the honest pair, and how often the honest side wins
// with 1 or 2 accusations.
//
// Accusation rule ("2 of 3"): an accusation is made when two different detectives have submitted the
// same triple. Submissions are encrypted; the chain shows only that two matched. The mole never helps
// the honest side to a correct match.
//
// Honest strategies modelled:
//  1. Pair, optimal: the two honest detectives trust each other, share their 8 cards, know the
//     generator, agree on the most likely case(s) and both submit it. The mole can neither block nor
//     cause their match, so the 2-of-3 rule changes nothing here. With 2 accusations the best pair of
//     guesses is the two most likely cases (a wrong accusation only rules out that one case).
//  2. Pair, naive: as 1, but they intersect their cards and pick at random from the cases that fit all
//     8 (or, if the 8 contradict, from the cases violating at most 1 of them).
//  3. No trust, mole passive: each honest detective uses only their own 4 cards and submits a most
//     likely case for that hand (ties broken at random), re-submitting at random until two submissions
//     match. The first match is then uniform over the intersection of the two tie sets. Not counted:
//     the mole's own attempts to match.
//  4. No trust, mole sees the submissions (for example the honest detectives say them out loud): the
//     mole matches any wrong honest submission at once, which burns an accusation.
// Under 2 of 3 a single honest detective can never accuse alone, so the old "one honest detective
// trusting nobody" line (1/6 and 1/3) is replaced by 3 and 4.
import { allConfigs } from "./enumerate.ts";
import { ALL_CASES, SLOTS, caseIndex, generate, valueIn } from "./scheme.ts";
import type { Clue } from "./types.ts";

const SEATS = [0, 1, 2] as const;

function popcount(n: number): number {
  let x = n;
  let c = 0;
  while (x !== 0) {
    x &= x - 1;
    c++;
  }
  return c;
}

function bump(h: Map<number, number>, k: number): void {
  h.set(k, (h.get(k) ?? 0) + 1);
}

function histText(h: Map<number, number>, total: number): string {
  return [...h.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([k, n]) => `${k} cases: ${n} (${((100 * n) / total).toFixed(1)}%)`)
    .join("; ");
}

function soloKey(clues: readonly Clue[], d: number): number {
  let key = d;
  for (let i = 4 * d; i < 4 * d + 4; i++) key = key * 16 + (clues[i]?.mask ?? 0);
  return key;
}

function pairKey(clues: readonly Clue[], mole: number): number {
  let key = mole;
  for (let i = 0; i < 12; i++) {
    if (SLOTS[i]?.owner !== mole) key = key * 16 + (clues[i]?.mask ?? 0);
  }
  return key;
}

/**
 * Strategy 4: honest A and B pick uniformly from their tie sets each round; if either picks a wrong
 * case the mole matches it (A's first), the accusation is burned and that case is ruled out publicly.
 */
function winAgainstWatchingMole(ta: readonly number[], tb: readonly number[], truth: number, k: number): number {
  if (k === 0 || ta.length === 0 || tb.length === 0) return 0;
  let total = 0;
  for (const a of ta) {
    for (const b of tb) {
      if (a === truth && b === truth) {
        total += 1;
      } else {
        const burned = a !== truth ? a : b;
        total += winAgainstWatchingMole(
          ta.filter((x) => x !== burned),
          tb.filter((x) => x !== burned),
          truth,
          k - 1,
        );
      }
    }
  }
  return total / (ta.length * tb.length);
}

export interface Odds {
  readonly one: number;
  readonly two: number;
}

export interface MoleResults {
  readonly games: number;
  readonly falseWithPairShare: number;
  readonly allEightFit: Map<number, number>;
  readonly atMostOneViolation: Map<number, number>;
  readonly schemeAware: Map<number, number>;
  readonly soloTieSizes: Map<number, number>;
  readonly pairOptimal: Odds;
  /** Naive pair with a sensible second step (after a wrong first guess, pick from what is left). */
  readonly pairNaive: Odds;
  /** Older naive model: second guess only from the initial set (kept for comparison). */
  readonly pairNaiveFixedSet: Odds;
  readonly noTrustPassive: Odds;
  readonly noTrustWatched: Odds;
  /** Superseded by the 2-of-3 rule: one honest detective accusing alone from own cards. */
  readonly soloAloneOld: Odds;
}

export function analyseMole(): MoleResults {
  // Pass 1: scheme-aware posteriors (counts of true case per view).
  const pairViews = new Map<number, Int32Array>();
  const soloViews = new Map<number, Int32Array>();
  const add = (m: Map<number, Int32Array>, key: number, truth: number): void => {
    const counts = m.get(key) ?? new Int32Array(64);
    counts[truth] = (counts[truth] ?? 0) + 1;
    m.set(key, counts);
  };
  for (const config of allConfigs()) {
    const clues = generate(config);
    const truth = caseIndex(config.case);
    for (const d of SEATS) {
      add(soloViews, soloKey(clues, d), truth);
      add(pairViews, pairKey(clues, d), truth);
    }
  }

  // Most likely cases per solo view (tie set).
  const soloTop = new Map<number, number[]>();
  const soloTieSizes = new Map<number, number>();
  let soloAlone1 = 0;
  let soloAlone2 = 0;
  let soloMass = 0;
  for (const [key, counts] of soloViews) {
    const max = Math.max(...counts);
    const top: number[] = [];
    counts.forEach((n, ci) => {
      if (n === max) top.push(ci);
    });
    soloTop.set(key, top);
    const sorted = [...counts].filter((n) => n > 0).sort((a, b) => b - a);
    soloAlone1 += sorted[0] ?? 0;
    soloAlone2 += (sorted[0] ?? 0) + (sorted[1] ?? 0);
    soloMass += sorted.reduce((a, b) => a + b, 0);
  }

  let pairTop1 = 0;
  let pairTop2 = 0;
  const schemeAware = new Map<number, number>();
  for (const counts of pairViews.values()) {
    const sorted = [...counts].filter((n) => n > 0).sort((a, b) => b - a);
    pairTop1 += sorted[0] ?? 0;
    pairTop2 += (sorted[0] ?? 0) + (sorted[1] ?? 0);
    schemeAware.set(sorted.length, (schemeAware.get(sorted.length) ?? 0) + sorted.reduce((a, b) => a + b, 0));
  }

  // Pass 2: per game.
  let games = 0;
  let falseWithPair = 0;
  const allEightFit = new Map<number, number>();
  const atMostOneViolation = new Map<number, number>();
  let naive1 = 0;
  let naive2 = 0;
  let naiveFixed2 = 0;
  let passive1 = 0;
  let passive2 = 0;
  let watched1 = 0;
  let watched2 = 0;
  const violations = new Int32Array(64);

  for (const config of allConfigs()) {
    const clues = generate(config);
    const truth = caseIndex(config.case);
    for (const c of ALL_CASES) {
      let v = 0;
      clues.forEach((clue, i) => {
        if (((clue.mask >> valueIn(c, clue.category)) & 1) === 0) v |= 1 << i;
      });
      violations[caseIndex(c)] = v;
    }
    const falseOwner = SLOTS[config.falseSlot]?.owner;

    for (const mole of SEATS) {
      games++;
      if (falseOwner !== mole) falseWithPair++;
      const [a, b] = SEATS.filter((d) => d !== mole);
      if (a === undefined || b === undefined) throw new Error("two honest seats expected");
      const pm = (0xf << (4 * a)) | (0xf << (4 * b));

      const allList: number[] = [];
      const oneList: number[] = [];
      for (let ci = 0; ci < 64; ci++) {
        const n = popcount((violations[ci] ?? 0xfff) & pm);
        if (n === 0) allList.push(ci);
        if (n <= 1) oneList.push(ci);
      }
      bump(allEightFit, allList.length);
      bump(atMostOneViolation, oneList.length);
      // Naive pair: first guess uniform from the cases fitting all 8 cards (or, if none, from those
      // violating at most 1). After a wrong first guess g: pick uniformly from the rest of that set; if
      // nothing is left, from the cases violating at most 1 card, minus g.
      const pool1 = allList.length > 0 ? allList : oneList;
      const hit = (pool: readonly number[]): number => (pool.includes(truth) ? 1 / pool.length : 0);
      const first = hit(pool1);
      let second = 0;
      for (const g of pool1) {
        if (g === truth) continue;
        const rest = pool1.filter((x) => x !== g);
        const pool2 = rest.length > 0 ? rest : oneList.filter((x) => x !== g);
        second += hit(pool2) / pool1.length;
      }
      naive1 += first;
      naive2 += first + second;
      naiveFixed2 += pool1.includes(truth) ? Math.min(2, pool1.length) / pool1.length : 0;

      const ta = soloTop.get(soloKey(clues, a)) ?? [];
      const tb = soloTop.get(soloKey(clues, b)) ?? [];
      bump(soloTieSizes, ta.length);
      const inter = ta.filter((x) => tb.includes(x));
      if (inter.includes(truth)) {
        passive1 += 1 / inter.length;
        passive2 += Math.min(2, inter.length) / inter.length;
      }
      watched1 += winAgainstWatchingMole(ta, tb, truth, 1);
      watched2 += winAgainstWatchingMole(ta, tb, truth, 2);
    }
  }

  return {
    games,
    falseWithPairShare: falseWithPair / games,
    allEightFit,
    atMostOneViolation,
    schemeAware,
    soloTieSizes,
    pairOptimal: { one: pairTop1 / games, two: pairTop2 / games },
    pairNaive: { one: naive1 / games, two: naive2 / games },
    pairNaiveFixedSet: { one: naive1 / games, two: naiveFixed2 / games },
    noTrustPassive: { one: passive1 / games, two: passive2 / games },
    noTrustWatched: { one: watched1 / games, two: watched2 / games },
    soloAloneOld: { one: soloAlone1 / soloMass, two: soloAlone2 / soloMass },
  };
}

// ---------------------------------------------------------------------------------------------
// Round-based accusations. A round: each seat submits one
// encrypted triple, immutable; the public result is only 0 (no agreement), 1 (agreement, correct) or
// 2 (agreement, wrong). A round without agreement does not use an accusation. R = rounds that fit
// before the deadline.
// No-trust honest model: every round each honest detective submits a uniformly random case from the
// most likely set of their own hand, with no memory between rounds (conservative: they never learn
// from earlier results). Per-round probabilities are then constant and the win chance is exact by
// dynamic programming: V(r, k) = pWin + pBurn * V(r-1, k-1) + pNone * V(r-1, k).
// Mole strategies: passive (never matches); "Codex heuristic" (always submits the true case with its own
// category replaced by c, the value missing from its two expert cards: wrong, and in both honest
// most-likely sets when their cards are true); omniscient (knows both honest most-likely sets and
// submits the wrong case that maximises the chance of a match: a worst-case bound).

export interface RoundOdds {
  readonly rounds: number;
  readonly passive: number;
  readonly codexMole: number;
  readonly omniscientMole: number;
}

function roundValue(pWin: number, pBurn: number, rounds: number, accusations: number): number {
  const pNone = 1 - pWin - pBurn;
  const cap = Number.isFinite(rounds) ? rounds : 4000;
  let prev = new Float64Array(accusations + 1); // V(r-1, k), r = 0: all zero
  for (let r = 1; r <= cap; r++) {
    const cur = new Float64Array(accusations + 1);
    for (let k = 1; k <= accusations; k++) {
      cur[k] = pWin + pBurn * (prev[k - 1] ?? 0) + pNone * (prev[k] ?? 0);
    }
    prev = cur;
  }
  return prev[accusations] ?? 0;
}

/** Per-round chances for honest picks uniform on ta, tb and a mole submission x (-1 = none). */
function roundChances(ta: readonly number[], tb: readonly number[], truth: number, x: number): [number, number] {
  let win = 0;
  let burn = 0;
  for (const a of ta) {
    for (const b of tb) {
      if (a === b) {
        if (a === truth) win++;
        else burn++;
      } else if (x >= 0 && x !== truth && (x === a || x === b)) {
        burn++;
      }
    }
  }
  const n = ta.length * tb.length;
  return [win / n, burn / n];
}

export function analyseRounds(roundsList: readonly number[], accusations: number): RoundOdds[] {
  const soloViews = new Map<number, Int32Array>();
  for (const config of allConfigs()) {
    const clues = generate(config);
    const truth = caseIndex(config.case);
    for (const d of SEATS) {
      const key = soloKey(clues, d);
      const counts = soloViews.get(key) ?? new Int32Array(64);
      counts[truth] = (counts[truth] ?? 0) + 1;
      soloViews.set(key, counts);
    }
  }
  const soloTop = new Map<number, number[]>();
  for (const [key, counts] of soloViews) {
    const max = Math.max(...counts);
    const top: number[] = [];
    counts.forEach((n, ci) => {
      if (n === max) top.push(ci);
    });
    soloTop.set(key, top);
  }

  const sums = roundsList.map(() => ({ passive: 0, codex: 0, omni: 0 }));
  let games = 0;
  for (const config of allConfigs()) {
    const clues = generate(config);
    const truth = caseIndex(config.case);
    for (const mole of SEATS) {
      games++;
      const [a, b] = SEATS.filter((d) => d !== mole);
      if (a === undefined || b === undefined) throw new Error("two honest seats expected");
      const ta = soloTop.get(soloKey(clues, a)) ?? [];
      const tb = soloTop.get(soloKey(clues, b)) ?? [];

      // Codex heuristic: c of the mole's category = the value missing from its two expert cards.
      const expertUnion = (clues[4 * mole]?.mask ?? 0) | (clues[4 * mole + 1]?.mask ?? 0);
      const c = [0, 1, 2, 3].find((v) => ((expertUnion >> v) & 1) === 0) ?? 0;
      const caseVals = [config.case.suspect, config.case.tool, config.case.room];
      caseVals[mole] = c as 0 | 1 | 2 | 3;
      const xCodex = (caseVals[0] ?? 0) * 16 + (caseVals[1] ?? 0) * 4 + (caseVals[2] ?? 0);

      // Omniscient: the wrong candidate with the highest per-round burn chance.
      let bestX = -1;
      let bestBurn = -1;
      for (const x of new Set([...ta, ...tb])) {
        if (x === truth) continue;
        const [, burn] = roundChances(ta, tb, truth, x);
        if (burn > bestBurn) {
          bestBurn = burn;
          bestX = x;
        }
      }

      const [pW, pBpassive] = roundChances(ta, tb, truth, -1);
      const [, pBcodex] = roundChances(ta, tb, truth, xCodex);
      const [, pBomni] = roundChances(ta, tb, truth, bestX);
      roundsList.forEach((r, i) => {
        const acc = sums[i];
        if (acc === undefined) return;
        acc.passive += roundValue(pW, pBpassive, r, accusations);
        acc.codex += roundValue(pW, pBcodex, r, accusations);
        acc.omni += roundValue(pW, pBomni, r, accusations);
      });
    }
  }
  return roundsList.map((rounds, i) => ({
    rounds,
    passive: (sums[i]?.passive ?? 0) / games,
    codexMole: (sums[i]?.codex ?? 0) / games,
    omniscientMole: (sums[i]?.omni ?? 0) / games,
  }));
}

// ---------------------------------------------------------------------------------------------
// Balance: mutual trust. p = chance that the two honest detectives trust each other (both pick the
// other honest detective as the one to trust). p is a joint quantity: two honest players watch the same
// chat, so their choices are not independent; only if they were would p = q^2 for individual accuracy q
//. The honest side wins only with mutual trust: an honest
// detective who trusts the mole submits the mole's wrong triple, the mole submits it too, and an
// accusation burns (unfavourable to the honest side: no lucky matches, no refusals). 2 accusations; with
// 6 rounds the round cap does not bind for a pair. a = chance the pair's first guess is right,
// b = chance its second guess is right (unconditional).
//  M1, fixed trust for the game: win = p (a + b).
//  M2, mutual trust re-drawn after a burn (same p): win = p a + p^2 b + (1 - p) p a. Equal to M1 when a = b.

export interface PairGuesses {
  readonly s1: number;
  readonly s2: number;
}

export function pairGuesses(one: number, two: number): PairGuesses {
  return { s1: one, s2: (two - one) / (1 - one) };
}

export function balanceFixed(p: number, g: PairGuesses): number {
  return p * (g.s1 + (1 - g.s1) * g.s2);
}

export function balanceRepick(p: number, g: PairGuesses, accusations = 2): number {
  const s = [g.s1, g.s2];
  const v = (k: number, used: number): number => {
    if (k === 0) return 0;
    const next = s[used] ?? 0;
    return p * (next + (1 - next) * v(k - 1, used + 1)) + (1 - p) * v(k - 1, used);
  };
  return v(accusations, 0);
}

/** Smallest p in [0, 1] with f(p) >= target (f increasing), by bisection; NaN if unreachable. */
export function pFor(target: number, f: (p: number) => number): number {
  if (f(1) < target) return Number.NaN;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (f(mid) >= target) hi = mid;
    else lo = mid;
  }
  return hi;
}

if (import.meta.main) {
  const start = performance.now();
  const r = analyseMole();
  const pct = (x: number): string => `${(100 * x).toFixed(2)}%`;
  const row = (label: string, o: Odds): string => `| ${label} | ${pct(o.one)} | ${pct(o.two)} |`;
  console.log(
    `Games checked: ${r.games.toLocaleString("en-US")} (165,888 configurations x 3 mole seats), ${Math.round(performance.now() - start)} ms`,
  );
  console.log(`False card held by the honest pair: ${pct(r.falseWithPairShare)}`);
  console.log("");
  console.log("Cases left for the honest pair (their 8 cards, mole ignored):");
  console.log(`- fitting all 8 cards: ${histText(r.allEightFit, r.games)}`);
  console.log(`- violating at most 1 of the 8 (false card may be theirs): ${histText(r.atMostOneViolation, r.games)}`);
  console.log(`- scheme-aware (could produce the same 8 cards): ${histText(r.schemeAware, r.games)}`);
  console.log(`Most-likely set from one hand alone (no trust): ${histText(r.soloTieSizes, r.games)}`);
  console.log("");
  console.log("Honest win chance, accusation by 2 of 3 matching encrypted submissions:");
  console.log("");
  console.log("| Honest strategy | 1 accusation | 2 accusations |");
  console.log("|---|---|---|");
  console.log(row("1. Pair trusts each other, optimal (knows the generator)", r.pairOptimal));
  console.log(row("2. Pair trusts each other, naive (intersect cards, pick at random, sensible second step)", r.pairNaive));
  console.log(row("   (older naive model: second guess only from the initial set)", r.pairNaiveFixedSet));
  console.log(row("3. No trust, each submits own best guess, mole passive", r.noTrustPassive));
  console.log(row("4. No trust, mole sees submissions and burns wrong ones", r.noTrustWatched));
  console.log(row("(old, before 2 of 3) one honest detective accusing alone", r.soloAloneOld));

  const rounds = analyseRounds([1, 2, 3, 6, Number.POSITIVE_INFINITY], 2);
  console.log("");
  console.log("Round-based accusations (proposal), 2 accusations, no-trust honest detectives (memoryless):");
  console.log("");
  console.log("| Rounds before the deadline | Mole passive | Mole, Codex heuristic | Mole knows honest sets (worst case) |");
  console.log("|---|---|---|---|");
  for (const o of rounds) {
    const label = Number.isFinite(o.rounds) ? String(o.rounds) : "unlimited";
    console.log(`| ${label} | ${pct(o.passive)} | ${pct(o.codexMole)} | ${pct(o.omniscientMole)} |`);
  }

  const opt = pairGuesses(r.pairOptimal.one, r.pairOptimal.two);
  const nai = pairGuesses(r.pairNaive.one, r.pairNaive.two);
  console.log("");
  console.log("Balance, 2 accusations, 6 rounds. p = chance the two honest detectives trust each other (mutual trust):");
  console.log("");
  console.log("| p | M1 fixed trust, optimal pair | M1, naive pair | M2 re-drawn after a burn, optimal pair | M2, naive pair |");
  console.log("|---|---|---|---|---|");
  for (const p of [0.25, 0.4, 0.5, 0.6, 0.7, 0.75, 0.8, 0.9, 1]) {
    const label = p === 0.25 ? "0.25 (each picks at random, independently)" : String(p);
    console.log(
      `| ${label} | ${pct(balanceFixed(p, opt))} | ${pct(balanceFixed(p, nai))} | ${pct(balanceRepick(p, opt))} | ${pct(balanceRepick(p, nai))} |`,
    );
  }
  const show = (x: number): string => (Number.isNaN(x) ? "unreachable" : x.toFixed(3));
  console.log("");
  console.log(
    `p needed for a 50% honest win: M1 optimal ${show(pFor(0.5, (p) => balanceFixed(p, opt)))}, M1 naive ${show(pFor(0.5, (p) => balanceFixed(p, nai)))}, M2 optimal ${show(pFor(0.5, (p) => balanceRepick(p, opt)))}, M2 naive ${show(pFor(0.5, (p) => balanceRepick(p, nai)))}`,
  );
}
