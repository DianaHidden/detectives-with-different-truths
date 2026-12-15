// Shared game constants: the contract's value order mapped to names and illustrations
// (reference/illustration-assets.md, "Contract mapping"; data-model.md, "Constants").

export type Category = 0 | 1 | 2; // suspect, tool, room
export type Value = 0 | 1 | 2 | 3;

export interface Item {
  readonly name: string; // short name, e.g. for a picker
  readonly phrase: string; // used inside a sentence
  readonly image: string; // file in public/assets
  readonly alt: string;
}

export const SUSPECTS: readonly Item[] = [
  { name: "Rose", phrase: "Rose", image: "suspect-rose.png", alt: "Rose, a suspect in a coral coat" },
  { name: "Doctor", phrase: "the Doctor", image: "suspect-doctor.png", alt: "The Doctor, a suspect" },
  { name: "Theo", phrase: "Theo", image: "suspect-theo.png", alt: "Theo, a suspect" },
  { name: "Al", phrase: "Al", image: "suspect-al.png", alt: "Al, a suspect" },
];

export const TOOLS: readonly Item[] = [
  { name: "Lock picks", phrase: "the lock picks", image: "tool-picks.png", alt: "A set of lock picks" },
  { name: "Ladder", phrase: "the ladder", image: "tool-ladder.png", alt: "A wooden ladder" },
  { name: "Rope", phrase: "the rope", image: "tool-rope.png", alt: "A coil of rope" },
  { name: "Bolt cutter", phrase: "the bolt cutter", image: "tool-cutter.png", alt: "A bolt cutter" },
];

export const ROOMS: readonly Item[] = [
  { name: "Library", phrase: "the library", image: "room-library.png", alt: "The library, a cutaway room" },
  { name: "Kitchen", phrase: "the kitchen", image: "room-kitchen.png", alt: "The kitchen, a cutaway room" },
  { name: "Greenhouse", phrase: "the greenhouse", image: "room-greenhouse.png", alt: "The greenhouse, a cutaway room" },
  { name: "Cellar", phrase: "the cellar", image: "room-cellar.png", alt: "The cellar, a cutaway room" },
];

export const CATEGORY_NOUNS = ["suspect", "tool", "room"] as const;

export function categoryItems(category: Category): readonly Item[] {
  return category === 0 ? SUSPECTS : category === 1 ? TOOLS : ROOMS;
}

export const DETECTIVES = [
  { name: "Lea", image: "detective-lea.png" },
  { name: "Max", image: "detective-max.png" },
  { name: "Kai", image: "detective-kai.png" },
] as const;

export enum Mode {
  Competition = 0,
  Mole = 1,
}

// stateOf (CaseAndClues.GameState)
export enum GameState {
  None = 0,
  Drawing = 1,
  CaseDrawn = 2,
  Active = 3,
  Ended = 4,
}

export enum Outcome {
  None = 0,
  HonestWin = 1,
  MoleWin = 2,
  TechnicalDraw = 3,
  NoWinner = 4,
  CompetitionWin = 5,
  Abandoned = 6,
}

export enum RoundState {
  None = 0,
  Open = 1,
  Waiting = 2,
  Resolved = 3,
  Annulled = 4,
}

export enum AccState {
  None = 0,
  Pending = 1,
  Resolved = 2,
  Cancelled = 3,
}

export const TIMER = {
  [Mode.Competition]: { min: 600, max: 1200, default: 900 },
  [Mode.Mole]: { min: 1200, max: 1800, default: 1500 },
} as const;

export const ROUND_WINDOW_SECONDS = 120;
export const GRACE_SECONDS = 180;
export const MAX_OPENINGS = 6;
export const FINALITY_BLOCKS = 96;
export const SEPOLIA_BLOCK_SECONDS = 12;
export const HONEST_ROLE_CARD = 255;
export const PASS_CODE = 64; // any value >= 64 is a pass; the contract normalises it
export const SEPOLIA_CHAIN_ID = 11155111;
