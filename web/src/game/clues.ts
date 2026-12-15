// Clue cards and role cards in plain words (spec 003 req. 15). Only the player's own decrypted values reach here.
import {
  CATEGORY_NOUNS,
  HONEST_ROLE_CARD,
  ROOMS,
  SUSPECTS,
  TOOLS,
  categoryItems,
  type Category,
  type Value,
} from "./constants";

// Slot layout of the clue scheme (tools/clue-scheme/src/scheme.ts, LAYOUT): slot -> category; owner = slot / 4.
const SLOT_CATEGORY: readonly Category[] = [0, 0, 1, 2, 1, 1, 0, 2, 2, 2, 0, 1];

export function slotCategory(slot: number): Category {
  const c = SLOT_CATEGORY[slot];
  if (c === undefined) throw new RangeError("slot out of range");
  return c;
}

export function slotOwner(slot: number): 0 | 1 | 2 {
  if (slot < 0 || slot > 11 || !Number.isInteger(slot)) throw new RangeError("slot out of range");
  return Math.floor(slot / 4) as 0 | 1 | 2;
}

/** Values allowed by a 4-bit mask, ascending. */
export function decodeMask(mask: number): Value[] {
  return ([0, 1, 2, 3] as const).filter((v) => (mask >> v) & 1);
}

export function clueSentence(category: Category, mask: number): string {
  const values = decodeMask(mask);
  if (mask < 0 || mask > 15 || values.length !== 2) throw new RangeError("a clue names exactly two values");
  const items = categoryItems(category);
  return `The ${CATEGORY_NOUNS[category]} is ${items[values[0]!]!.phrase} or ${items[values[1]!]!.phrase}.`;
}

export function caseText(suspect: number, tool: number, room: number): string {
  return `${SUSPECTS[suspect]!.name} with ${TOOLS[tool]!.phrase} in ${ROOMS[room]!.phrase}`;
}

export function decodeCaseCode(code: number): { suspect: Value; tool: Value; room: Value } {
  if (!Number.isInteger(code) || code < 0 || code > 63) throw new RangeError("case code out of range");
  return { suspect: (code >> 4) as Value, tool: ((code >> 2) & 3) as Value, room: (code & 3) as Value };
}

export function encodeCase(suspect: number, tool: number, room: number): number {
  return suspect * 16 + tool * 4 + room;
}

export function roleCardText(card: number): { mole: boolean; text: string } {
  if (card === HONEST_ROLE_CARD) return { mole: false, text: "You are an honest detective." };
  const c = decodeCaseCode(card);
  return { mole: true, text: `You are the mole. The case: ${caseText(c.suspect, c.tool, c.room)}.` };
}
