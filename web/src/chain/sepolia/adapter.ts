// GameAdapter over the deployed DetectivesGame on Sepolia (spec 003 req. 2; contracts/game-adapter.md).
// Reads use a public client; writes use the player's wallet (Privy embedded or own) after a chain id check; FHE goes
// through the relayer (fhe.ts). Views carry public data only; my cards are decrypted with my own permit.
// Free RPC plans allow eth_getLogs over a few blocks only (Alchemy free: 10), so the adapter avoids log scans:
// seats before a table is full come from transaction receipts and the server's seats mirror (SeatSource), the
// reveal is detected through the ACL, and only the access log reads logs, in learned chunk sizes.
import {
  BaseError,
  ContractFunctionRevertedError,
  InsufficientFundsError,
  UserRejectedRequestError,
  decodeEventLog,
  type Address,
  type Hex,
  type Log,
  type PublicClient,
  type TransactionReceipt,
  type WalletClient,
} from "viem";

import { detectivesGameAbi } from "@/chain/abi";
import { deployment } from "@/chain/deployment";
import { ContractError } from "@/chain/errors";
import type {
  AccessEvent,
  AccusationView,
  CreateTableParams,
  Delegation,
  GameAdapter,
  GameView,
  MyCards,
  Revealed,
  RoundView,
  Seat,
  Triple,
} from "@/chain/types";
import { encodeCase, slotCategory } from "@/game/clues";
import { AccState, GRACE_SECONDS, Mode, PASS_CODE, RoundState, SEPOLIA_CHAIN_ID, type Value } from "@/game/constants";
import { signJoin } from "@/game/invite";

import { aclAbi, SEPOLIA_ACL } from "./acl";
import type { Fhe } from "./fhe";

type Seats = [Address | null, Address | null, Address | null];

/** Who sits where before a table is full, and the table's creation block (public data, mirrored by the server). */
export interface SeatSource {
  get(tableId: bigint): Promise<{ seats: Seats; createdBlock: bigint | null } | null>;
  /** Asks the mirror to read a confirmed createTable or joinTable transaction. */
  record(tableId: bigint, tx: Hex): Promise<void>;
}

export interface SepoliaAdapterOptions {
  publicClient: PublicClient;
  /** The player's wallet with its account, or null when logged out. */
  wallet: () => Promise<WalletClient | null>;
  fhe: () => Promise<Fhe>;
  seatSource?: SeatSource;
  contract?: Address;
  acl?: Address;
  logChunk?: bigint;
}

const ZERO = "0x0000000000000000000000000000000000000000";

/** Turns viem errors into ContractError with the ABI error name (or a client-side name). */
export function toContractError(e: unknown): unknown {
  if (e instanceof ContractError) return e;
  if (e instanceof BaseError) {
    const reverted = e.walk((x) => x instanceof ContractFunctionRevertedError);
    if (reverted instanceof ContractFunctionRevertedError)
      return new ContractError(reverted.data?.errorName ?? "WrongState");
    if (e.walk((x) => x instanceof UserRejectedRequestError)) return new ContractError("UserRejected");
    if (e.walk((x) => x instanceof InsufficientFundsError)) return new ContractError("InsufficientFunds");
    if (e.walk((x) => x instanceof Error && x.message.includes("WalletChanged")))
      return new ContractError("WalletChanged");
  }
  if (e instanceof Error && e.message.includes("WalletChanged")) return new ContractError("WalletChanged");
  return e;
}

/** Seats and creation block found in a createTable or joinTable receipt. */
export function seatsFromReceipt(receipt: Pick<TransactionReceipt, "logs" | "blockNumber">, contract: Address) {
  const found: { tableId: bigint; seat: number; player: Address; created: boolean }[] = [];
  for (const l of receipt.logs as Log[]) {
    if (l.address.toLowerCase() !== contract.toLowerCase()) continue;
    try {
      const ev = decodeEventLog({ abi: detectivesGameAbi, data: l.data, topics: l.topics });
      if (ev.eventName === "TableCreated")
        found.push({ tableId: ev.args.tableId, seat: 0, player: ev.args.creator, created: true });
      if (ev.eventName === "PlayerJoined")
        found.push({ tableId: ev.args.tableId, seat: Number(ev.args.seat), player: ev.args.player, created: false });
    } catch {
      /* not a seating event */
    }
  }
  return found.map((f) => ({ ...f, block: receipt.blockNumber }));
}

/** The one TableCreated event of `contract` by `creator` in a receipt. */
export function tableIdFromReceipt(
  receipt: Pick<TransactionReceipt, "logs" | "blockNumber">,
  contract: Address,
  creator: Address,
): bigint {
  const created = seatsFromReceipt(receipt, contract).filter(
    (f) => f.created && f.player.toLowerCase() === creator.toLowerCase(),
  );
  if (created.length !== 1) throw new ContractError("WrongState");
  return created[0]!.tableId;
}

/**
 * Gas limit of a round submission. The third submission of a round also closes it and computes the result (about
 * 2.1M gas on Sepolia, against 0.92M for the others), and which submission ends up third is only known when the
 * block is built. With an estimated limit, two players who submit at the same moment made the later one run out of
 * gas (seen on production 2026-12-15, blocks 12341575 and 12341589). A limit is not a cost: unused gas is not paid.
 */
export const SUBMIT_GAS = 3_000_000n;

/**
 * Gas limit of taking a seat, for the same reason: whoever is seated last also starts the game (about 0.75M gas
 * against 0.18M), and two invited players can sit down in the same block.
 */
export const JOIN_GAS = 1_200_000n;

/**
 * Gas limit of a round's proof: about 0.66M, but a proof that lands after the game's deadline also ends the game,
 * which an estimate made a block earlier does not include.
 */
export const PROVE_GAS = 1_500_000n;

export class SepoliaAdapter implements GameAdapter {
  readonly kind = "sepolia" as const;
  readonly contractAddress: Address;
  private readonly acl: Address;
  private readonly pub: PublicClient;
  private chunk: bigint;
  private readonly known = new Map<string, { seats: Seats; createdBlock: bigint | null }>();
  private readonly revealedCache = new Map<string, Revealed>();

  constructor(private readonly o: SepoliaAdapterOptions) {
    this.contractAddress = o.contract ?? (deployment.address as Address);
    this.acl = o.acl ?? SEPOLIA_ACL;
    this.pub = o.publicClient;
    this.chunk = o.logChunk ?? 2000n;
  }

  // ---------- plumbing ----------

  private read<T>(functionName: string, args: readonly unknown[]): Promise<T> {
    return this.pub.readContract({
      address: this.contractAddress,
      abi: detectivesGameAbi,
      functionName: functionName as never,
      args: args as never,
    }) as Promise<T>;
  }

  private async me(): Promise<{ wallet: WalletClient; account: Address }> {
    const wallet = await this.o.wallet();
    const account = wallet?.account?.address;
    if (wallet === null || account === undefined) throw new ContractError("NotSeated");
    return { wallet, account };
  }

  private async send(
    functionName: string,
    args: readonly unknown[],
    to: "game" | "acl" = "game",
    from?: Address,
    started?: WalletClient,
    gas?: bigint,
  ): Promise<{ result: unknown; receipt: TransactionReceipt }> {
    // A user action keeps the wallet it started with: its provider refuses to sign after a logout, even when the
    // same wallet logs in again meanwhile.
    const wallet = started ?? (await this.me()).wallet;
    try {
      if ((await wallet.getChainId()) !== SEPOLIA_CHAIN_ID) throw new ContractError("WrongChain");
      const { request, result } = await this.pub.simulateContract({
        account: wallet.account!,
        address: to === "game" ? this.contractAddress : this.acl,
        abi: (to === "game" ? detectivesGameAbi : aclAbi) as never,
        functionName: functionName as never,
        args: args as never,
      });
      // The last check before signing: the wallet must still be the one this action was meant for.
      if (from !== undefined) {
        const current = (await this.o.wallet())?.account?.address;
        const same = (a?: Address) => a !== undefined && a.toLowerCase() === from.toLowerCase();
        if (!same(wallet.account?.address) || !same(current)) throw new ContractError("WalletChanged");
      }
      const hash = await wallet.writeContract({
        ...(request as object),
        account: wallet.account!,
        chain: wallet.chain,
        ...(gas === undefined ? {} : { gas }),
      } as never);
      const receipt = await this.pub.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") throw new ContractError("WrongState");
      return { result, receipt };
    } catch (e) {
      throw toContractError(e);
    }
  }

  /** eth_getLogs in chunks, halving (and remembering) the size when the node refuses a range. */
  private async logs<T>(fetch: (from: bigint, to: bigint) => Promise<T[]>, from: bigint, to: bigint): Promise<T[]> {
    const out: T[] = [];
    for (let start = from; start <= to;) {
      const end = start + this.chunk - 1n > to ? to : start + this.chunk - 1n;
      try {
        out.push(...(await fetch(start, end)));
        start = end + 1n;
      } catch (e) {
        if (this.chunk <= 1n) throw e;
        this.chunk = this.chunk / 2n;
      }
    }
    return out;
  }

  /** Records seats from my own seating receipt and tells the mirror (best effort, before returning). */
  private async remember(receipt: TransactionReceipt): Promise<void> {
    const reports: Promise<void>[] = [];
    for (const f of seatsFromReceipt(receipt, this.contractAddress)) {
      const key = f.tableId.toString();
      const k = this.known.get(key) ?? { seats: [null, null, null] as Seats, createdBlock: null };
      k.seats[f.seat] = f.player;
      if (f.created) k.createdBlock = f.block;
      this.known.set(key, k);
      if (this.o.seatSource) reports.push(this.o.seatSource.record(f.tableId, receipt.transactionHash));
    }
    await Promise.allSettled(reports);
  }

  private async hints(tableId: bigint): Promise<{ seats: Seats; createdBlock: bigint | null }> {
    const local = this.known.get(tableId.toString());
    const remote = await this.o.seatSource?.get(tableId).catch(() => null);
    const seats: Seats = [null, null, null];
    for (let i = 0; i < 3; i++) seats[i] = local?.seats[i] ?? remote?.seats[i] ?? null;
    return { seats, createdBlock: local?.createdBlock ?? remote?.createdBlock ?? null };
  }

  private async seats(tableId: bigint, creator: Address, seatedMask: number): Promise<Seats> {
    if (seatedMask === 7) {
      const d = await this.read<readonly Address[]>("detectivesOf", [tableId]);
      return [d[0]!, d[1]!, d[2]!];
    }
    const h = await this.hints(tableId);
    return [creator, (seatedMask >> 1) & 1 ? h.seats[1] : null, (seatedMask >> 2) & 1 ? h.seats[2] : null];
  }

  // ---------- reads ----------

  async getGame(tableId: bigint): Promise<GameView | null> {
    const t = await this.read<
      readonly [Address, number, number, number, readonly Address[], readonly number[], number]
    >("tableOf", [tableId]);
    const [creator, mode, timerSeconds, maxAccusations, , inviteVersion, seatedMask] = t;
    if (creator === ZERO) return null;
    const [state, outcome, winner, timing, revealableAt, rounds, leaks, detected, block] = await Promise.all([
      this.read<number>("stateOf", [tableId]),
      this.read<number>("outcomeOf", [tableId]),
      this.read<number>("winnerSeatOf", [tableId]),
      this.read<readonly [bigint, bigint, bigint]>("timingOf", [tableId]),
      this.read<bigint>("revealableAt", [tableId]),
      this.read<readonly [number, number, boolean]>("roundsOf", [tableId]),
      this.read<readonly [number, number]>("leaksOf", [tableId]),
      this.read<number>("detectLeaks", [tableId]),
      this.pub.getBlock(),
    ]);
    const seats = await this.seats(tableId, creator, seatedMask);
    const roundViews: RoundView[] = [];
    for (let r = 1; r <= rounds[0]; r++) {
      const [rs, openedAt, closesAt, submittedMask, clearResult] = await this.read<
        readonly [number, bigint, bigint, number, number]
      >("roundOf", [tableId, r]);
      roundViews.push({
        roundId: r,
        state: rs,
        openedAt: Number(openedAt),
        closesAt: Number(closesAt),
        graceEndsAt: rs === RoundState.Waiting || rs === RoundState.Resolved ? Number(closesAt) + GRACE_SECONDS : null,
        submittedMask,
        result: rs === RoundState.Resolved ? (clearResult as 0 | 1 | 2) : null,
      });
    }
    const accusations: AccusationView[] = [];
    if (mode === Mode.Competition) {
      for (let a = 1; a <= 32; a++) {
        const [seat, madeAt, as, correct] = await this.read<readonly [number, bigint, number, boolean]>(
          "accusationOf",
          [tableId, a],
        );
        if (as === AccState.None) break;
        accusations.push({
          accusationId: a,
          seat: seat as Seat,
          madeAt: Number(madeAt),
          state: as,
          correct: as === AccState.Resolved ? correct : null,
        });
      }
    }
    const endBlock = timing[2];
    const revealed = endBlock > 0n && block.number >= revealableAt ? await this.revealed(tableId, mode) : null;
    return {
      table: {
        tableId,
        creator,
        mode,
        timerSeconds,
        maxAccusations,
        seats,
        inviteVersion: [inviteVersion[0]!, inviteVersion[1]!, inviteVersion[2]!],
      },
      state,
      outcome,
      winnerSeat: outcome === 5 ? (winner as Seat) : null,
      activeAt: Number(timing[0]),
      deadline: Number(timing[1]),
      endBlock,
      revealableAt,
      currentBlock: block.number,
      now: Number(block.timestamp),
      graceSeconds: GRACE_SECONDS,
      openings: rounds[0],
      accusationsLeft: rounds[1],
      drawAtDeadline: rounds[2],
      rounds: roundViews,
      accusations,
      eliminated: leaks[1],
      leakMask: leaks[0],
      detectedLeaks: detected,
      revealed,
    };
  }

  /** After reveal the case handles are publicly decryptable (checked in the ACL), then decrypted through the relayer. */
  private async revealed(tableId: bigint, mode: Mode): Promise<Revealed | null> {
    const key = tableId.toString();
    const cached = this.revealedCache.get(key);
    if (cached !== undefined) return cached;
    const [suspect, tool, room] = await this.read<readonly [Hex, Hex, Hex]>("caseHandles", [tableId]);
    const open = await this.pub.readContract({
      address: this.acl,
      abi: aclAbi,
      functionName: "isAllowedForDecryption",
      args: [suspect],
    });
    if (!open) return null;
    const falseSlot = await this.read<Hex>("falseSlotHandle", [tableId]);
    const extra: Hex[] =
      mode === Mode.Mole
        ? [
            await this.read<Hex>("moleSeatHandle", [tableId]),
            ...(await this.read<readonly Hex[]>("archivedTriples", [tableId])),
          ]
        : [];
    const { clear } = await (await this.o.fhe()).publicDecrypt([suspect, tool, room, falseSlot, ...extra]);
    const v = (h: Hex) => Number(clear[h.toLowerCase()] as bigint);
    const triples = mode === Mode.Mole ? extra.slice(1).map((h) => v(h)) : [];
    const result: Revealed = {
      suspect: v(suspect) as Value,
      tool: v(tool) as Value,
      room: v(room) as Value,
      falseSlot: v(falseSlot),
      moleSeat: mode === Mode.Mole ? (v(extra[0]!) as Seat) : null,
      agreedTriples: triples
        .filter((c) => c < 64)
        .map((c) => ({ suspect: (c >> 4) as Value, tool: ((c >> 2) & 3) as Value, room: (c & 3) as Value })),
    };
    this.revealedCache.set(key, result);
    return result;
  }

  async delegations(player: Address, others: readonly Address[]): Promise<Delegation[]> {
    const now = Number((await this.pub.getBlock()).timestamp);
    const pairs = others.flatMap((o) => [
      [player, o],
      [o, player],
    ]) as [Address, Address][];
    const out: Delegation[] = [];
    for (const [delegator, delegate] of pairs) {
      const expiry = Number(
        await this.pub.readContract({
          address: this.acl,
          abi: aclAbi,
          functionName: "getUserDecryptionDelegationExpirationDate",
          args: [delegator, delegate, this.contractAddress],
        }),
      );
      if (expiry > 0) out.push({ delegator, delegate, expiry, active: expiry >= now });
    }
    return out;
  }

  async accessLog(tableId: bigint): Promise<AccessEvent[]> {
    const game = await this.getGame(tableId);
    if (game === null) return [];
    const players = game.table.seats.filter((s): s is Address => s !== null).map((p) => p.toLowerCase());
    const seatOf = (a: string | null) => {
      const i = a === null ? -1 : players.indexOf(a.toLowerCase());
      return i < 0 ? null : (i as Seat);
    };
    const labels = new Map<string, string>();
    if (game.state >= 3) {
      for (let slot = 0; slot < 12; slot++) {
        const h = await this.read<Hex>("clueHandle", [tableId, slot]);
        labels.set(h.toLowerCase(), `clue ${(slot % 4) + 1} of seat ${Math.floor(slot / 4) + 1}`);
      }
      if (game.table.mode === Mode.Mole) {
        for (let seat = 0; seat < 3; seat++)
          labels.set(
            (await this.read<Hex>("roleCardHandle", [tableId, seat])).toLowerCase(),
            `role card of seat ${seat + 1}`,
          );
      }
    }
    const created =
      (await this.hints(tableId)).createdBlock ??
      (game.endBlock > 0n ? game.endBlock - 600n : game.currentBlock - 600n);
    const logs = await this.logs(
      (fromBlock, toBlock) =>
        this.pub.getLogs({ address: this.acl, events: aclAbi.filter((x) => x.type === "event"), fromBlock, toBlock }),
      created,
      game.currentBlock,
    );
    const out: AccessEvent[] = [];
    for (const l of logs) {
      const base = { block: l.blockNumber, tx: l.transactionHash };
      if (l.eventName === "Allowed") {
        const label = labels.get(l.args.handle!.toLowerCase());
        if (label === undefined) continue;
        const account = l.args.account!;
        const isGame = account.toLowerCase() === this.contractAddress.toLowerCase(); // the contract keeps its own access
        out.push({
          kind: "Allowed",
          ...base,
          account,
          delegator: null,
          delegate: null,
          handleLabel: label,
          atTable: isGame || seatOf(account) !== null,
          seat: seatOf(account),
        });
      } else if (l.eventName === "AllowedForDecryption") {
        for (const h of l.args.handlesList ?? []) {
          const label = labels.get(h.toLowerCase());
          if (label !== undefined)
            out.push({
              kind: "AllowedForDecryption",
              ...base,
              account: null,
              delegator: null,
              delegate: null,
              handleLabel: label,
              atTable: false,
              seat: null,
            });
        }
      } else if (l.eventName === "DelegatedForUserDecryption" || l.eventName === "RevokedDelegationForUserDecryption") {
        const { delegator, delegate, contractAddress } = l.args;
        if (seatOf(delegator!) === null || contractAddress!.toLowerCase() !== this.contractAddress.toLowerCase())
          continue;
        out.push({
          kind: l.eventName,
          ...base,
          account: null,
          delegator: delegator!,
          delegate: delegate!,
          handleLabel: null,
          atTable: seatOf(delegate!) !== null,
          seat: seatOf(delegator!),
        });
      }
    }
    return out;
  }

  subscribe(tableId: bigint, onChange: () => void): () => void {
    void tableId;
    void onChange;
    return () => undefined; // screens poll (research R7); log subscriptions cost too much on free RPC plans
  }

  // ---------- seating ----------

  async createTable(p: CreateTableParams): Promise<bigint> {
    const { wallet: started, account: creator } = await this.me();
    // the same wallet sends the transaction and is checked in its TableCreated event
    const args = [p.mode, p.timerSeconds, p.accusations, p.signer1, p.signer2];
    const { receipt } = await this.send("createTable", args, "game", creator, started);
    await this.remember(receipt);
    // The id comes from the mined TableCreated event of this contract and creator, never from the simulation:
    // another table may be created in between.
    return tableIdFromReceipt(receipt, this.contractAddress, creator);
  }

  async joinTable(tableId: bigint, seat: 1 | 2, inviteKey: Hex): Promise<void> {
    const { wallet, account } = await this.me();
    const t = await this.read<
      readonly [Address, number, number, number, readonly Address[], readonly number[], number]
    >("tableOf", [tableId]);
    const signature = await signJoin(inviteKey, {
      contract: this.contractAddress,
      chainId: SEPOLIA_CHAIN_ID,
      tableId,
      seat,
      inviteVersion: t[5][seat]!,
      player: account,
    });
    const { receipt } = await this.send("joinTable", [tableId, seat, signature], "game", account, wallet, JOIN_GAS);
    await this.remember(receipt);
  }

  async reissueInvite(tableId: bigint, seat: 1 | 2, newSigner: Address) {
    await this.send("reissueInvite", [tableId, seat, newSigner]);
  }
  async abandonTable(tableId: bigint, from?: Address) {
    await this.send("abandonTable", [tableId], "game", from);
  }
  async revokeDelegation(delegate: Address) {
    await this.send("revokeDelegationForUserDecryption", [delegate, this.contractAddress], "acl");
  }
  async drawCase(gameId: bigint, from?: Address) {
    await this.send("drawCase", [gameId], "game", from);
  }
  async sealClues(gameId: bigint, from?: Address) {
    await this.send("sealClues", [gameId, 0], "game", from);
  }

  // ---------- my cards ----------

  async decryptMyCards(gameId: bigint): Promise<MyCards> {
    const fhe = await this.o.fhe();
    const session = fhe.generation(); // before choosing the wallet: a later logout cancels this decryption
    const { wallet, account } = await this.me();
    const game = await this.getGame(gameId);
    const idx = game?.table.seats.findIndex((s) => s !== null && s.toLowerCase() === account.toLowerCase()) ?? -1;
    if (game === null || idx < 0) throw new ContractError("NotSeated");
    const seat = idx as Seat;
    const slots = [0, 1, 2, 3].map((k) => seat * 4 + k);
    const handles = await Promise.all(slots.map((s) => this.read<Hex>("clueHandle", [gameId, s])));
    const role = game.table.mode === Mode.Mole ? await this.read<Hex>("roleCardHandle", [gameId, seat]) : null;
    try {
      const clear = await fhe.userDecrypt(
        role === null ? handles : [...handles, role],
        account,
        (typed) => wallet.signTypedData({ ...(typed as object), account: wallet.account! } as never),
        session,
      );
      return {
        seat,
        clues: slots.map((slot, k) => ({
          slot,
          category: slotCategory(slot),
          mask: Number(clear[handles[k]!.toLowerCase()]),
        })),
        roleCard: role === null ? null : Number(clear[role.toLowerCase()]),
      };
    } catch (e) {
      throw toContractError(e);
    }
  }

  // ---------- Mole ----------

  async openRound(gameId: bigint) {
    await this.send("openRound", [gameId]);
  }

  async submit(gameId: bigint, roundId: number, choice: Triple | "pass"): Promise<void> {
    const { wallet, account } = await this.me();
    const code = choice === "pass" ? PASS_CODE : encodeCase(choice.suspect, choice.tool, choice.room);
    const { handle, inputProof } = await (await this.o.fhe()).encrypt(code, account); // fresh input every call
    await this.send("submit", [gameId, roundId, handle, inputProof], "game", account, wallet, SUBMIT_GAS);
  }

  async closeRound(gameId: bigint, roundId: number, from?: Address) {
    await this.send("closeRound", [gameId, roundId], "game", from);
  }

  async proveRound(gameId: bigint, roundId: number, from?: Address) {
    const handle = await this.read<Hex>("roundResultHandle", [gameId, roundId]);
    const { abi, proof } = await (await this.o.fhe()).publicDecrypt([handle]);
    await this.send("proveRound", [gameId, roundId, abi, proof], "game", from, undefined, PROVE_GAS);
  }

  async annulRound(gameId: bigint, roundId: number, from?: Address) {
    await this.send("annulRound", [gameId, roundId], "game", from);
  }

  // ---------- Competition ----------

  async accuse(gameId: bigint, triple: Triple): Promise<void> {
    const { wallet, account } = await this.me();
    const { handle, inputProof } = await (
      await this.o.fhe()
    ).encrypt(encodeCase(triple.suspect, triple.tool, triple.room), account); // fresh
    await this.send("accuse", [gameId, handle, inputProof], "game", account, wallet);
  }

  async resolveAccusation(gameId: bigint, accusationId: number, from?: Address) {
    const handle = await this.read<Hex>("accusationResultHandle", [gameId, accusationId]);
    const { abi, proof } = await (await this.o.fhe()).publicDecrypt([handle]);
    await this.send("resolveAccusation", [gameId, accusationId, abi, proof], "game", from);
  }

  async cancelAccusation(gameId: bigint, accusationId: number, from?: Address) {
    await this.send("cancelAccusation", [gameId, accusationId], "game", from);
  }

  // ---------- leaks and end ----------

  async reportLeak(gameId: bigint, seat: Seat) {
    await this.send("reportLeak", [gameId, seat]);
  }
  async finalize(gameId: bigint, from?: Address) {
    await this.send("finalize", [gameId], "game", from);
  }
  async reveal(gameId: bigint, from?: Address) {
    await this.send("reveal", [gameId], "game", from);
  }
  async settleLeak(gameId: bigint, from?: Address) {
    const handle = await this.read<Hex>("moleSeatHandle", [gameId]);
    const { abi, proof } = await (await this.o.fhe()).publicDecrypt([handle]);
    await this.send("settleLeak", [gameId, abi, proof], "game", from);
  }
}
