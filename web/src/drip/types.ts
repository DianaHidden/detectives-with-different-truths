// Gas drip (contracts/game-adapter.md, DripClient; spec 003 req. 9).
import type { Address, Hex } from "viem";

export type DripStatus = "sent" | "not-needed" | "already" | "cap" | "empty";

export interface DripClient {
  readonly kind: "stub" | "http";
  request(address: Address): Promise<{ status: DripStatus; tx?: Hex }>;
}
