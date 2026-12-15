// The creator's invite keys, in memory only, for the current visit (spec 003 req. 11). Never stored or sent.
import type { Hex } from "viem";

const keys = new Map<string, Hex>();
const id = (tableId: bigint, seat: 1 | 2) => `${tableId.toString()}:${seat}`;

export function rememberInvite(tableId: bigint, seat: 1 | 2, key: Hex): void {
  keys.set(id(tableId, seat), key);
}

export function recallInvite(tableId: bigint, seat: 1 | 2): Hex | null {
  return keys.get(id(tableId, seat)) ?? null;
}

export function forgetInvites(): void {
  keys.clear();
}
