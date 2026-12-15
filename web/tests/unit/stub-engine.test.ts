import type { Address, Hex } from "viem";
import { describe, expect, it } from "vitest";

// Reference generator (tools/clue-scheme): the stub's made-up deal must look exactly like real cards.
import { generate } from "../../../tools/clue-scheme/src/scheme.ts";
import { ContractError } from "@/chain/errors";
import { PERMUTATIONS, dealClues, type MadeUpCase } from "@/chain/stub/deal";
import * as E from "@/chain/stub/engine";
import { GameState, Mode, Outcome, RoundState } from "@/game/constants";

const A = "0x000000000000000000000000000000000000000a" as Address;
const B = "0x000000000000000000000000000000000000000b" as Address;
const C = "0x000000000000000000000000000000000000000c" as Address;
const X = "0x00000000000000000000000000000000000000ee" as Address; // outsider
const S1 = "0x0000000000000000000000000000000000000101" as Address;
const S2 = "0x0000000000000000000000000000000000000102" as Address;
const PLAYERS = [A, B, C] as const;

const CASE: MadeUpCase = {
  suspect: 1,
  tool: 2,
  room: 3,
  falseSlot: 5,
  perms: [
    [0, 1, 2],
    [2, 0, 1],
    [1, 2, 0],
  ],
  moleSeat: 2,
};
const CODE = 1 * 16 + 2 * 4 + 3;
const WRONG = 0;

let clock = 1_000_000;
let block = 100;
const ctx = (sender: Address) => ({ sender, now: clock, block });

function throwsName(fn: () => unknown, name: string) {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(ContractError);
    expect((e as ContractError).errorName).toBe(name);
    return;
  }
  throw new Error(`expected ${name}`);
}

function setUp(mode: Mode, opts: { accusations?: number; timer?: number; made?: MadeUpCase } = {}) {
  clock = 1_000_000;
  block = 100;
  const w = E.emptyWorld();
  const id = E.createTable(w, ctx(A), {
    mode,
    timerSeconds: opts.timer ?? (mode === Mode.Mole ? 1500 : 900),
    accusations: opts.accusations ?? 2,
    signer1: S1,
    signer2: S2,
  });
  E.joinTable(w, ctx(B), id, 1, S1);
  E.joinTable(w, ctx(C), id, 2, S2);
  E.drawCase(w, ctx(A), id, opts.made ?? CASE);
  E.sealClues(w, ctx(B), id);
  return { w, id };
}

function input(w: E.World, who: Address, value: number): [Hex, Hex] {
  return [E.registerInput(w, value, who), "0x01"];
}

function submitAll(w: E.World, id: number, r: number, codes: readonly (number | null)[]) {
  codes.forEach((code, seat) => {
    if (code === null) return;
    E.submit(w, ctx(PLAYERS[seat]!), id, r, ...input(w, PLAYERS[seat]!, code));
  });
}

describe("deal", () => {
  it("matches the reference generator for every case, permutation choice and false slot sample", () => {
    for (let code = 0; code < 64; code++) {
      for (const falseSlot of [0, 3, 6, 11]) {
        const perms = [PERMUTATIONS[code % 6]!, PERMUTATIONS[(code + 1) % 6]!, PERMUTATIONS[(code + 4) % 6]!] as const;
        const made: MadeUpCase = {
          suspect: code >> 4,
          tool: (code >> 2) & 3,
          room: code & 3,
          falseSlot,
          perms,
          moleSeat: 0,
        };
        const ref = generate({
          case: { suspect: made.suspect, tool: made.tool, room: made.room },
          permutations: perms,
          falseSlot,
        } as Parameters<typeof generate>[0]).map((c) => c.mask);
        expect(dealClues(made)).toEqual(ref);
      }
    }
  });
});

describe("seating", () => {
  it("joins with the seat key, single use, and starts drawing when full", () => {
    const w = E.emptyWorld();
    const id = E.createTable(w, ctx(A), {
      mode: Mode.Competition,
      timerSeconds: 900,
      accusations: 2,
      signer1: S1,
      signer2: S2,
    });
    throwsName(() => E.joinTable(w, ctx(B), id, 1, S2), "BadInvite");
    throwsName(() => E.joinTable(w, ctx(A), id, 1, S1), "InvalidDetectives");
    E.joinTable(w, ctx(B), id, 1, S1);
    throwsName(() => E.joinTable(w, ctx(C), id, 1, S1), "WrongState");
    expect(E.viewOf(w, id, ctx(A))!.state).toBe(GameState.None);
    E.joinTable(w, ctx(C), id, 2, S2);
    expect(E.viewOf(w, id, ctx(A))!.state).toBe(GameState.Drawing);
  });

  it("rejects timers out of range and bad N", () => {
    const w = E.emptyWorld();
    const p = { signer1: S1, signer2: S2 };
    throwsName(
      () => E.createTable(w, ctx(A), { mode: Mode.Competition, timerSeconds: 599, accusations: 2, ...p }),
      "BadTimer",
    );
    throwsName(
      () => E.createTable(w, ctx(A), { mode: Mode.Mole, timerSeconds: 1801, accusations: 2, ...p }),
      "BadTimer",
    );
    throwsName(
      () => E.createTable(w, ctx(A), { mode: Mode.Mole, timerSeconds: 1500, accusations: 3, ...p }),
      "BadAccusations",
    );
    throwsName(
      () => E.createTable(w, ctx(A), { mode: Mode.Mole, timerSeconds: 1500, accusations: 2, signer1: S1, signer2: S1 }),
      "BadInvite",
    );
  });

  it("reissue invalidates the old key and refuses a used signer", () => {
    const w = E.emptyWorld();
    const id = E.createTable(w, ctx(A), {
      mode: Mode.Competition,
      timerSeconds: 900,
      accusations: 2,
      signer1: S1,
      signer2: S2,
    });
    throwsName(() => E.reissueInvite(w, ctx(B), id, 1, X), "NotSeated");
    throwsName(() => E.reissueInvite(w, ctx(A), id, 1, S2), "BadInvite");
    E.reissueInvite(w, ctx(A), id, 1, X);
    throwsName(() => E.joinTable(w, ctx(B), id, 1, S1), "BadInvite");
    E.joinTable(w, ctx(B), id, 1, X);
    expect(E.viewOf(w, id, ctx(A))!.table.inviteVersion[1]).toBe(1);
  });

  it("an active delegation blocks the join (both directions) until revoked, and blocks dealing", () => {
    const w = E.emptyWorld();
    const id = E.createTable(w, ctx(A), {
      mode: Mode.Competition,
      timerSeconds: 900,
      accusations: 2,
      signer1: S1,
      signer2: S2,
    });
    E.delegate(w, ctx(A), B);
    throwsName(() => E.joinTable(w, ctx(B), id, 1, S1), "ActiveDelegation");
    expect(E.delegationsBetween(w, clock, B, [A])).toEqual([
      { delegator: A, delegate: B, expiry: clock + 86_400, active: true },
    ]);
    E.revokeDelegation(w, ctx(A), B);
    E.joinTable(w, ctx(B), id, 1, S1);
    E.delegate(w, ctx(C), B);
    throwsName(() => E.joinTable(w, ctx(C), id, 2, S2), "ActiveDelegation");
    E.revokeDelegation(w, ctx(C), B);
    E.joinTable(w, ctx(C), id, 2, S2);
    E.drawCase(w, ctx(A), id, CASE);
    E.delegate(w, ctx(B), C);
    throwsName(() => E.sealClues(w, ctx(A), id), "ActiveDelegation");
    E.revokeDelegation(w, ctx(B), C);
    E.sealClues(w, ctx(A), id);
    expect(E.viewOf(w, id, ctx(A))!.state).toBe(GameState.Active);
  });

  it("abandon before Active ends the table, never revealable", () => {
    const w = E.emptyWorld();
    const id = E.createTable(w, ctx(A), {
      mode: Mode.Mole,
      timerSeconds: 1500,
      accusations: 2,
      signer1: S1,
      signer2: S2,
    });
    throwsName(() => E.abandonTable(w, ctx(B), id), "NotSeated");
    E.abandonTable(w, ctx(A), id);
    const v = E.viewOf(w, id, ctx(A))!;
    expect(v.outcome).toBe(Outcome.Abandoned);
    block += 200;
    throwsName(() => E.reveal(w, ctx(A), id), "WrongState");
  });
});

describe("privacy of views", () => {
  it("no view contains the case before the reveal; cards are per seat", () => {
    const { w, id } = setUp(Mode.Mole);
    const json = JSON.stringify(E.viewOf(w, id, ctx(A)), (_k, v) => (typeof v === "bigint" ? v.toString() : v));
    expect(json).not.toContain('"suspect"');
    expect(E.viewOf(w, id, ctx(A))!.revealed).toBeNull();
    const mine = E.myCards(w, ctx(B), id);
    expect(mine.seat).toBe(1);
    expect(mine.clues.map((c) => c.slot)).toEqual([4, 5, 6, 7]);
    expect(mine.roleCard).toBe(255);
    expect(E.myCards(w, ctx(C), id).roleCard).toBe(CODE); // seat 2 is the mole
    throwsName(() => E.myCards(w, ctx(X), id), "NotSeated");
  });
});

describe("Mole rounds", () => {
  it("result 1 when two agree on the case: honest win", () => {
    const { w, id } = setUp(Mode.Mole);
    const r = E.openRound(w, ctx(A), id);
    submitAll(w, id, r, [CODE, CODE, 64]);
    const v = E.viewOf(w, id, ctx(A))!;
    expect(v.rounds[0]!.state).toBe(RoundState.Waiting);
    expect(v.rounds[0]!.result).toBeNull();
    E.proveRound(w, ctx(B), id, r);
    expect(E.viewOf(w, id, ctx(A))!.outcome).toBe(Outcome.HonestWin);
  });

  it("result 2 uses an accusation; N used: mole wins; agreed triples revealed after finality", () => {
    const { w, id } = setUp(Mode.Mole, { accusations: 1 });
    const r = E.openRound(w, ctx(A), id);
    submitAll(w, id, r, [WRONG, WRONG, CODE]);
    E.proveRound(w, ctx(C), id, r);
    const v = E.viewOf(w, id, ctx(A))!;
    expect(v.rounds[0]!.result).toBe(2);
    expect(v.outcome).toBe(Outcome.MoleWin);
    throwsName(() => E.reveal(w, ctx(A), id), "NotFinal");
    block += 96;
    E.reveal(w, ctx(A), id);
    const rev = E.viewOf(w, id, ctx(A))!.revealed!;
    expect(rev).toEqual({
      suspect: 1,
      tool: 2,
      room: 3,
      falseSlot: 5,
      moleSeat: 2,
      agreedTriples: [{ suspect: 0, tool: 0, room: 0 }],
    });
  });

  it("no agreement: result 0; one submission closes with 0 without waiting", () => {
    const { w, id } = setUp(Mode.Mole);
    let r = E.openRound(w, ctx(A), id);
    submitAll(w, id, r, [1, 2, 3]);
    E.proveRound(w, ctx(A), id, r);
    expect(E.viewOf(w, id, ctx(A))!.rounds[0]!.result).toBe(0);
    r = E.openRound(w, ctx(A), id);
    submitAll(w, id, r, [CODE, null, null]);
    throwsName(() => E.closeRound(w, ctx(B), id, r), "WrongState");
    clock += 120;
    E.closeRound(w, ctx(B), id, r);
    const v = E.viewOf(w, id, ctx(A))!;
    expect(v.rounds[1]!.state).toBe(RoundState.Resolved);
    expect(v.rounds[1]!.result).toBe(0);
    expect(v.accusationsLeft).toBe(2);
  });

  it("one submission per seat; a pass never agrees; an input is single use and bound to its user", () => {
    const { w, id } = setUp(Mode.Mole);
    const r = E.openRound(w, ctx(A), id);
    const [h, p] = input(w, A, 64);
    throwsName(() => E.submit(w, ctx(B), id, r, h, p), "SenderNotAllowedToUseHandle");
    throwsName(() => E.submit(w, ctx(A), id, r, h, "0x"), "EmptyInputProof");
    E.submit(w, ctx(A), id, r, h, p);
    throwsName(() => E.submit(w, ctx(A), id, r, ...input(w, A, 64)), "WrongState");
    E.submit(w, ctx(B), id, r, ...input(w, B, 64));
    E.submit(w, ctx(C), id, r, ...input(w, C, 70));
    E.proveRound(w, ctx(A), id, r);
    expect(E.viewOf(w, id, ctx(A))!.rounds[0]!.result).toBe(0);
  });

  it("annul after the grace; a late proof is rejected", () => {
    const { w, id } = setUp(Mode.Mole);
    const r = E.openRound(w, ctx(A), id);
    submitAll(w, id, r, [CODE, CODE, null]);
    clock += 120;
    E.closeRound(w, ctx(A), id, r);
    throwsName(() => E.annulRound(w, ctx(A), id, r), "WrongState");
    clock += 180;
    throwsName(() => E.proveRound(w, ctx(A), id, r), "WrongState");
    E.annulRound(w, ctx(B), id, r);
    expect(E.viewOf(w, id, ctx(A))!.rounds[0]!.state).toBe(RoundState.Annulled);
    expect(E.viewOf(w, id, ctx(A))!.state).toBe(GameState.Active);
  });

  it("the 6th opening annulled: technical draw; 6th with result 0: mole wins", () => {
    for (const annul of [true, false]) {
      const { w, id } = setUp(Mode.Mole, { timer: 1800 });
      for (let i = 0; i < 5; i++) {
        const r = E.openRound(w, ctx(A), id);
        submitAll(w, id, r, [1, 2, 3]);
        E.proveRound(w, ctx(A), id, r);
      }
      const r = E.openRound(w, ctx(A), id);
      submitAll(w, id, r, [1, 2, 3]);
      if (annul) {
        clock += 180;
        E.annulRound(w, ctx(A), id, r);
      } else E.proveRound(w, ctx(A), id, r);
      expect(E.viewOf(w, id, ctx(A))!.outcome).toBe(annul ? Outcome.TechnicalDraw : Outcome.MoleWin);
      throwsName(() => E.openRound(w, ctx(A), id), "WrongState");
    }
  });

  it("after the deadline the action that leaves nothing waiting ends the game; finalize when nothing happened", () => {
    let { w, id } = setUp(Mode.Mole, { timer: 1200 });
    clock += 1100;
    const r = E.openRound(w, ctx(A), id);
    expect(E.viewOf(w, id, ctx(A))!.rounds[0]!.closesAt).toBe(clock + 100); // capped at the deadline
    submitAll(w, id, r, [CODE, WRONG, null]);
    clock += 100; // C = D
    E.closeRound(w, ctx(A), id, r); // waiting covers the deadline
    clock += 180;
    E.annulRound(w, ctx(A), id, r);
    expect(E.viewOf(w, id, ctx(A))!.outcome).toBe(Outcome.TechnicalDraw);
    throwsName(() => E.finalize(w, ctx(A), id), "WrongState");

    ({ w, id } = setUp(Mode.Mole, { timer: 1200 }));
    clock += 1200;
    throwsName(() => E.openRound(w, ctx(A), id), "WrongState");
    E.finalize(w, ctx(B), id);
    expect(E.viewOf(w, id, ctx(A))!.outcome).toBe(Outcome.MoleWin);
  });

  it("a leak ends a Mole game; settleLeak after the reveal decides by who leaked", () => {
    const cases: [number[], Outcome][] = [
      [[2], Outcome.HonestWin],
      [[0], Outcome.MoleWin],
      [[0, 2], Outcome.TechnicalDraw],
    ];
    for (const [leakers, outcome] of cases) {
      const { w, id } = setUp(Mode.Mole);
      for (const s of leakers) E.leakCard(w, ctx(PLAYERS[s]!), id, s as 0 | 1 | 2);
      expect(E.viewOf(w, id, ctx(A))!.detectedLeaks).toBe(leakers.reduce((m, s) => m | (1 << s), 0));
      E.openRound(w, ctx(B), id); // validate -> penalty -> no own effect
      const v = E.viewOf(w, id, ctx(A))!;
      expect(v.state).toBe(GameState.Ended);
      expect(v.rounds).toHaveLength(0);
      expect(v.outcome).toBe(Outcome.None);
      throwsName(() => E.settleLeak(w, ctx(A), id), "WrongState");
      block += 96;
      E.reveal(w, ctx(A), id);
      E.settleLeak(w, ctx(A), id);
      expect(E.viewOf(w, id, ctx(A))!.outcome).toBe(outcome);
    }
  });
});

describe("Competition", () => {
  it("a correct accusation wins; a wrong one eliminates; one pending at a time", () => {
    const { w, id } = setUp(Mode.Competition);
    const a1 = E.accuse(w, ctx(A), id, ...input(w, A, WRONG));
    throwsName(() => E.accuse(w, ctx(B), id, ...input(w, B, CODE)), "WrongState");
    E.resolveAccusation(w, ctx(C), id, a1);
    let v = E.viewOf(w, id, ctx(A))!;
    expect(v.eliminated).toBe(1);
    expect(v.accusations[0]!.correct).toBe(false);
    throwsName(() => E.accuse(w, ctx(A), id, ...input(w, A, CODE)), "WrongState");
    const a2 = E.accuse(w, ctx(B), id, ...input(w, B, CODE));
    E.resolveAccusation(w, ctx(A), id, a2);
    v = E.viewOf(w, id, ctx(A))!;
    expect(v.outcome).toBe(Outcome.CompetitionWin);
    expect(v.winnerSeat).toBe(1);
    expect(JSON.stringify(v.accusations)).not.toContain("code");
  });

  it("no proof within the grace: cancel gives a technical draw", () => {
    const { w, id } = setUp(Mode.Competition);
    const a = E.accuse(w, ctx(A), id, ...input(w, A, WRONG));
    throwsName(() => E.cancelAccusation(w, ctx(B), id, a), "WrongState");
    clock += 180;
    throwsName(() => E.resolveAccusation(w, ctx(B), id, a), "WrongState");
    E.cancelAccusation(w, ctx(B), id, a);
    expect(E.viewOf(w, id, ctx(A))!.outcome).toBe(Outcome.TechnicalDraw);
  });

  it("the deadline gives no winner; a wrong proof after the deadline ends the game at once", () => {
    let { w, id } = setUp(Mode.Competition, { timer: 600 });
    clock += 600;
    throwsName(() => E.accuse(w, ctx(A), id, ...input(w, A, CODE)), "WrongState");
    E.finalize(w, ctx(A), id);
    expect(E.viewOf(w, id, ctx(A))!.outcome).toBe(Outcome.NoWinner);

    ({ w, id } = setUp(Mode.Competition, { timer: 600 }));
    clock += 599;
    const a = E.accuse(w, ctx(A), id, ...input(w, A, WRONG));
    clock += 10;
    E.resolveAccusation(w, ctx(B), id, a);
    expect(E.viewOf(w, id, ctx(A))!.outcome).toBe(Outcome.NoWinner);
  });

  it("a leaker is eliminated and the call still runs for a caller who keeps the right", () => {
    const { w, id } = setUp(Mode.Competition);
    E.leakCard(w, ctx(C), id, 2);
    const a = E.accuse(w, ctx(A), id, ...input(w, A, CODE));
    expect(a).toBe(1);
    expect(E.viewOf(w, id, ctx(A))!.eliminated).toBe(4);
    E.resolveAccusation(w, ctx(B), id, a);
    expect(E.viewOf(w, id, ctx(A))!.outcome).toBe(Outcome.CompetitionWin);
  });

  it("an accuser eliminated by a leak while pending: correct gives a technical draw", () => {
    const { w, id } = setUp(Mode.Competition);
    const a = E.accuse(w, ctx(A), id, ...input(w, A, CODE));
    E.leakCard(w, ctx(A), id, 0);
    E.resolveAccusation(w, ctx(B), id, a);
    expect(E.viewOf(w, id, ctx(A))!.outcome).toBe(Outcome.TechnicalDraw);
  });
});

describe("access log", () => {
  it("lists card grants, leaks and delegations including revoked ones, marking outside addresses", () => {
    const { w, id } = setUp(Mode.Mole);
    E.delegate(w, ctx(A), X);
    E.revokeDelegation(w, ctx(A), X);
    E.leakCard(w, ctx(B), id, 1);
    const log = E.accessLogOf(w, id);
    expect(log.filter((e) => e.kind === "Allowed")).toHaveLength(12 + 3 + 1);
    const del = log.filter((e) => e.kind !== "Allowed");
    expect(del.map((e) => e.kind)).toEqual(["DelegatedForUserDecryption", "RevokedDelegationForUserDecryption"]);
    expect(del.every((e) => !e.atTable)).toBe(true);
    expect(log.filter((e) => e.kind === "Allowed").every((e) => e.atTable)).toBe(true);
  });
});
