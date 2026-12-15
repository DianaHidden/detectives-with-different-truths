import type { Address } from "viem";
import { describe, expect, it } from "vitest";

import type { GameView, RoundView } from "@/chain/types";
import { AccState, GameState, Mode, Outcome, RoundState } from "@/game/constants";
import { actionDeadline, dueAction, fallbackWait, isRace } from "@/game/auto-actions";
import { ContractError } from "@/chain/errors";

const A = "0x000000000000000000000000000000000000000a" as Address;
const B = "0x000000000000000000000000000000000000000b" as Address;
const C = "0x000000000000000000000000000000000000000c" as Address;
const X = "0x00000000000000000000000000000000000000ee" as Address;

function game(p: Partial<GameView> & { mode?: Mode }): GameView {
  const { mode = Mode.Mole, ...rest } = p;
  return {
    table: {
      tableId: 1n,
      creator: A,
      mode,
      timerSeconds: 1500,
      maxAccusations: 2,
      seats: [A, B, C],
      inviteVersion: [0, 0, 0],
    },
    state: GameState.Active,
    outcome: Outcome.None,
    winnerSeat: null,
    activeAt: 1000,
    deadline: 2500,
    endBlock: 0n,
    revealableAt: 96n,
    currentBlock: 50n,
    now: 1100,
    graceSeconds: 180,
    openings: 0,
    accusationsLeft: 2,
    drawAtDeadline: false,
    rounds: [],
    accusations: [],
    eliminated: 0,
    leakMask: 0,
    detectedLeaks: 0,
    revealed: null,
    ...rest,
  };
}

const round = (p: Partial<RoundView>): RoundView => ({
  roundId: 1,
  state: RoundState.Open,
  openedAt: 1000,
  closesAt: 1120,
  graceEndsAt: null,
  submittedMask: 0,
  result: null,
  ...p,
});

describe("automatic actions (research R6)", () => {
  it("nothing to do in a quiet active game", () => {
    expect(dueAction(game({}), A)).toBeNull();
    expect(dueAction(game({ rounds: [round({})] }), A)).toBeNull();
  });

  it("Mole: close at C, prove before G, annul at G", () => {
    expect(dueAction(game({ now: 1120, rounds: [round({})] }), A)).toEqual({ kind: "close", id: 1, key: "close:1" });
    const waiting = round({ state: RoundState.Waiting, graceEndsAt: 1300 });
    expect(dueAction(game({ now: 1200, rounds: [waiting] }), B)).toEqual({ kind: "prove", id: 1, key: "prove:1" });
    expect(dueAction(game({ now: 1300, rounds: [waiting] }), C)).toEqual({ kind: "annul", id: 1, key: "annul:1" });
  });

  it("Mole: finalize after the deadline only when nothing is open or waiting", () => {
    expect(dueAction(game({ now: 2500 }), A)).toEqual({ kind: "finalize", id: 0, key: "finalize" });
    expect(
      dueAction(game({ now: 2600, rounds: [round({ state: RoundState.Waiting, graceEndsAt: 2700 })] }), A)?.kind,
    ).toBe("prove");
  });

  it("Competition: resolve within the grace, cancel after, finalize after the deadline", () => {
    const acc = { accusationId: 1, seat: 0 as const, madeAt: 1100, state: AccState.Pending, correct: null };
    expect(dueAction(game({ mode: Mode.Competition, now: 1150, accusations: [acc] }), B)).toEqual({
      kind: "resolve",
      id: 1,
      key: "resolve:1",
    });
    expect(dueAction(game({ mode: Mode.Competition, now: 1280, accusations: [acc] }), B)).toEqual({
      kind: "cancel",
      id: 1,
      key: "cancel:1",
    });
    expect(dueAction(game({ mode: Mode.Competition, now: 2500 }), B)).toEqual({
      kind: "finalize",
      id: 0,
      key: "finalize",
    });
  });

  it("only seated players act during play; anyone may reveal and settle after the end", () => {
    expect(dueAction(game({ now: 1120, rounds: [round({})] }), X)).toBeNull();
    const ended = game({ state: GameState.Ended, outcome: Outcome.MoleWin, endBlock: 10n, revealableAt: 106n });
    expect(dueAction({ ...ended, currentBlock: 105n }, X)).toBeNull();
    expect(dueAction({ ...ended, currentBlock: 106n }, X)).toEqual({ kind: "reveal", id: 0, key: "reveal" });
    const leaked = {
      ...ended,
      outcome: Outcome.None,
      leakMask: 1,
      currentBlock: 200n,
      revealed: { suspect: 0, tool: 0, room: 0, falseSlot: 1, moleSeat: 0, agreedTriples: [] },
    } as GameView;
    expect(dueAction(leaked, X)).toEqual({ kind: "settle", id: 0, key: "settle" });
    expect(dueAction({ ...ended, outcome: Outcome.Abandoned, currentBlock: 500n }, X)).toBeNull();
    expect(dueAction({ ...ended, currentBlock: 500n, revealed: leaked.revealed }, X)).toBeNull();
  });

  it("races are recognised and swallowed", () => {
    expect(isRace(new ContractError("WrongState"))).toBe(true);
    expect(isRace(new ContractError("NotFinal"))).toBe(true);
    expect(isRace(new ContractError("BadInvite"))).toBe(false);
    expect(isRace(new Error("x"))).toBe(false);
  });
});

describe("who acts first", () => {
  it("the table creator leads; the others only fall back", async () => {
    const { isLeader } = await import("@/game/auto-actions");
    expect(isLeader(game({}), A)).toBe(true);
    expect(isLeader(game({}), B)).toBe(false);
    expect(isLeader(game({}), undefined)).toBe(false);
  });
});

describe("fallback timing", () => {
  it("never lets a fallback site miss a proof grace", () => {
    const base = { leader: false, fallbackMs: 40_000, dueForMs: 0, now: 1000 };
    const by = (at: number) => ({ at, reserveMs: 90_000 });
    expect(fallbackWait({ ...base, deadline: null })).toBe(40_000);
    expect(fallbackWait({ ...base, deadline: by(1000 + 180) })).toBe(40_000); // a whole grace left
    expect(fallbackWait({ ...base, deadline: by(1000 + 100) })).toBe(10_000); // 100 s left, 90 s kept in reserve
    expect(fallbackWait({ ...base, deadline: by(1000 + 30) })).toBe(0); // back at the end of the grace: at once
    expect(fallbackWait({ ...base, leader: true, deadline: null })).toBe(0);
    expect(fallbackWait({ ...base, dueForMs: 50_000, deadline: null })).toBe(0);
  });

  it("knows which actions have a grace", () => {
    const g = game({
      rounds: [round({ state: RoundState.Waiting, graceEndsAt: 1300 })],
    });
    expect(actionDeadline(g, { kind: "prove", id: 1, key: "prove:1" })).toEqual({ at: 1300, reserveMs: 90_000 });
    expect(actionDeadline(g, { kind: "finalize", id: 0, key: "finalize" })).toBeNull();
  });

  it("gives a close with two submissions the proof's deadline, so close and proof both fit (round 2)", () => {
    const two = game({ rounds: [round({ state: RoundState.Open, closesAt: 1200, submittedMask: 0b011 })] });
    const one = game({ rounds: [round({ state: RoundState.Open, closesAt: 1200, submittedMask: 0b001 })] });
    const close = { kind: "close", id: 1, key: "close:1" } as const;
    expect(actionDeadline(two, close)).toEqual({ at: 1200 + 180, reserveMs: 150_000 });
    expect(actionDeadline(one, close)).toBeNull();
    // back 35 s before the end of the grace: close at once instead of waiting 40 s
    expect(
      fallbackWait({ leader: false, fallbackMs: 40_000, dueForMs: 0, deadline: actionDeadline(two, close), now: 1345 }),
    ).toBe(0);
  });
});
