// Invite links: one single-use key per free seat, only ever in the link fragment (spec 003 req. 11-12, research R4).
// The key is never logged, stored or sent; callers keep it in memory only.
import type { Address, Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

export interface JoinParams {
  contract: Address;
  chainId: number;
  tableId: bigint;
  seat: 1 | 2;
  inviteVersion: number;
  player: Address;
}

export function newInviteKey(): { key: Hex; signer: Address } {
  const key = generatePrivateKey();
  return { key, signer: privateKeyToAccount(key).address };
}

export function inviteLink(origin: string, tableId: bigint, seat: 1 | 2, key: Hex): string {
  return `${origin}/join/${tableId.toString()}/${seat}#${key}`;
}

const KEY = /^0x[0-9a-fA-F]{64}$/;

/** Reads the key from `location.hash`; returns null for anything that is not a 32-byte hex key. */
export function parseInviteFragment(hash: string): Hex | null {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  return KEY.test(raw) ? (raw as Hex) : null;
}

export function joinTypedData(p: JoinParams) {
  return {
    domain: { name: "DetectivesGame", version: "1", chainId: p.chainId, verifyingContract: p.contract },
    types: {
      Join: [
        { name: "tableId", type: "uint256" },
        { name: "seat", type: "uint8" },
        { name: "inviteVersion", type: "uint32" },
        { name: "player", type: "address" },
      ],
    },
    primaryType: "Join",
    message: { tableId: p.tableId, seat: p.seat, inviteVersion: p.inviteVersion, player: p.player },
  } as const;
}

export function signJoin(key: Hex, p: JoinParams): Promise<Hex> {
  return privateKeyToAccount(key).signTypedData(joinTypedData(p));
}
