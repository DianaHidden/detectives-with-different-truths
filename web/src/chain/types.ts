// The one interface every screen uses to talk to the chain (contracts/game-adapter.md; data-model.md).
// Views carry public data only; MyCards carries the player's own decrypted cards and lives in memory only.
import type { Address, Hex } from "viem";

import type { AccState, Category, GameState, Mode, Outcome, RoundState, Value } from "@/game/constants";

export interface Triple {
  suspect: Value;
  tool: Value;
  room: Value;
}

export type Seat = 0 | 1 | 2;

export interface TableView {
  tableId: bigint;
  creator: Address;
  mode: Mode;
  timerSeconds: number;
  maxAccusations: number;
  seats: readonly [Address | null, Address | null, Address | null];
  inviteVersion: readonly [number, number, number];
}

export interface RoundView {
  roundId: number;
  state: RoundState;
  openedAt: number; // unix seconds
  closesAt: number; // C
  graceEndsAt: number | null; // G = C + grace, once the round waits for its proof
  submittedMask: number; // bit i = seat i submitted (public metadata)
  result: 0 | 1 | 2 | null; // public once resolved
}

export interface AccusationView {
  accusationId: number;
  seat: Seat;
  madeAt: number;
  state: AccState;
  correct: boolean | null; // public once resolved; the accused triple is never part of any view
}

export interface Revealed {
  suspect: Value;
  tool: Value;
  room: Value;
  falseSlot: number;
  moleSeat: Seat | null; // Mole mode
  agreedTriples: readonly Triple[]; // Mole mode: applied result-2 triples
}

export interface GameView {
  table: TableView;
  state: GameState;
  outcome: Outcome;
  winnerSeat: Seat | null;
  activeAt: number; // 0 until Active
  deadline: number; // 0 until Active
  endBlock: bigint; // 0 until Ended
  revealableAt: bigint; // endBlock + 96
  currentBlock: bigint;
  now: number; // chain time, unix seconds
  graceSeconds: number; // proof grace of a Mole round or a Competition accusation (180 s on Sepolia)
  // Mole
  openings: number;
  accusationsLeft: number;
  drawAtDeadline: boolean;
  rounds: readonly RoundView[];
  // Competition
  accusations: readonly AccusationView[];
  eliminated: number; // bit mask of seats
  // Leaks
  leakMask: number; // penalised leaks
  detectedLeaks: number; // detectLeaks(): leaks found now, not yet reported
  revealed: Revealed | null;
}

export interface MyClue {
  slot: number;
  category: Category;
  mask: number;
}

export interface MyCards {
  seat: Seat;
  clues: readonly MyClue[]; // 4
  roleCard: number | null; // Mole mode: 255 honest, else the case code
}

export interface Delegation {
  delegator: Address;
  delegate: Address;
  expiry: number;
  active: boolean;
}

export type AccessEventKind =
  "Allowed" | "AllowedForDecryption" | "DelegatedForUserDecryption" | "RevokedDelegationForUserDecryption";

export interface AccessEvent {
  kind: AccessEventKind;
  block: bigint;
  tx: Hex;
  account: Address | null; // Allowed: who received access
  delegator: Address | null;
  delegate: Address | null;
  handleLabel: string | null; // e.g. "clue 3 of seat 1"
  atTable: boolean; // every address involved is a seat at this table
  seat: Seat | null;
}

/** Encrypts a one-byte choice for this contract and user; a fresh input on every call (spec 003 req. 18). */
export interface Encryptor {
  encrypt(value: number, user: Address): Promise<{ handle: Hex; inputProof: Hex }>;
}

export interface CreateTableParams {
  mode: Mode;
  timerSeconds: number;
  accusations: 1 | 2;
  signer1: Address;
  signer2: Address;
}

export interface GameAdapter {
  readonly kind: "stub" | "sepolia";
  readonly contractAddress: Address;

  getGame(tableId: bigint): Promise<GameView | null>;
  delegations(player: Address, others: readonly Address[]): Promise<Delegation[]>;
  accessLog(tableId: bigint): Promise<AccessEvent[]>;
  subscribe(tableId: bigint, onChange: () => void): () => void;

  createTable(p: CreateTableParams): Promise<bigint>;
  joinTable(tableId: bigint, seat: 1 | 2, inviteKey: Hex): Promise<void>;
  reissueInvite(tableId: bigint, seat: 1 | 2, newSigner: Address): Promise<void>;
  /** `from`: the wallet that confirmed leaving; the action is refused if another wallet is active by then. */
  abandonTable(tableId: bigint, from?: Address): Promise<void>;
  revokeDelegation(delegate: Address): Promise<void>;
  drawCase(gameId: bigint, from?: Address): Promise<void>;
  sealClues(gameId: bigint, from?: Address): Promise<void>;

  decryptMyCards(gameId: bigint): Promise<MyCards>;

  openRound(gameId: bigint): Promise<void>;
  submit(gameId: bigint, roundId: number, choice: Triple | "pass"): Promise<void>;
  /**
   * Automatic actions take the wallet they were scheduled for: when another wallet is logged in by the time the
   * transaction would be sent, they fail with WalletChanged and send nothing.
   */
  closeRound(gameId: bigint, roundId: number, from?: Address): Promise<void>;
  proveRound(gameId: bigint, roundId: number, from?: Address): Promise<void>;
  annulRound(gameId: bigint, roundId: number, from?: Address): Promise<void>;

  accuse(gameId: bigint, triple: Triple): Promise<void>;
  resolveAccusation(gameId: bigint, accusationId: number, from?: Address): Promise<void>;
  cancelAccusation(gameId: bigint, accusationId: number, from?: Address): Promise<void>;

  reportLeak(gameId: bigint, seat: Seat): Promise<void>;
  finalize(gameId: bigint, from?: Address): Promise<void>;
  reveal(gameId: bigint, from?: Address): Promise<void>;
  settleLeak(gameId: bigint, from?: Address): Promise<void>;
}
