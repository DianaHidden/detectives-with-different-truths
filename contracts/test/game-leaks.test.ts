// T021 (spec 002, US4): the leak rule in every game-changing call (validate -> _checkLeaks -> effect).
// Mole: the penalty ends the game and the call has no own effect. Competition: the penalty eliminates the
// leaker and the call still runs if its caller keeps the right (owner decision, review 002-codex-plan
// high 1); a pending accusation of a leaker resolves by proof (spec requirement 22). The winner depends
// only on when a leak happened, not on the order of the calls after it.
import type { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { expect } from "chai";
import { ethers } from "hardhat";

import type { DetectivesGameHarness } from "../types";
import { aclAddress } from "./helpers/game";
import {
  MODE,
  OUTCOME,
  ROUND,
  STATE,
  type Deployed,
  type Players,
  caseCode,
  deployHarness,
  encrypt8,
  getPlayers,
  mineToFinal,
  publicProof,
  setNextTime,
  startTable,
  wait,
} from "./helpers/table";

const CASE = { suspect: 1, tool: 1, room: 1, moleSeat: 2 };
const RIGHT = caseCode(1, 1, 1);
const WRONG = caseCode(2, 2, 2);
const GRACE = 600;

describe("DetectivesGame: leak rule in every game-changing call (T021)", function () {
  this.timeout(1_800_000);
  let players: Players;
  let h: Deployed<DetectivesGameHarness>;
  let acl: string;

  before(async function () {
    players = await getPlayers();
    h = await deployHarness(players.deployer);
    acl = await aclAddress(h.address);
  });

  const seat = (i: 0 | 1 | 2): HardhatEthersSigner => players.detectives[i];

  async function game(mode: number, timer = 100_000): Promise<bigint> {
    const { gameId } = await startTable(h, players, mode, { timer, madeUpCase: CASE });
    return gameId;
  }

  /** Seat `from` grants its first clue to the next seat: a direct, detectable leak. */
  async function leak(gameId: bigint, from: 0 | 1 | 2): Promise<void> {
    const clue = await h.contract.clueHandle(gameId, from * 4);
    const next = seat(((from + 1) % 3) as 0 | 1 | 2);
    const c = new ethers.Contract(acl, ["function allow(bytes32 handle, address account)"], seat(from));
    await wait(c.getFunction("allow")(clue, next.address));
  }

  async function submit(gameId: bigint, round: number, who: 0 | 1 | 2, value: number): Promise<void> {
    const enc = await encrypt8(h.address, seat(who), value);
    await wait(h.contract.connect(seat(who)).submit(gameId, round, enc.handle, enc.proof));
  }

  async function accuse(gameId: bigint, who: 0 | 1 | 2, value: number): Promise<bigint> {
    const enc = await encrypt8(h.address, seat(who), value);
    await wait(h.contract.connect(seat(who)).accuse(gameId, enc.handle, enc.proof));
    return BigInt((await h.contract.queryFilter(h.contract.filters.Accused(gameId))).length);
  }

  async function settle(gameId: bigint): Promise<number> {
    await mineToFinal();
    await wait(h.contract.reveal(gameId));
    const p = await publicProof(await h.contract.moleSeatHandle(gameId));
    await wait(h.contract.settleLeak(gameId, p.abi, p.proof));
    return Number(await h.contract.outcomeOf(gameId));
  }

  describe("Mole: the penalty ends the game and the call has no effect of its own", function () {
    it("openRound", async function () {
      const g = await game(MODE.Mole);
      await leak(g, 0);
      await wait(h.contract.connect(seat(1)).openRound(g));
      expect(Number(await h.contract.stateOf(g))).to.equal(STATE.Ended);
      expect(Number((await h.contract.roundsOf(g))[0])).to.equal(0);
      expect(await settle(g)).to.equal(OUTCOME.MoleWin);
    });

    it("submit", async function () {
      const g = await game(MODE.Mole);
      await wait(h.contract.connect(seat(0)).openRound(g));
      await leak(g, 2); // the mole
      await submit(g, 1, 0, RIGHT);
      expect(Number((await h.contract.roundOf(g, 1))[3])).to.equal(0);
      expect(await settle(g)).to.equal(OUTCOME.HonestWin);
    });

    it("closeRound, and an invalid close (before C) still reverts", async function () {
      const g = await game(MODE.Mole);
      await wait(h.contract.connect(seat(0)).openRound(g));
      await submit(g, 1, 0, RIGHT);
      await submit(g, 1, 2, RIGHT);
      await leak(g, 1);
      await expect(h.contract.closeRound(g, 1)).to.be.revertedWithCustomError(h.contract, "WrongState");
      const [, , closesAt] = await h.contract.roundOf(g, 1);
      await setNextTime(Number(closesAt));
      await wait(h.contract.closeRound(g, 1));
      expect(Number((await h.contract.roundOf(g, 1))[0])).to.equal(ROUND.Open);
      expect(await settle(g)).to.equal(OUTCOME.MoleWin);
    });

    it("proveRound and annulRound", async function () {
      for (const call of ["prove", "annul"] as const) {
        const g = await game(MODE.Mole);
        await wait(h.contract.connect(seat(0)).openRound(g));
        await submit(g, 1, 0, RIGHT);
        await submit(g, 1, 1, RIGHT);
        const [, , closesAt] = await h.contract.roundOf(g, 1);
        await setNextTime(Number(closesAt));
        await wait(h.contract.closeRound(g, 1));
        await leak(g, 0);
        if (call === "prove") {
          const p = await publicProof(await h.contract.roundResultHandle(g, 1));
          await wait(h.contract.proveRound(g, 1, p.abi, p.proof));
        } else {
          await setNextTime(Number(closesAt) + GRACE);
          await wait(h.contract.annulRound(g, 1));
        }
        expect(Number((await h.contract.roundOf(g, 1))[0]), call).to.equal(ROUND.Waiting);
        expect(await settle(g), call).to.equal(OUTCOME.MoleWin);
      }
    });

    it("finalize", async function () {
      const g = await game(MODE.Mole, 2000);
      await leak(g, 2);
      const [, deadline] = await h.contract.timingOf(g);
      await setNextTime(Number(deadline));
      await wait(h.contract.finalize(g));
      expect(await settle(g)).to.equal(OUTCOME.HonestWin);
    });
  });

  describe("Competition: the penalty eliminates the leaker and the call still runs if its caller keeps the right", function () {
    it("once B's leak exists, reportLeak(B) and resolveAccusation(A) give the same winner in both orders (before D and in the last grace block)", async function () {
      for (const when of ["before D", "last grace block"]) {
        for (const order of ["report first", "resolve first"]) {
          const g = await game(MODE.Competition);
          const id = await accuse(g, 0, RIGHT);
          const [, madeAt] = await h.contract.accusationOf(g, id);
          const p = await publicProof(await h.contract.accusationResultHandle(g, id));
          await leak(g, 1);
          const at = when === "before D" ? Number(madeAt) + 10 : Number(madeAt) + GRACE - 1;
          await setNextTime(at);
          if (order === "report first") {
            await wait(h.contract.reportLeak(g, 1));
            await setNextTime(at);
          }
          await wait(h.contract.resolveAccusation(g, id, p.abi, p.proof));
          expect(Number(await h.contract.outcomeOf(g)), `${when} ${order}`).to.equal(OUTCOME.CompetitionWin);
          expect(Number(await h.contract.winnerSeatOf(g))).to.equal(0);
          expect(Number((await h.contract.leaksOf(g))[1]) & 2).to.equal(2);
        }
      }
    });

    it("accuse by a caller who keeps the right still runs; the leaker's own accuse is refused but the penalty stays", async function () {
      const g = await game(MODE.Competition);
      await leak(g, 1);
      await accuse(g, 0, WRONG); // detects 1's leak, eliminates 1, and still accuses
      expect(Number((await h.contract.leaksOf(g))[1]) & 2).to.equal(2);
      expect((await h.contract.queryFilter(h.contract.filters.Accused(g))).length).to.equal(1);

      const g2 = await game(MODE.Competition);
      await leak(g2, 2);
      const enc = await encrypt8(h.address, seat(2), RIGHT);
      await wait(h.contract.connect(seat(2)).accuse(g2, enc.handle, enc.proof)); // no revert: penalty applied
      expect(Number((await h.contract.leaksOf(g2))[1]) & 4).to.equal(4);
      expect((await h.contract.queryFilter(h.contract.filters.Accused(g2))).length).to.equal(0);
    });

    it("an invalid input proof still reverts and changes nothing when a leak exists (review 002-codex-contract medium)", async function () {
      // Mole submit with another player's ciphertext and proof.
      const g = await game(MODE.Mole);
      await wait(h.contract.connect(seat(0)).openRound(g));
      await leak(g, 2);
      const foreign = await encrypt8(h.address, seat(0), RIGHT);
      await expect(h.contract.connect(seat(1)).submit(g, 1, foreign.handle, foreign.proof)).to.be.reverted;
      expect(Number(await h.contract.stateOf(g))).to.equal(STATE.Active);
      // The rightful owner can still use the input later (it was not consumed by the failed call).
      await wait(h.contract.connect(seat(0)).submit(g, 1, foreign.handle, foreign.proof)); // applies the penalty
      expect(Number(await h.contract.stateOf(g))).to.equal(STATE.Ended);

      // Competition accuse with another player's ciphertext and proof: the leaker is not eliminated by it.
      const c = await game(MODE.Competition);
      await leak(c, 1);
      const theirs = await encrypt8(h.address, seat(0), WRONG);
      await expect(h.contract.connect(seat(1)).accuse(c, theirs.handle, theirs.proof)).to.be.reverted;
      expect(Number((await h.contract.leaksOf(c))[1])).to.equal(0);
    });

    it("accuse against an existing leak: reportLeak first or accuse first give the same final state (T036)", async function () {
      for (const order of ["report first", "accuse first"]) {
        const g = await game(MODE.Competition);
        await leak(g, 1);
        if (order === "report first") await wait(h.contract.reportLeak(g, 1));
        await accuse(g, 0, WRONG);
        expect(Number((await h.contract.leaksOf(g))[1]), order).to.equal(2);
        expect((await h.contract.queryFilter(h.contract.filters.Accused(g))).length, order).to.equal(1);
        expect(Number(await h.contract.stateOf(g)), order).to.equal(STATE.Active);
      }
    });

    it("cancel and finalize against reportLeak in both orders give the same outcome", async function () {
      for (const call of ["cancel", "finalize"] as const) {
        for (const order of ["report first", "call first"]) {
          const g = await game(MODE.Competition, 1000);
          const [activeAt, deadline] = await h.contract.timingOf(g);
          await setNextTime(Number(activeAt) + 900);
          const id = await accuse(g, 0, WRONG);
          await leak(g, 1);
          const at = Math.max(Number(activeAt) + 900 + GRACE, Number(deadline));
          await setNextTime(at);
          if (order === "report first") {
            await wait(h.contract.reportLeak(g, 1));
            await setNextTime(at);
          }
          if (call === "cancel") await wait(h.contract.cancelAccusation(g, id));
          else await wait(h.contract.finalize(g));
          expect(Number(await h.contract.outcomeOf(g)), `${call} ${order}`).to.equal(OUTCOME.TechnicalDraw);
        }
      }
    });

    it("a pending accusation of a seat eliminated by a leak resolves by proof (owner decision 2026-12-13)", async function () {
      // Wrong, then the accuser leaks: the proof applies, nothing changes, the game goes on (both orders).
      for (const order of ["report first", "resolve first"]) {
        const g = await game(MODE.Competition);
        const id = await accuse(g, 0, WRONG);
        const p = await publicProof(await h.contract.accusationResultHandle(g, id));
        await leak(g, 0);
        if (order === "report first") await wait(h.contract.reportLeak(g, 0));
        await wait(h.contract.resolveAccusation(g, id, p.abi, p.proof));
        expect(Number(await h.contract.stateOf(g)), order).to.equal(STATE.Active);
        expect(Number(await h.contract.outcomeOf(g))).to.equal(OUTCOME.None);
      }
      // Correct, then the accuser leaks: technical draw (both orders).
      for (const order of ["report first", "resolve first"]) {
        const g = await game(MODE.Competition);
        const id = await accuse(g, 1, RIGHT);
        const p = await publicProof(await h.contract.accusationResultHandle(g, id));
        await leak(g, 1);
        if (order === "report first") await wait(h.contract.reportLeak(g, 1));
        await wait(h.contract.resolveAccusation(g, id, p.abi, p.proof));
        expect(Number(await h.contract.outcomeOf(g)), order).to.equal(OUTCOME.TechnicalDraw);
      }
      // A leak only after the winning proof changes nothing: the game had ended.
      const g = await game(MODE.Competition);
      const id = await accuse(g, 1, RIGHT);
      const p = await publicProof(await h.contract.accusationResultHandle(g, id));
      await wait(h.contract.resolveAccusation(g, id, p.abi, p.proof));
      await leak(g, 1);
      await expect(h.contract.reportLeak(g, 1)).to.be.revertedWithCustomError(h.contract, "WrongState");
      expect(Number(await h.contract.outcomeOf(g))).to.equal(OUTCOME.CompetitionWin);
      // No proof within the grace: cancel, technical draw.
      const g2 = await game(MODE.Competition);
      const id2 = await accuse(g2, 2, RIGHT);
      await leak(g2, 2);
      await wait(h.contract.reportLeak(g2, 2));
      const [, madeAt] = await h.contract.accusationOf(g2, id2);
      await setNextTime(Number(madeAt) + GRACE);
      await wait(h.contract.cancelAccusation(g2, id2));
      expect(Number(await h.contract.outcomeOf(g2))).to.equal(OUTCOME.TechnicalDraw);
    });
  });
});
