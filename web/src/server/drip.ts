// Server only: the gas drip decision (spec 003 req. 9, research R11). Dependencies are injected so the rules are
// testable without the network.
import { parseEther, type Address, type Hex } from "viem";

import type { DripStatus } from "@/drip/types";
import { SEPOLIA_CHAIN_ID } from "@/game/constants";

export interface DripDeps {
  chainId(): Promise<number>;
  balance(a: Address): Promise<bigint>;
  dripWallet: Address;
  reserve(a: Address, amountWei: bigint, capWei: bigint): Promise<"reserved" | "already" | "cap">;
  /** Records the transfer's hash before it is broadcast. */
  record(a: Address, tx: Hex): Promise<void>;
  /** Gives back a reservation whose transfer never went out (no hash yet, or the named one). */
  release(a: Address, tx?: Hex): Promise<void>;
  /** The drip wallet's single-sender lease (true when taken); held from signing until the broadcast. */
  lease(holder: string): Promise<boolean>;
  unlease(holder: string): Promise<void>;
  /** Signs a transfer with the wallet's next nonce, without sending it. */
  sign(to: Address, amountWei: bigint): Promise<{ hash: Hex; raw: Hex }>;
  broadcast(raw: Hex): Promise<void>;
  /** Waits for the receipt: true only when this very transaction was mined, succeeded and paid `to` `amountWei`. */
  confirm(hash: Hex, to: Address, amountWei: bigint): Promise<boolean>;
  pause?(ms: number): Promise<void>;
  clock?(): number;
}

export interface DripConfig {
  amountWei: bigint; // sent once per address
  dailyCapWei: bigint; // all drips of one UTC day
  thresholdWei: bigint; // no drip if the wallet already has this much
  floorWei: bigint; // the drip wallet keeps at least this much for network fees
}

export function dripConfig(env: Record<string, string | undefined>): DripConfig {
  const amountWei = parseEther(env.DRIP_AMOUNT_ETH || "0.002");
  return {
    amountWei,
    dailyCapWei: parseEther(env.DRIP_DAILY_CAP_ETH || "0.02"),
    thresholdWei: amountWei / 2n,
    floorWei: parseEther("0.001"),
  };
}

export class WrongChain extends Error {}
export class DripBusy extends Error {}

const LEASE_TRIES = 20; // about 20 seconds of waiting for another transfer to go out
export const LEASE_SECONDS = 60; // must match the lease asked for in drip-deps.ts
/** A transfer is broadcast only this soon after the lease was taken, well before it expires (nonce safety). */
export const BROADCAST_WITHIN_MS = 30_000;

export async function runDrip(deps: DripDeps, cfg: DripConfig, to: Address): Promise<{ status: DripStatus; tx?: Hex }> {
  if ((await deps.chainId()) !== SEPOLIA_CHAIN_ID) throw new WrongChain("not Sepolia");
  if ((await deps.balance(to)) >= cfg.thresholdWei) return { status: "not-needed" };
  if ((await deps.balance(deps.dripWallet)) < cfg.amountWei + cfg.floorWei) return { status: "empty" };
  const reserved = await deps.reserve(to, cfg.amountWei, cfg.dailyCapWei);
  if (reserved !== "reserved") return { status: reserved };
  const holder = crypto.randomUUID();
  const pause = deps.pause ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const clock = deps.clock ?? (() => Date.now());
  let leasedAt: number | null = null;
  for (let i = 0; i < LEASE_TRIES && leasedAt === null; i++) {
    // The lease may start as soon as the request reaches the database: count from before asking, not from the
    // answer, which can arrive late.
    const asked = clock();
    if (await deps.lease(holder).catch(() => false)) leasedAt = asked;
    else await pause(1000);
  }
  if (leasedAt === null) {
    await deps.release(to);
    throw new DripBusy("another transfer is going out");
  }
  let tx: Hex;
  try {
    let raw: Hex;
    try {
      ({ hash: tx, raw } = await deps.sign(to, cfg.amountWei));
    } catch (e) {
      await deps.release(to); // nothing signed, nothing sent
      throw e;
    }
    try {
      await deps.record(to, tx);
    } catch (e) {
      await deps.release(to, tx).catch(() => undefined); // not broadcast: give back, whether or not the hash landed
      throw e;
    }
    // A process that stalled until its lease could have expired must not broadcast: another one may hold the same
    // nonce by now. Nothing was sent, so the reservation goes back.
    if (clock() - leasedAt > BROADCAST_WITHIN_MS) {
      await deps.release(to, tx);
      throw new DripBusy("the transfer took too long to prepare");
    }
    // From here on the transfer may be out, even when broadcasting reports an error: the reservation always stays,
    // so an address is never dripped twice.
    await deps.broadcast(raw);
  } finally {
    await deps.unlease(holder).catch(() => undefined);
  }
  if (!(await deps.confirm(tx, to, cfg.amountWei))) throw new Error("the drip transfer did not succeed");
  return { status: "sent", tx };
}
