// How a seat is named on screen: the stub's account names, otherwise a short address.
import type { Address } from "viem";

import { DETECTIVES } from "./constants";
import { DEV_ACCOUNTS } from "./dev-accounts";

export function shortAddress(a: string): string {
  return `${a.slice(0, 6)}…${a.slice(-4)}`;
}

export function playerName(a: Address | null | undefined): string {
  if (a === null || a === undefined) return "Empty seat";
  const dev = DEV_ACCOUNTS.find((d) => d.address.toLowerCase() === a.toLowerCase());
  return dev !== undefined ? dev.name.replace(" (outsider)", "") : shortAddress(a);
}

export function sameAddress(a: string | null | undefined, b: string | null | undefined): boolean {
  return a != null && b != null && a.toLowerCase() === b.toLowerCase();
}

/** Each seat has its own detective (owner decision 2026-12-14): seat 1 Lea, seat 2 Max, seat 3 Kai. */
export function seatName(seat: number): string {
  return DETECTIVES[seat]?.name ?? `Seat ${seat + 1}`;
}

export function seatImage(seat: number): string {
  return DETECTIVES[seat]?.image ?? "item-question.png";
}

/** The detective's name for an address seated at this table, otherwise a short address. */
export function nameAtTable(seats: readonly (Address | null)[], a: Address | null | undefined): string {
  const i = seats.findIndex((s) => sameAddress(s, a));
  return i < 0 ? playerName(a) : seatName(i);
}
