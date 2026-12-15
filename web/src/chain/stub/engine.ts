// Development stub of DetectivesGame (research R3): the rules of docs/game-rules.md on made-up data, as a pure
// state machine over a JSON world. The adapter (adapter.ts) stores the world in localStorage and shares it between
// tabs. Views (viewOf) never contain the made-up case before the reveal, nor another seat's cards.
import type { Address, Hex } from "viem";

import { ContractError } from "@/chain/errors";
import type { AccessEvent, GameView, MyCards, Revealed, RoundView, Seat, Triple } from "@/chain/types";
import { slotCategory } from "@/game/clues";
import {
  AccState,
  GameState,
  GRACE_SECONDS,
  HONEST_ROLE_CARD,
  MAX_OPENINGS,
  Mode,
  Outcome,
  ROUND_WINDOW_SECONDS,
  RoundState,
  TIMER,
  FINALITY_BLOCKS,
  type Value,
} from "@/game/constants";

import { dealClues, randomCase, type MadeUpCase } from "./deal";

export interface Ctx {
  sender: Address;
  now: number; // unix seconds
  block: number;
}

export interface Durations {
  window: number;
  grace: number;
}

interface StubRound {
  state: RoundState;
  openedAt: number;
  closesAt: number;
  graceEndsAt: number | null;
  submitted: number; // seat mask
  codes: (number | null)[]; // contract-only: submitted codes
  computed: 0 | 1 | 2 | null; // contract-only until the round waits for its proof
  agreed: number | null; // contract-only: the agreed code, archived only when a result 2 is applied
  result: 0 | 1 | 2 | null; // public once resolved
}

interface StubAccusation {
  seat: Seat;
  madeAt: number;
  state: AccState;
  code: number; // contract-only, never in a view
  correct: boolean | null;
}

export interface StubTable {
  id: number;
  creator: Address;
  mode: Mode;
  timerSeconds: number;
  maxAccusations: number;
  seats: [Address | null, Address | null, Address | null];
  signers: [Address | null, Address | null, Address | null];
  inviteVersion: [number, number, number];
  usedSigners: Address[];
  state: GameState;
  outcome: Outcome;
  winnerSeat: Seat | null;
  activeAt: number;
  deadline: number;
  endBlock: number;
  secret: (MadeUpCase & { clues: number[] }) | null; // contract-only until the reveal
  rounds: StubRound[];
  accusationsLeft: number;
  drawAtDeadline: boolean;
  archived: number[]; // contract-only agreed wrong codes, public after the reveal
  accusations: StubAccusation[];
  leaked: number; // seats whose cards were leaked (development control), as the ACL would show
  leakMask: number; // penalised
  eliminated: number;
  revealed: boolean;
}

interface StubAclEvent {
  kind: AccessEvent["kind"];
  block: number;
  tx: Hex;
  tableId: number | null;
  account: Address | null;
  delegator: Address | null;
  delegate: Address | null;
  handleLabel: string | null;
}

interface StubDelegation {
  delegator: Address;
  delegate: Address;
  expiry: number;
}

export interface World {
  version: 1;
  nextId: number;
  tables: Record<string, StubTable>;
  inputs: Record<string, { value: number; user: Address; used: boolean }>; // simulated FHE inputs
  delegations: StubDelegation[];
  acl: StubAclEvent[];
  durations: Durations;
}

export function emptyWorld(): World {
  return {
    version: 1,
    nextId: 1,
    tables: {},
    inputs: {},
    delegations: [],
    acl: [],
    durations: { window: ROUND_WINDOW_SECONDS, grace: GRACE_SECONDS },
  };
}

const fail = (name: string): never => {
  throw new ContractError(name);
};

const same = (a: Address | null, b: Address | null) => a !== null && b !== null && a.toLowerCase() === b.toLowerCase();

function randomHex(bytes: number): Hex {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return `0x${Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

function table(w: World, id: number | bigint): StubTable {
  const t = w.tables[String(id)];
  if (t === undefined) return fail("WrongState");
  return t;
}

function seatOf(t: StubTable, who: Address): Seat | null {
  const i = t.seats.findIndex((s) => same(s, who));
  return i < 0 ? null : (i as Seat);
}

function requireSeat(t: StubTable, who: Address): Seat {
  const s = seatOf(t, who);
  return s === null ? fail("NotSeated") : s;
}

function activeDelegation(w: World, from: Address, to: Address, now: number): boolean {
  return w.delegations.some((d) => same(d.delegator, from) && same(d.delegate, to) && d.expiry >= now);
}

function finish(t: StubTable, ctx: Ctx, outcome: Outcome, winner: Seat | null = null): void {
  t.state = GameState.Ended;
  t.outcome = outcome;
  t.winnerSeat = winner;
  t.endBlock = ctx.block;
}

function caseCode(t: StubTable): number {
  const s = t.secret ?? fail("WrongState");
  return s.suspect * 16 + s.tool * 4 + s.room;
}

// ---------- seating ----------

export function createTable(
  w: World,
  ctx: Ctx,
  p: { mode: Mode; timerSeconds: number; accusations: number; signer1: Address; signer2: Address },
): number {
  const range = TIMER[p.mode];
  if (range === undefined) fail("WrongMode");
  if (p.timerSeconds < range.min || p.timerSeconds > range.max) fail("BadTimer");
  if (p.mode === Mode.Mole && p.accusations !== 1 && p.accusations !== 2) fail("BadAccusations");
  if (/^0x0+$/.test(p.signer1) || /^0x0+$/.test(p.signer2) || same(p.signer1, p.signer2)) fail("BadInvite");
  const id = w.nextId++;
  w.tables[String(id)] = {
    id,
    creator: ctx.sender,
    mode: p.mode,
    timerSeconds: p.timerSeconds,
    maxAccusations: p.mode === Mode.Mole ? p.accusations : 0,
    seats: [ctx.sender, null, null],
    signers: [null, p.signer1, p.signer2],
    inviteVersion: [0, 0, 0],
    usedSigners: [p.signer1, p.signer2],
    state: GameState.None,
    outcome: Outcome.None,
    winnerSeat: null,
    activeAt: 0,
    deadline: 0,
    endBlock: 0,
    secret: null,
    rounds: [],
    accusationsLeft: p.mode === Mode.Mole ? p.accusations : 0,
    drawAtDeadline: false,
    archived: [],
    accusations: [],
    leaked: 0,
    leakMask: 0,
    eliminated: 0,
    revealed: false,
  };
  return id;
}

/** `signer` is the address recovered from the seat key's Join signature (the adapter signs with the key). */
export function joinTable(w: World, ctx: Ctx, id: number, seat: number, signer: Address): void {
  const t = table(w, id);
  if (t.state !== GameState.None) fail("WrongState");
  if (seat !== 1 && seat !== 2) fail("SeatOutOfRange");
  if (t.seats[seat] !== null) fail("WrongState");
  if (/^0x0+$/.test(ctx.sender) || seatOf(t, ctx.sender) !== null) fail("InvalidDetectives");
  if (!same(t.signers[seat], signer)) fail("BadInvite");
  for (const other of t.seats) {
    if (other === null) continue;
    if (activeDelegation(w, ctx.sender, other, ctx.now) || activeDelegation(w, other, ctx.sender, ctx.now)) {
      fail("ActiveDelegation");
    }
  }
  t.seats[seat] = ctx.sender;
  t.signers[seat] = null; // single use
  if (t.seats.every((s) => s !== null)) t.state = GameState.Drawing;
}

export function reissueInvite(w: World, ctx: Ctx, id: number, seat: number, newSigner: Address): void {
  const t = table(w, id);
  if (!same(t.creator, ctx.sender)) fail("NotSeated");
  if (t.state !== GameState.None) fail("WrongState");
  if (seat !== 1 && seat !== 2) fail("SeatOutOfRange");
  if (t.seats[seat] !== null) fail("WrongState");
  if (/^0x0+$/.test(newSigner) || t.usedSigners.some((u) => same(u, newSigner))) fail("BadInvite");
  t.signers[seat] = newSigner;
  t.usedSigners.push(newSigner);
  t.inviteVersion[seat] += 1;
}

export function abandonTable(w: World, ctx: Ctx, id: number): void {
  const t = table(w, id);
  requireSeat(t, ctx.sender);
  if (t.state === GameState.Active || t.state === GameState.Ended) fail("WrongState");
  finish(t, ctx, Outcome.Abandoned);
}

export function drawCase(w: World, ctx: Ctx, id: number, made: MadeUpCase = randomCase()): void {
  const t = table(w, id);
  if (t.state !== GameState.Drawing) fail("WrongState");
  t.secret = { ...made, clues: dealClues(made) };
  t.state = GameState.CaseDrawn;
}

export function sealClues(w: World, ctx: Ctx, id: number): void {
  const t = table(w, id);
  if (t.state !== GameState.CaseDrawn) fail("WrongState");
  const seats = t.seats as Address[];
  for (const a of seats)
    for (const b of seats) if (a !== b && activeDelegation(w, a, b, ctx.now)) fail("ActiveDelegation");
  const tx = randomHex(32);
  for (let slot = 0; slot < 12; slot++) {
    const owner = seats[Math.floor(slot / 4)]!;
    w.acl.push(
      aclEvent(ctx, tx, id, {
        kind: "Allowed",
        account: owner,
        handleLabel: `clue ${(slot % 4) + 1} of seat ${Math.floor(slot / 4) + 1}`,
      }),
    );
  }
  if (t.mode === Mode.Mole) {
    seats.forEach((owner, seat) =>
      w.acl.push(
        aclEvent(ctx, tx, id, { kind: "Allowed", account: owner, handleLabel: `role card of seat ${seat + 1}` }),
      ),
    );
  }
  t.state = GameState.Active;
  t.activeAt = ctx.now;
  t.deadline = ctx.now + t.timerSeconds;
}

function aclEvent(
  ctx: Ctx,
  tx: Hex,
  tableId: number | null,
  e: Partial<StubAclEvent> & Pick<StubAclEvent, "kind">,
): StubAclEvent {
  return { block: ctx.block, tx, tableId, account: null, delegator: null, delegate: null, handleLabel: null, ...e };
}

// ---------- delegations (ACL, global for the contract) ----------

export function delegate(w: World, ctx: Ctx, to: Address, seconds = 86_400): void {
  w.delegations = w.delegations.filter((d) => !(same(d.delegator, ctx.sender) && same(d.delegate, to)));
  w.delegations.push({ delegator: ctx.sender, delegate: to, expiry: ctx.now + seconds });
  w.acl.push(
    aclEvent(ctx, randomHex(32), null, { kind: "DelegatedForUserDecryption", delegator: ctx.sender, delegate: to }),
  );
}

export function revokeDelegation(w: World, ctx: Ctx, to: Address): void {
  const before = w.delegations.length;
  w.delegations = w.delegations.filter((d) => !(same(d.delegator, ctx.sender) && same(d.delegate, to)));
  if (w.delegations.length === before) fail("WrongState");
  w.acl.push(
    aclEvent(ctx, randomHex(32), null, {
      kind: "RevokedDelegationForUserDecryption",
      delegator: ctx.sender,
      delegate: to,
    }),
  );
}

export function delegationsBetween(w: World, now: number, player: Address, others: readonly Address[]) {
  return w.delegations
    .filter(
      (d) =>
        (same(d.delegator, player) && others.some((o) => same(o, d.delegate))) ||
        (same(d.delegate, player) && others.some((o) => same(o, d.delegator))),
    )
    .map((d) => ({ delegator: d.delegator, delegate: d.delegate, expiry: d.expiry, active: d.expiry >= now }));
}

// ---------- inputs (simulated encrypted inputs, bound to the user) ----------

export function registerInput(w: World, value: number, user: Address): Hex {
  const handle = randomHex(32);
  w.inputs[handle] = { value: value & 0xff, user, used: false };
  return handle;
}

function consumeInput(w: World, ctx: Ctx, handle: Hex, proof: Hex): number {
  if (proof === "0x") fail("EmptyInputProof");
  const input = w.inputs[handle];
  if (input === undefined || !same(input.user, ctx.sender)) fail("SenderNotAllowedToUseHandle");
  if (input!.used) fail("InputReused");
  return input!.value;
}

function markUsed(w: World, handle: Hex): void {
  w.inputs[handle]!.used = true;
}

// ---------- leaks ----------

/** A development control: a seat passes access to one of its cards to another seat (as the ACL would show). */
export function leakCard(w: World, ctx: Ctx, id: number, seat: Seat): void {
  const t = table(w, id);
  if (t.state !== GameState.Active) fail("WrongState");
  const to = t.seats[(seat + 1) % 3]!;
  t.leaked |= 1 << seat;
  w.acl.push(
    aclEvent(ctx, randomHex(32), id, { kind: "Allowed", account: to, handleLabel: `clue 1 of seat ${seat + 1}` }),
  );
}

function detected(t: StubTable): number {
  return t.leaked & ~t.leakMask & 7;
}

/** Applies a pending leak penalty. Returns true if the game ended (Mole) or the caller was eliminated. */
function checkLeaks(t: StubTable, ctx: Ctx): boolean {
  const fresh = detected(t);
  if (fresh === 0) return false;
  t.leakMask |= fresh;
  if (t.mode === Mode.Mole) {
    finish(t, ctx, Outcome.None); // outcome set by settleLeak after the reveal
    return true;
  }
  t.eliminated |= fresh;
  if (t.eliminated === 7) {
    finish(t, ctx, Outcome.NoWinner);
    return true;
  }
  const s = seatOf(t, ctx.sender);
  return s !== null && (fresh & (1 << s)) !== 0;
}

export function reportLeak(w: World, ctx: Ctx, id: number, seat: Seat): void {
  const t = table(w, id);
  if (t.state !== GameState.Active) fail("WrongState");
  if ((detected(t) & (1 << seat)) === 0) fail("NoLeak");
  checkLeaks(t, ctx);
}

// ---------- Mole rounds ----------

function requireMole(t: StubTable): void {
  if (t.mode !== Mode.Mole) fail("WrongMode");
  if (t.state !== GameState.Active) fail("WrongState");
}

function current(t: StubTable): StubRound | null {
  return t.rounds.length === 0 ? null : t.rounds[t.rounds.length - 1]!;
}

function busy(r: StubRound | null): boolean {
  return r !== null && (r.state === RoundState.Open || r.state === RoundState.Waiting);
}

export function openRound(w: World, ctx: Ctx, id: number): number {
  const t = table(w, id);
  requireMole(t);
  requireSeat(t, ctx.sender);
  if (ctx.now >= t.deadline || busy(current(t)) || t.rounds.length >= MAX_OPENINGS) fail("WrongState");
  if (checkLeaks(t, ctx)) return 0;
  t.rounds.push({
    state: RoundState.Open,
    openedAt: ctx.now,
    closesAt: Math.min(ctx.now + w.durations.window, t.deadline),
    graceEndsAt: null,
    submitted: 0,
    codes: [null, null, null],
    computed: null,
    agreed: null,
    result: null,
  });
  return t.rounds.length;
}

function round(t: StubTable, roundId: number): StubRound {
  const r = t.rounds[roundId - 1];
  return r === undefined ? fail("WrongState") : r;
}

export function submit(w: World, ctx: Ctx, id: number, roundId: number, handle: Hex, proof: Hex): void {
  const t = table(w, id);
  requireMole(t);
  const seat = requireSeat(t, ctx.sender);
  const r = round(t, roundId);
  if (roundId !== t.rounds.length || r.state !== RoundState.Open || ctx.now >= r.closesAt) fail("WrongState");
  if ((r.submitted & (1 << seat)) !== 0) fail("WrongState");
  const value = consumeInput(w, ctx, handle, proof);
  if (checkLeaks(t, ctx)) return;
  markUsed(w, handle);
  r.codes[seat] = value < 64 ? value : 64 + seat; // normalisation: a pass never agrees
  r.submitted |= 1 << seat;
  if (r.submitted === 7) {
    r.closesAt = ctx.now;
    doClose(w, t, r, ctx);
  }
}

function count(mask: number): number {
  return (mask & 1) + ((mask >> 1) & 1) + ((mask >> 2) & 1);
}

function doClose(w: World, t: StubTable, r: StubRound, ctx: Ctx): void {
  const n = count(r.submitted);
  if (n <= 1) {
    r.state = RoundState.Resolved;
    r.result = 0;
    applyResult(t, r, ctx, 0);
  } else if (ctx.now < r.closesAt + w.durations.grace) {
    const codes = r.codes.filter((c): c is number => c !== null && c < 64);
    const agreed = codes.find((c, i) => codes.indexOf(c) !== i);
    r.computed = agreed === undefined ? 0 : agreed === caseCode(t) ? 1 : 2;
    r.agreed = agreed ?? null;
    r.state = RoundState.Waiting;
    r.graceEndsAt = r.closesAt + w.durations.grace;
  } else {
    annul(t, r, ctx, r.closesAt + w.durations.grace);
  }
  endIfFinal(t, ctx);
}

export function closeRound(w: World, ctx: Ctx, id: number, roundId: number): void {
  const t = table(w, id);
  requireMole(t);
  const r = round(t, roundId);
  if (r.state !== RoundState.Open || ctx.now < r.closesAt) fail("WrongState");
  if (checkLeaks(t, ctx)) return;
  doClose(w, t, r, ctx);
}

function applyResult(t: StubTable, r: StubRound, ctx: Ctx, result: 0 | 1 | 2): void {
  if (result === 1) return finish(t, ctx, Outcome.HonestWin);
  if (result === 2) {
    t.accusationsLeft -= 1;
    if (t.accusationsLeft <= 0) return finish(t, ctx, Outcome.MoleWin);
  }
  if (t.rounds.indexOf(r) === MAX_OPENINGS - 1) finish(t, ctx, Outcome.MoleWin);
}

export function proveRound(w: World, ctx: Ctx, id: number, roundId: number): void {
  const t = table(w, id);
  requireMole(t);
  const r = round(t, roundId);
  if (r.state !== RoundState.Waiting || ctx.now >= r.graceEndsAt!) fail("WrongState");
  if (checkLeaks(t, ctx)) return;
  r.state = RoundState.Resolved;
  r.result = r.computed;
  if (r.result === 2) t.archived.push(r.agreed!);
  applyResult(t, r, ctx, r.result!);
  endIfFinal(t, ctx);
}

function annul(t: StubTable, r: StubRound, ctx: Ctx, graceEndsAt: number): void {
  r.state = RoundState.Annulled;
  r.computed = null;
  if (r.closesAt <= t.deadline && t.deadline <= graceEndsAt) t.drawAtDeadline = true;
  if (t.rounds.indexOf(r) === MAX_OPENINGS - 1) finish(t, ctx, Outcome.TechnicalDraw);
}

export function annulRound(w: World, ctx: Ctx, id: number, roundId: number): void {
  const t = table(w, id);
  requireMole(t);
  const r = round(t, roundId);
  if (r.state !== RoundState.Waiting || ctx.now < r.graceEndsAt!) fail("WrongState");
  if (checkLeaks(t, ctx)) return;
  annul(t, r, ctx, r.graceEndsAt!);
  endIfFinal(t, ctx);
}

/** After the deadline, the action that leaves nothing open or waiting ends the game (game-rules.md). */
function endIfFinal(t: StubTable, ctx: Ctx): void {
  if (t.state !== GameState.Active || ctx.now < t.deadline) return;
  if (busy(current(t))) return;
  finish(t, ctx, t.drawAtDeadline ? Outcome.TechnicalDraw : Outcome.MoleWin);
}

// ---------- Competition ----------

function requireCompetition(t: StubTable): void {
  if (t.mode !== Mode.Competition) fail("WrongMode");
  if (t.state !== GameState.Active) fail("WrongState");
}

function pending(t: StubTable): StubAccusation | null {
  const a = t.accusations[t.accusations.length - 1];
  return a !== undefined && a.state === AccState.Pending ? a : null;
}

export function accuse(w: World, ctx: Ctx, id: number, handle: Hex, proof: Hex): number {
  const t = table(w, id);
  requireCompetition(t);
  const seat = requireSeat(t, ctx.sender);
  if ((t.eliminated & (1 << seat)) !== 0 || pending(t) !== null || ctx.now >= t.deadline) fail("WrongState");
  const value = consumeInput(w, ctx, handle, proof);
  if (checkLeaks(t, ctx)) return 0;
  markUsed(w, handle);
  t.accusations.push({ seat, madeAt: ctx.now, state: AccState.Pending, code: value, correct: null });
  return t.accusations.length;
}

function accusation(t: StubTable, accusationId: number): StubAccusation {
  const a = t.accusations[accusationId - 1];
  return a === undefined ? fail("WrongState") : a;
}

export function resolveAccusation(w: World, ctx: Ctx, id: number, accusationId: number): void {
  const t = table(w, id);
  requireCompetition(t);
  const a = accusation(t, accusationId);
  if (a.state !== AccState.Pending || ctx.now >= a.madeAt + w.durations.grace) fail("WrongState");
  checkLeaks(t, ctx);
  if (t.state !== GameState.Active) return;
  a.state = AccState.Resolved;
  a.correct = a.code === caseCode(t);
  const accuserOut = (t.eliminated & (1 << a.seat)) !== 0;
  if (a.correct) {
    if (accuserOut) finish(t, ctx, Outcome.TechnicalDraw);
    else finish(t, ctx, Outcome.CompetitionWin, a.seat);
  } else if (!accuserOut) {
    t.eliminated |= 1 << a.seat;
    if (t.eliminated === 7) finish(t, ctx, Outcome.NoWinner);
  }
  if (t.state === GameState.Active && ctx.now + 1 > t.deadline) finish(t, ctx, Outcome.NoWinner);
}

export function cancelAccusation(w: World, ctx: Ctx, id: number, accusationId: number): void {
  const t = table(w, id);
  requireCompetition(t);
  const a = accusation(t, accusationId);
  if (a.state !== AccState.Pending || ctx.now < a.madeAt + w.durations.grace) fail("WrongState");
  checkLeaks(t, ctx);
  if (t.state !== GameState.Active) return;
  a.state = AccState.Cancelled;
  finish(t, ctx, Outcome.TechnicalDraw);
}

// ---------- end ----------

export function finalize(w: World, ctx: Ctx, id: number): void {
  const t = table(w, id);
  if (t.state !== GameState.Active || ctx.now < t.deadline) fail("WrongState");
  if (t.mode === Mode.Mole) {
    if (busy(current(t))) fail("WrongState");
    if (checkLeaks(t, ctx)) return;
    finish(t, ctx, t.drawAtDeadline ? Outcome.TechnicalDraw : Outcome.MoleWin);
    return;
  }
  const a = pending(t);
  if (a !== null && ctx.now < a.madeAt + w.durations.grace) fail("WrongState");
  if (checkLeaks(t, ctx) && t.state !== GameState.Active) return;
  if (a !== null) a.state = AccState.Cancelled;
  finish(t, ctx, a !== null ? Outcome.TechnicalDraw : Outcome.NoWinner);
}

export function revealableAt(t: StubTable): number {
  return t.endBlock + FINALITY_BLOCKS;
}

export function reveal(w: World, ctx: Ctx, id: number): void {
  const t = table(w, id);
  if (t.state !== GameState.Ended || t.outcome === Outcome.Abandoned || t.revealed) fail("WrongState");
  if (ctx.block < revealableAt(t)) fail("NotFinal");
  t.revealed = true;
}

export function settleLeak(w: World, ctx: Ctx, id: number): void {
  const t = table(w, id);
  if (!t.revealed || t.mode !== Mode.Mole || t.outcome !== Outcome.None || t.leakMask === 0) fail("WrongState");
  const mole = 1 << t.secret!.moleSeat;
  const moleLeaked = (t.leakMask & mole) !== 0;
  const honestLeaked = (t.leakMask & ~mole & 7) !== 0;
  t.outcome = moleLeaked && honestLeaked ? Outcome.TechnicalDraw : moleLeaked ? Outcome.HonestWin : Outcome.MoleWin;
}

// ---------- reads ----------

function triple(code: number): Triple {
  return { suspect: (code >> 4) as Value, tool: ((code >> 2) & 3) as Value, room: (code & 3) as Value };
}

export function viewOf(w: World, id: number, ctx: Pick<Ctx, "now" | "block">): GameView | null {
  const t = w.tables[String(id)];
  if (t === undefined) return null;
  const rounds: RoundView[] = t.rounds.map((r, i) => ({
    roundId: i + 1,
    state: r.state,
    openedAt: r.openedAt,
    closesAt: r.closesAt,
    graceEndsAt: r.graceEndsAt,
    submittedMask: r.submitted,
    result: r.state === RoundState.Resolved ? r.result : null,
  }));
  let revealed: Revealed | null = null;
  if (t.revealed && t.secret !== null) {
    revealed = {
      suspect: t.secret.suspect as Value,
      tool: t.secret.tool as Value,
      room: t.secret.room as Value,
      falseSlot: t.secret.falseSlot,
      moleSeat: t.mode === Mode.Mole ? (t.secret.moleSeat as Seat) : null,
      agreedTriples: t.mode === Mode.Mole ? t.archived.map(triple) : [],
    };
  }
  return {
    table: {
      tableId: BigInt(t.id),
      creator: t.creator,
      mode: t.mode,
      timerSeconds: t.timerSeconds,
      maxAccusations: t.maxAccusations,
      seats: [...t.seats],
      inviteVersion: [...t.inviteVersion],
    },
    state: t.state,
    outcome: t.outcome,
    winnerSeat: t.winnerSeat,
    activeAt: t.activeAt,
    deadline: t.deadline,
    endBlock: BigInt(t.endBlock),
    revealableAt: BigInt(revealableAt(t)),
    currentBlock: BigInt(ctx.block),
    now: ctx.now,
    graceSeconds: w.durations.grace,
    openings: t.rounds.length,
    accusationsLeft: t.accusationsLeft,
    drawAtDeadline: t.drawAtDeadline,
    rounds,
    accusations: t.accusations.map((a, i) => ({
      accusationId: i + 1,
      seat: a.seat,
      madeAt: a.madeAt,
      state: a.state,
      correct: a.state === AccState.Resolved ? a.correct : null,
    })),
    eliminated: t.eliminated,
    leakMask: t.leakMask,
    detectedLeaks: t.state === GameState.Active ? detected(t) : 0,
    revealed,
  };
}

/** The sender's own cards only (the stub's stand-in for user decryption). */
export function myCards(w: World, ctx: Pick<Ctx, "sender">, id: number): MyCards {
  const t = table(w, id);
  if (t.state !== GameState.Active && t.state !== GameState.Ended) fail("WrongState");
  if (t.secret === null) fail("WrongState");
  const seat = requireSeat(t, ctx.sender);
  const secret = t.secret!;
  const clues = [0, 1, 2, 3].map((k) => {
    const slot = seat * 4 + k;
    return { slot, category: slotCategory(slot), mask: secret.clues[slot]! };
  });
  const roleCard = t.mode === Mode.Mole ? (secret.moleSeat === seat ? caseCode(t) : HONEST_ROLE_CARD) : null;
  return { seat, clues, roleCard };
}

export function accessLogOf(w: World, id: number): AccessEvent[] {
  const t = table(w, id);
  const players = t.seats.filter((s): s is Address => s !== null);
  const isPlayer = (a: Address | null) => a !== null && players.some((p) => same(p, a));
  return w.acl
    .filter((e) => e.tableId === id || (e.tableId === null && isPlayer(e.delegator)))
    .map((e) => {
      const involved = [e.account, e.delegator, e.delegate].filter((a): a is Address => a !== null);
      const seat = e.account !== null ? seatOf(t, e.account) : e.delegator !== null ? seatOf(t, e.delegator) : null;
      return {
        kind: e.kind,
        block: BigInt(e.block),
        tx: e.tx,
        account: e.account,
        delegator: e.delegator,
        delegate: e.delegate,
        handleLabel: e.handleLabel,
        atTable: involved.every(isPlayer),
        seat,
      };
    });
}
