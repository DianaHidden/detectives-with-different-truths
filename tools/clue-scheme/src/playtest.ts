// Paper playtest kit for the "Mole" mode
//. One game per file: three hands, three role notes (the mole's note
// carries the case) and a facilitator key. Uses the approved generator from scheme.ts unchanged.
//
// Usage: node src/playtest.ts [--games 10] [--seed 2026] [--out playtest]
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { ALL_CASES, PERMUTATIONS, SLOTS, decodeMask, generate } from "./scheme.ts";
import type { Case, Category, Clue, Config, Permutation, Value } from "./types.ts";

// Contract mapping, reference/illustration-assets.md "Contract mapping".
const NAMES: Readonly<Record<Category, readonly [string, string, string, string]>> = {
  0: ["Rose", "the Doctor", "Theo", "Al"],
  1: ["the lock picks", "the ladder", "the rope", "the bolt cutter"],
  2: ["the library", "the kitchen", "the greenhouse", "the cellar"],
};
const CATEGORY_WORD: Readonly<Record<Category, string>> = { 0: "suspect", 1: "tool", 2: "room" };
const SEATS = ["Detective 1", "Detective 2", "Detective 3"] as const;

/** mulberry32: small seeded PRNG, enough for a paper playtest (not for the contract). */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rand: () => number, items: readonly T[]): T {
  const item = items[Math.floor(rand() * items.length)];
  if (item === undefined) throw new Error("empty list");
  return item;
}

function name(category: Category, v: Value): string {
  return NAMES[category][v];
}

function cardText(clue: Clue): string {
  const [x, y] = decodeMask(clue.mask);
  if (x === undefined || y === undefined) throw new Error("mask must have two values");
  return `The ${CATEGORY_WORD[clue.category]} is ${name(clue.category, x)} or ${name(clue.category, y)}.`;
}

function caseText(c: Case): string {
  const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
  return `${cap(name(0, c.suspect))}, with ${name(1, c.tool)}, in ${name(2, c.room)}`;
}

function gameFile(n: number, config: Config, mole: number, accusations: string): string {
  const clues = generate(config);
  const cut = "\n---\n✂ cut here\n---\n";
  const parts: string[] = [];
  parts.push(`# Playtest game ${String(n).padStart(2, "0")} — Mole\n`);
  parts.push(
    "Print, cut along the lines, give each player their hand and their role note face down. " +
      "The facilitator keeps the key folded until the end. Rules: `tools/clue-scheme/playtest/README.md`.\n",
  );
  parts.push(`Accusations for this table: ${accusations}. Timer: 15 minutes.`);
  for (let d = 0; d < 3; d++) {
    const seat = SEATS[d] ?? `Detective ${d + 1}`;
    const lines = [`## ${seat}: your hand`, "", "Exactly one card in the whole game is false. It may be yours.", ""];
    for (let i = 4 * d; i < 4 * d + 4; i++) {
      const clue = clues[i];
      if (clue !== undefined) lines.push(`- Card ${i - 4 * d + 1}: ${cardText(clue)}`);
    }
    parts.push(cut + lines.join("\n"));
  }
  for (let d = 0; d < 3; d++) {
    const seat = SEATS[d] ?? `Detective ${d + 1}`;
    const note =
      d === mole
        ? [
            `## ${seat}: role note (secret)`,
            "",
            "**You are the mole.**",
            "",
            `The case is: **${caseText(config.case)}**.`,
            "",
            "You win if the table uses up its accusations without naming this case, or if time runs out. Never show this note.",
          ]
        : [
            `## ${seat}: role note (secret)`,
            "",
            "**You are an honest detective.**",
            "",
            "One of the other two is the mole and knows the case. You win if the table accuses the true case.",
          ];
    parts.push(cut + note.join("\n"));
  }
  const falseSlot = SLOTS[config.falseSlot];
  const falseSeat = falseSlot === undefined ? "?" : (SEATS[falseSlot.owner] ?? "?");
  const falseCard = falseSlot === undefined ? "?" : String(falseSlot.index - 4 * falseSlot.owner + 1);
  parts.push(
    cut +
      [
        "## Facilitator key (keep folded)",
        "",
        `- Case: ${caseText(config.case)}`,
        `- Mole: ${SEATS[mole] ?? "?"}`,
        `- False card: ${falseSeat}, card ${falseCard}`,
      ].join("\n"),
  );
  return parts.join("\n") + "\n";
}

const { values } = parseArgs({
  options: {
    games: { type: "string", default: "10" },
    seed: { type: "string", default: "2026" },
    out: { type: "string", default: "playtest" },
  },
});
const games = Number(values.games);
const seed = Number(values.seed);
const out = values.out;
const rand = prng(seed);
mkdirSync(out, { recursive: true });
for (let n = 1; n <= games; n++) {
  const perms: readonly [Permutation, Permutation, Permutation] = [
    pick(rand, PERMUTATIONS),
    pick(rand, PERMUTATIONS),
    pick(rand, PERMUTATIONS),
  ];
  const config: Config = {
    case: pick(rand, ALL_CASES),
    permutations: perms,
    falseSlot: Math.floor(rand() * 12),
  };
  const mole = Math.floor(rand() * 3);
  // Half the games with 1 accusation, half with 2, so both settings get tested.
  const accusations = n % 2 === 1 ? "1" : "2";
  writeFileSync(join(out, `game-${String(n).padStart(2, "0")}.md`), gameFile(n, config, mole, accusations));
}
console.log(`Wrote ${games} games to ${out}/ (seed ${seed}).`);
