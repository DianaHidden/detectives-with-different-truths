// GameAdapter over the development stub (research R3). Same interface as the Sepolia adapter; never built for
// production (next.config.ts and src/config.ts).
import { recoverTypedDataAddress, type Address, type Hex } from "viem";

import { ContractError } from "@/chain/errors";
import type {
  AccessEvent,
  CreateTableParams,
  Delegation,
  Encryptor,
  GameAdapter,
  GameView,
  MyCards,
  Seat,
  Triple,
} from "@/chain/types";
import { encodeCase } from "@/game/clues";
import { PASS_CODE, SEPOLIA_CHAIN_ID } from "@/game/constants";
import { joinTypedData, signJoin } from "@/game/invite";

import { STUB_MARKER } from "./deal";
import * as E from "./engine";
import type { StubStore } from "./store";

export const STUB_CONTRACT = "0x5705705705705705705705705705705705705705" as Address;

export interface StubAdapterOptions {
  store: StubStore;
  sender: () => Address | null;
  encryptor: Encryptor;
  latencyMs?: number; // simulated network wait, so waiting states are visible
}

/** The stub's stand-in for the relayer SDK: registers a fresh simulated input on every call. */
export function stubEncryptor(store: StubStore): Encryptor {
  return {
    async encrypt(value, user) {
      const handle = store.mutate((w) => E.registerInput(w, value, user));
      return { handle, inputProof: "0x01" };
    },
  };
}

export class StubAdapter implements GameAdapter {
  readonly kind = "stub" as const;
  readonly contractAddress = STUB_CONTRACT;
  readonly marker = STUB_MARKER;

  constructor(private readonly o: StubAdapterOptions) {}

  private me(): Address {
    const s = this.o.sender();
    if (s === null) throw new ContractError("NotSeated");
    return s;
  }

  private async wait(): Promise<void> {
    const ms = this.o.latencyMs ?? 400;
    if (ms > 0) await new Promise((r) => setTimeout(r, ms));
  }

  private async tx<T>(fn: (w: E.World, ctx: E.Ctx) => T): Promise<T> {
    const sender = this.me();
    await this.wait();
    return this.o.store.mutate((w) => fn(w, this.o.store.ctx(sender)));
  }

  async getGame(tableId: bigint): Promise<GameView | null> {
    return E.viewOf(this.o.store.world(), Number(tableId), this.o.store.tick());
  }

  async delegations(player: Address, others: readonly Address[]): Promise<Delegation[]> {
    return E.delegationsBetween(this.o.store.world(), this.o.store.tick().now, player, others);
  }

  async accessLog(tableId: bigint): Promise<AccessEvent[]> {
    return E.accessLogOf(this.o.store.world(), Number(tableId));
  }

  subscribe(_tableId: bigint, onChange: () => void): () => void {
    return this.o.store.subscribe(onChange);
  }

  async createTable(p: CreateTableParams): Promise<bigint> {
    return BigInt(await this.tx((w, ctx) => E.createTable(w, ctx, p)));
  }

  async joinTable(tableId: bigint, seat: 1 | 2, inviteKey: Hex): Promise<void> {
    const player = this.me();
    const game = await this.getGame(tableId);
    if (game === null) throw new ContractError("WrongState");
    const params = {
      contract: STUB_CONTRACT,
      chainId: SEPOLIA_CHAIN_ID,
      tableId,
      seat,
      inviteVersion: game.table.inviteVersion[seat],
      player,
    };
    const signature = await signJoin(inviteKey, params);
    const signer = await recoverTypedDataAddress({ ...joinTypedData(params), signature });
    await this.tx((w, ctx) => E.joinTable(w, ctx, Number(tableId), seat, signer));
  }

  reissueInvite(tableId: bigint, seat: 1 | 2, newSigner: Address) {
    return this.tx((w, ctx) => E.reissueInvite(w, ctx, Number(tableId), seat, newSigner));
  }
  async abandonTable(tableId: bigint, from?: Address) {
    if (from !== undefined && from.toLowerCase() !== this.me().toLowerCase())
      throw new Error("The wallet changed before this action was sent.");
    return this.tx((w, ctx) => E.abandonTable(w, ctx, Number(tableId)));
  }
  revokeDelegation(delegate: Address) {
    return this.tx((w, ctx) => E.revokeDelegation(w, ctx, delegate));
  }
  drawCase(gameId: bigint) {
    return this.tx((w, ctx) => E.drawCase(w, ctx, Number(gameId)));
  }
  sealClues(gameId: bigint) {
    return this.tx((w, ctx) => E.sealClues(w, ctx, Number(gameId)));
  }

  async decryptMyCards(gameId: bigint): Promise<MyCards> {
    const sender = this.me();
    await this.wait();
    return E.myCards(this.o.store.world(), { sender }, Number(gameId));
  }

  async openRound(gameId: bigint): Promise<void> {
    await this.tx((w, ctx) => E.openRound(w, ctx, Number(gameId)));
  }

  async submit(gameId: bigint, roundId: number, choice: Triple | "pass"): Promise<void> {
    const code = choice === "pass" ? PASS_CODE : encodeCase(choice.suspect, choice.tool, choice.room);
    const { handle, inputProof } = await this.o.encryptor.encrypt(code, this.me()); // fresh input every call
    await this.tx((w, ctx) => E.submit(w, ctx, Number(gameId), roundId, handle, inputProof));
  }

  closeRound(gameId: bigint, roundId: number) {
    return this.tx((w, ctx) => E.closeRound(w, ctx, Number(gameId), roundId));
  }
  proveRound(gameId: bigint, roundId: number) {
    return this.tx((w, ctx) => E.proveRound(w, ctx, Number(gameId), roundId));
  }
  annulRound(gameId: bigint, roundId: number) {
    return this.tx((w, ctx) => E.annulRound(w, ctx, Number(gameId), roundId));
  }

  async accuse(gameId: bigint, triple: Triple): Promise<void> {
    const code = encodeCase(triple.suspect, triple.tool, triple.room);
    const { handle, inputProof } = await this.o.encryptor.encrypt(code, this.me()); // fresh input every call
    await this.tx((w, ctx) => E.accuse(w, ctx, Number(gameId), handle, inputProof));
  }

  resolveAccusation(gameId: bigint, accusationId: number) {
    return this.tx((w, ctx) => E.resolveAccusation(w, ctx, Number(gameId), accusationId));
  }
  cancelAccusation(gameId: bigint, accusationId: number) {
    return this.tx((w, ctx) => E.cancelAccusation(w, ctx, Number(gameId), accusationId));
  }
  reportLeak(gameId: bigint, seat: Seat) {
    return this.tx((w, ctx) => E.reportLeak(w, ctx, Number(gameId), seat));
  }
  finalize(gameId: bigint) {
    return this.tx((w, ctx) => E.finalize(w, ctx, Number(gameId)));
  }
  reveal(gameId: bigint) {
    return this.tx((w, ctx) => E.reveal(w, ctx, Number(gameId)));
  }
  settleLeak(gameId: bigint) {
    return this.tx((w, ctx) => E.settleLeak(w, ctx, Number(gameId)));
  }
}
