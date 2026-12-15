// T014 (spec 002, US2): Mole rounds beyond the catalogue: result computation for every agreement
// pattern, input rules (proof required, freshness, sender binding), archive, proofs, the 7th opening,
// each seat alone, the production durations, and no test-only functions in production.
import { expect } from "chai";

import type { DetectivesGameHarness } from "../types";
import {
  MODE,
  ROUND,
  type Deployed,
  type Players,
  caseCode,
  deployGame,
  deployHarness,
  encrypt8,
  getPlayers,
  publicProof,
  publicUint8,
  setNextTime,
  startTable,
  wait,
} from "./helpers/table";

const CASE = { suspect: 1, tool: 2, room: 3, moleSeat: 2 };
const RIGHT = caseCode(1, 2, 3);
const WRONG = caseCode(0, 0, 0);
const WRONG2 = caseCode(3, 3, 3);
const PASS = 200;

describe("DetectivesGame: Mole rounds (T014)", function () {
  this.timeout(1_800_000);
  let players: Players;
  let h: Deployed<DetectivesGameHarness>;

  before(async function () {
    players = await getPlayers();
    h = await deployHarness(players.deployer);
  });

  async function newGame(accusations = 2): Promise<bigint> {
    const { gameId } = await startTable(h, players, MODE.Mole, { timer: 100_000, accusations, madeUpCase: CASE });
    return gameId;
  }

  async function submitAs(gameId: bigint, round: number, seat: 0 | 1 | 2, value: number): Promise<void> {
    const signer = players.detectives[seat];
    const enc = await encrypt8(h.address, signer, value);
    await wait(h.contract.connect(signer).submit(gameId, round, enc.handle, enc.proof));
  }

  /** Opens a round, submits the given values (undefined = no submission), closes it and returns the result. */
  async function roundResult(values: (number | undefined)[]): Promise<number> {
    const gameId = await newGame();
    await wait(h.contract.connect(players.detectives[0]).openRound(gameId));
    for (const [seat, v] of values.entries()) if (v !== undefined) await submitAs(gameId, 1, seat as 0 | 1 | 2, v);
    const [state, , closesAt] = await h.contract.roundOf(gameId, 1);
    if (Number(state) === ROUND.Open) {
      await setNextTime(Number(closesAt));
      await wait(h.contract.closeRound(gameId, 1));
    }
    const [after, , , , clear] = await h.contract.roundOf(gameId, 1);
    if (Number(after) === ROUND.Resolved) return Number(clear);
    return publicUint8(await h.contract.roundResultHandle(gameId, 1));
  }

  it("result for every agreement pattern (pairs, triple, right or wrong, passes, out of range, two seats, three different)", async function () {
    const table: [(number | undefined)[], number][] = [
      [[RIGHT, RIGHT, RIGHT], 1],
      [[RIGHT, RIGHT, WRONG], 1],
      [[WRONG, RIGHT, RIGHT], 1],
      [[RIGHT, WRONG, RIGHT], 1],
      [[WRONG, WRONG, RIGHT], 2],
      [[WRONG, WRONG, WRONG], 2],
      [[WRONG, WRONG2, RIGHT], 0],
      [[PASS, PASS, PASS], 0],
      [[PASS, PASS, RIGHT], 0],
      [[64, 64, 64], 0], // out of range normalises to a per-seat sentinel: no agreement
      [[RIGHT, RIGHT, undefined], 1],
      [[WRONG, undefined, WRONG], 2],
      [[RIGHT, undefined, undefined], 0],
    ];
    for (const [values, want] of table) {
      expect(await roundResult(values), JSON.stringify(values)).to.equal(want);
    }
  });

  it("submit requires an input proof, rejects a reused handle (next round, second game), another sender's input, a second submission and a late one", async function () {
    const g1 = await newGame();
    const g2 = await newGame();
    const [d0, d1] = players.detectives;
    await wait(h.contract.connect(d0).openRound(g1));
    await wait(h.contract.connect(d0).openRound(g2));
    const enc = await encrypt8(h.address, d0, WRONG);
    await expect(h.contract.connect(d0).submit(g1, 1, enc.handle, "0x")).to.be.revertedWithCustomError(
      h.contract,
      "EmptyInputProof",
    );
    // Another sender cannot use d0's ciphertext and proof (input proof binds the sender).
    await expect(h.contract.connect(d1).submit(g1, 1, enc.handle, enc.proof)).to.be.reverted;
    await wait(h.contract.connect(d0).submit(g1, 1, enc.handle, enc.proof));
    // Second submission by the same seat.
    const again = await encrypt8(h.address, d0, WRONG2);
    await expect(h.contract.connect(d0).submit(g1, 1, again.handle, again.proof)).to.be.revertedWithCustomError(
      h.contract,
      "WrongState",
    );
    // The same handle in another game.
    await expect(h.contract.connect(d0).submit(g2, 1, enc.handle, enc.proof)).to.be.revertedWithCustomError(
      h.contract,
      "InputReused",
    );
    // Late submission (t >= C).
    const [, , closesAt] = await h.contract.roundOf(g1, 1);
    await setNextTime(Number(closesAt));
    const late = await encrypt8(h.address, d1, WRONG);
    await expect(h.contract.connect(d1).submit(g1, 1, late.handle, late.proof)).to.be.revertedWithCustomError(
      h.contract,
      "WrongState",
    );
    await wait(h.contract.closeRound(g1, 1));
    // The same handle in the next round of the same game.
    await wait(h.contract.connect(d0).openRound(g1));
    await expect(h.contract.connect(d0).submit(g1, 2, enc.handle, enc.proof)).to.be.revertedWithCustomError(
      h.contract,
      "InputReused",
    );
  });

  it("archives only after an applied result 2; a replayed proof and a proof of another round or game fail", async function () {
    const gameId = await newGame();
    const other = await newGame();
    const c = h.contract;
    // Round 1: result 2 (wrong agreement), proven.
    await wait(c.connect(players.detectives[0]).openRound(gameId));
    for (const seat of [0, 1, 2] as const) await submitAs(gameId, 1, seat, WRONG);
    const p1 = await publicProof(await c.roundResultHandle(gameId, 1));
    expect(p1.clear).to.equal(2n);
    expect((await c.archivedTriples(gameId)).length).to.equal(0);
    // Another game's waiting round rejects this proof.
    await wait(c.connect(players.detectives[0]).openRound(other));
    for (const seat of [0, 1, 2] as const) await submitAs(other, 1, seat, WRONG2);
    await expect(c.proveRound(other, 1, p1.abi, p1.proof)).to.be.reverted;
    await wait(c.proveRound(gameId, 1, p1.abi, p1.proof));
    expect((await c.archivedTriples(gameId)).length).to.equal(1);
    await expect(c.proveRound(gameId, 1, p1.abi, p1.proof)).to.be.revertedWithCustomError(c, "WrongState");
    // Round 2: result 0 archives nothing; round 1's proof does not fit round 2.
    await wait(c.connect(players.detectives[1]).openRound(gameId));
    await submitAs(gameId, 2, 0, WRONG);
    await submitAs(gameId, 2, 1, WRONG2);
    await submitAs(gameId, 2, 2, PASS);
    await expect(c.proveRound(gameId, 2, p1.abi, p1.proof)).to.be.reverted;
    const p2 = await publicProof(await c.roundResultHandle(gameId, 2));
    await wait(c.proveRound(gameId, 2, p2.abi, p2.proof));
    expect((await c.archivedTriples(gameId)).length).to.equal(1);
    const [, accLeft] = await c.roundsOf(gameId);
    expect(Number(accLeft)).to.equal(1);
  });

  it("no 7th opening", async function () {
    const gameId = await newGame();
    for (let i = 1; i <= 6; i++) {
      await wait(h.contract.connect(players.detectives[0]).openRound(gameId));
      const [, , closesAt] = await h.contract.roundOf(gameId, i);
      await setNextTime(Number(closesAt));
      await wait(h.contract.closeRound(gameId, i)); // 0 submissions: result 0 at once
    }
    // The 6th opening ended with 0: the mole wins and the game ends, so no 7th either way.
    await expect(h.contract.connect(players.detectives[0]).openRound(gameId)).to.be.reverted;
  });

  it("each seat alone can open, close and prove a round", async function () {
    for (const seat of [0, 1, 2] as const) {
      const gameId = await newGame();
      const me = players.detectives[seat];
      await wait(h.contract.connect(me).openRound(gameId));
      await submitAs(gameId, 1, 0, WRONG);
      await submitAs(gameId, 1, 1, WRONG);
      const [, , closesAt] = await h.contract.roundOf(gameId, 1);
      await setNextTime(Number(closesAt));
      await wait(h.contract.connect(me).closeRound(gameId, 1));
      const p = await publicProof(await h.contract.roundResultHandle(gameId, 1));
      await wait(h.contract.connect(me).proveRound(gameId, 1, p.abi, p.proof));
      const [state, , , , clear] = await h.contract.roundOf(gameId, 1);
      expect(Number(state)).to.equal(ROUND.Resolved);
      expect(Number(clear)).to.equal(2);
    }
  });

  it("production durations: window 120 s, grace 180 s at t = C and G; production has no test-only functions", async function () {
    const prod = await deployGame(players.deployer);
    expect(prod.contract.interface.hasFunction("drawCaseForTest")).to.equal(false);
    expect(
      prod.contract.interface.fragments.map((f) => ("name" in f ? String(f.name) : "")).some((n) => /ForTest/.test(n)),
    ).to.equal(false);
    const { gameId } = await startTable(prod, players, MODE.Mole);
    const c = prod.contract;
    await wait(c.connect(players.detectives[0]).openRound(gameId));
    const [, openedAt, closesAt] = await c.roundOf(gameId, 1);
    expect(Number(closesAt - openedAt)).to.equal(120);
    for (const seat of [0, 1] as const) {
      const enc = await encrypt8(prod.address, players.detectives[seat], 7);
      await wait(c.connect(players.detectives[seat]).submit(gameId, 1, enc.handle, enc.proof));
    }
    await setNextTime(Number(closesAt) - 1);
    await expect(c.closeRound(gameId, 1)).to.be.revertedWithCustomError(c, "WrongState");
    await setNextTime(Number(closesAt));
    await wait(c.closeRound(gameId, 1));
    // G = C + 180: annul only at t >= G.
    await setNextTime(Number(closesAt) + 179);
    await expect(c.annulRound(gameId, 1)).to.be.revertedWithCustomError(c, "WrongState");
    await setNextTime(Number(closesAt) + 180);
    await wait(c.annulRound(gameId, 1));
    expect(Number((await c.roundOf(gameId, 1))[0])).to.equal(ROUND.Annulled);
  });
});
