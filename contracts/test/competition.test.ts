// T019 (spec 002, US3): encrypted Competition accusations (constitution 1.5.0). Outcomes, validation,
// sender binding (mempool copy), the code never public, secret-independent cost, grace, cancel and
// finalize (technical draw in both orders), the other mode's functions. Research R8, R14.
import { expect } from "chai";
import { ethers, fhevm } from "hardhat";

import type { DetectivesGameHarness } from "../types";
import { aclAddress } from "./helpers/game";
import {
  ACC,
  MODE,
  OUTCOME,
  STATE,
  type Deployed,
  type Players,
  caseCode,
  deployHarness,
  encrypt8,
  getPlayers,
  isPublic,
  publicProof,
  setNextTime,
  startTable,
  wait,
} from "./helpers/table";

const CASE = { suspect: 3, tool: 0, room: 2, moleSeat: 0 };
const RIGHT = caseCode(3, 0, 2);
const GRACE = 600; // harness grace

describe("DetectivesGame: Competition accusations (T019)", function () {
  this.timeout(1_800_000);
  let players: Players;
  let h: Deployed<DetectivesGameHarness>;
  let acl: string;

  before(async function () {
    players = await getPlayers();
    h = await deployHarness(players.deployer);
    acl = await aclAddress(h.address);
  });

  async function newGame(timer = 100_000): Promise<bigint> {
    const { gameId } = await startTable(h, players, MODE.Competition, { timer, madeUpCase: CASE });
    return gameId;
  }

  async function accuse(gameId: bigint, seat: 0 | 1 | 2, value: number): Promise<bigint> {
    const signer = players.detectives[seat];
    const enc = await encrypt8(h.address, signer, value);
    const receipt = await wait(h.contract.connect(signer).accuse(gameId, enc.handle, enc.proof));
    for (const log of receipt.logs) {
      const parsed = h.contract.interface.parseLog({ topics: [...log.topics], data: log.data });
      if (parsed?.name === "Accused") return BigInt(parsed.args.accusationId as bigint);
    }
    throw new Error("no Accused");
  }

  async function resolve(gameId: bigint, id: bigint): Promise<void> {
    const p = await publicProof(await h.contract.accusationResultHandle(gameId, id));
    await wait(h.contract.resolveAccusation(gameId, id, p.abi, p.proof));
  }

  it("a correct accusation wins; a wrong one eliminates; partial matches and out-of-range codes are wrong", async function () {
    const g = await newGame();
    for (const value of [caseCode(3, 0, 1), caseCode(0, 0, 2), 64]) {
      const seat = value === 64 ? 2 : value === caseCode(3, 0, 1) ? 0 : 1;
      const id = await accuse(g, seat as 0 | 1 | 2, value);
      await resolve(g, id);
      const [, , state, correct] = await h.contract.accusationOf(g, id);
      expect(Number(state)).to.equal(ACC.Resolved);
      expect(correct).to.equal(false);
    }
    // Everyone eliminated: no winner.
    expect(Number(await h.contract.stateOf(g))).to.equal(STATE.Ended);
    expect(Number(await h.contract.outcomeOf(g))).to.equal(OUTCOME.NoWinner);

    const w = await newGame();
    const id = await accuse(w, 1, RIGHT);
    await resolve(w, id);
    expect(Number(await h.contract.outcomeOf(w))).to.equal(OUTCOME.CompetitionWin);
    expect(Number(await h.contract.winnerSeatOf(w))).to.equal(1);
  });

  it("the last player left plays on without winning automatically; timeout ends with no winner", async function () {
    const g = await newGame(5_000);
    await resolve(g, await accuse(g, 0, 0));
    await resolve(g, await accuse(g, 1, 0));
    expect(Number(await h.contract.stateOf(g))).to.equal(STATE.Active);
    const [, deadline] = await h.contract.timingOf(g);
    await setNextTime(Number(deadline));
    await wait(h.contract.finalize(g));
    expect(Number(await h.contract.outcomeOf(g))).to.equal(OUTCOME.NoWinner);
  });

  it("accuse: proof required, a mempool copy from another address fails, a reused handle fails, one pending at a time, eliminated seats cannot accuse", async function () {
    const g = await newGame();
    const [d0, d1] = players.detectives;
    const enc = await encrypt8(h.address, d0, RIGHT);
    await expect(h.contract.connect(d0).accuse(g, enc.handle, "0x")).to.be.revertedWithCustomError(
      h.contract,
      "EmptyInputProof",
    );
    // Mempool copy: d1 sends d0's ciphertext and proof first.
    await expect(h.contract.connect(d1).accuse(g, enc.handle, enc.proof)).to.be.reverted;
    await expect(h.contract.connect(players.outsider).accuse(g, enc.handle, enc.proof)).to.be.reverted;
    const id = await (async (): Promise<bigint> => {
      const receipt = await wait(h.contract.connect(d0).accuse(g, enc.handle, enc.proof));
      const log = receipt.logs
        .map((l) => h.contract.interface.parseLog({ topics: [...l.topics], data: l.data }))
        .find((p) => p?.name === "Accused");
      return BigInt(log?.args.accusationId as bigint);
    })();
    const other = await encrypt8(h.address, d1, 0);
    await expect(h.contract.connect(d1).accuse(g, other.handle, other.proof)).to.be.revertedWithCustomError(
      h.contract,
      "WrongState",
    );
    expect(Number((await h.contract.accusationOf(g, id))[2])).to.equal(ACC.Pending);
    // Reused handle in another game.
    const g2 = await newGame();
    await expect(h.contract.connect(d0).accuse(g2, enc.handle, enc.proof)).to.be.revertedWithCustomError(
      h.contract,
      "InputReused",
    );
    // An eliminated seat cannot accuse.
    await resolve(g2, await accuse(g2, 2, 0));
    const again = await encrypt8(h.address, players.detectives[2], RIGHT);
    await expect(
      h.contract.connect(players.detectives[2]).accuse(g2, again.handle, again.proof),
    ).to.be.revertedWithCustomError(h.contract, "NotSeated");
  });

  it("the accused code is never public; only the result is; cost does not depend on the value", async function () {
    const costs: bigint[] = [];
    for (const value of [RIGHT, 0, 63, 200]) {
      const g = await newGame();
      const signer = players.detectives[1];
      const enc = await encrypt8(h.address, signer, value);
      const receipt = await wait(h.contract.connect(signer).accuse(g, enc.handle, enc.proof));
      const tx = await ethers.provider.getTransaction(receipt.hash);
      if (tx === null) throw new Error("no tx");
      const calldata = ethers.getBytes(tx.data).reduce((s, b) => s + (b === 0 ? 4n : 16n), 0n);
      costs.push(receipt.gasUsed - 21_000n - calldata);
      expect(fhevm.computeTransactionHCU(receipt).globalHCU).to.be.lessThan(20_000_000);
      const id = 1n;
      expect(await isPublic(acl, await h.contract.accusationResultHandle(g, id))).to.equal(true);
      // The input and its contract copy are never public (the event carries no triple).
      expect(await isPublic(acl, enc.handle)).to.equal(false);
      const parsed = receipt.logs
        .map((l) => h.contract.interface.parseLog({ topics: [...l.topics], data: l.data }))
        .find((p) => p?.name === "Accused");
      expect(parsed?.args.length).to.equal(3);
    }
    expect(new Set(costs.map(String)).size).to.equal(1);
  });

  it("grace: a late proof fails; cancel only after the grace and it ends in a technical draw; both orders at the boundary", async function () {
    // Resolve at grace end - 1 then cancel: the game is won.
    const a = await newGame();
    const ida = await accuse(a, 0, RIGHT);
    const [, madeAt] = await h.contract.accusationOf(a, ida);
    const pa = await publicProof(await h.contract.accusationResultHandle(a, ida));
    await setNextTime(Number(madeAt) + GRACE - 1);
    await expect(h.contract.cancelAccusation(a, ida)).to.be.revertedWithCustomError(h.contract, "WrongState");
    await setNextTime(Number(madeAt) + GRACE - 1);
    await wait(h.contract.resolveAccusation(a, ida, pa.abi, pa.proof));
    expect(Number(await h.contract.outcomeOf(a))).to.equal(OUTCOME.CompetitionWin);

    // At the grace end: the proof is late in both orders; cancel gives a technical draw.
    for (const order of ["cancel first", "proof first"]) {
      const b = await newGame();
      const idb = await accuse(b, 0, RIGHT);
      const [, mb] = await h.contract.accusationOf(b, idb);
      const pb = await publicProof(await h.contract.accusationResultHandle(b, idb));
      await setNextTime(Number(mb) + GRACE);
      if (order === "proof first") {
        await expect(h.contract.resolveAccusation(b, idb, pb.abi, pb.proof)).to.be.revertedWithCustomError(
          h.contract,
          "WrongState",
        );
        await setNextTime(Number(mb) + GRACE);
      }
      await wait(h.contract.cancelAccusation(b, idb));
      await expect(h.contract.resolveAccusation(b, idb, pb.abi, pb.proof)).to.be.reverted;
      expect(Number(await h.contract.outcomeOf(b)), order).to.equal(OUTCOME.TechnicalDraw);
      // After a cancel nobody can accuse again (the correct result was public).
      const copy = await encrypt8(h.address, players.detectives[1], RIGHT);
      await expect(h.contract.connect(players.detectives[1]).accuse(b, copy.handle, copy.proof)).to.be.reverted;
    }
  });

  it("finalize and cancel past the grace give the same technical draw in both orders (D < G, D = G, D > G); within the grace finalize waits", async function () {
    for (const [label, accuseAt] of [
      ["D < G", 1000 - 100],
      ["D = G", 1000 - GRACE],
      ["D > G", 1000 - GRACE - 50],
    ] as const) {
      for (const order of ["finalize first", "cancel first"]) {
        const g = await newGame(1000);
        const [activeAt, deadline] = await h.contract.timingOf(g);
        await setNextTime(Number(activeAt) + accuseAt);
        const id = await accuse(g, 2, 0);
        const [, madeAt] = await h.contract.accusationOf(g, id);
        const graceEnd = Number(madeAt) + GRACE;
        if (graceEnd > Number(deadline)) {
          await setNextTime(Number(deadline));
          await expect(h.contract.finalize(g), `${label} within grace`).to.be.revertedWithCustomError(
            h.contract,
            "WrongState",
          );
        }
        const at = Math.max(graceEnd, Number(deadline));
        await setNextTime(at);
        if (order === "finalize first") await wait(h.contract.finalize(g));
        else await wait(h.contract.cancelAccusation(g, id));
        await setNextTime(at);
        await expect(order === "finalize first" ? h.contract.cancelAccusation(g, id) : h.contract.finalize(g)).to.be
          .reverted;
        expect(Number(await h.contract.outcomeOf(g)), `${label} ${order}`).to.equal(OUTCOME.TechnicalDraw);
      }
    }
  });

  it("double resolve and a wrong proof revert; only seated players accuse; Mole-only functions refuse a Competition game", async function () {
    const g = await newGame();
    const id = await accuse(g, 0, 5);
    const p = await publicProof(await h.contract.accusationResultHandle(g, id));
    const forged = ethers.AbiCoder.defaultAbiCoder().encode(["bool"], [p.clear === 0n]);
    await expect(h.contract.resolveAccusation(g, id, forged, p.proof)).to.be.reverted;
    await wait(h.contract.resolveAccusation(g, id, p.abi, p.proof));
    await expect(h.contract.resolveAccusation(g, id, p.abi, p.proof)).to.be.revertedWithCustomError(
      h.contract,
      "WrongState",
    );
    const outsider = await encrypt8(h.address, players.outsider, 0);
    await expect(
      h.contract.connect(players.outsider).accuse(g, outsider.handle, outsider.proof),
    ).to.be.revertedWithCustomError(h.contract, "NotSeated");
    await expect(h.contract.connect(players.detectives[1]).openRound(g)).to.be.revertedWithCustomError(
      h.contract,
      "WrongMode",
    );
  });

  it("every function of the other mode reverts with WrongMode and publishes nothing (T035)", async function () {
    const comp = await newGame();
    const { gameId: mole } = await startTable(h, players, MODE.Mole, { timer: 100_000, madeUpCase: CASE });
    const d0 = players.detectives[0];
    const enc = await encrypt8(h.address, d0, RIGHT);
    const start = (await ethers.provider.getBlockNumber()) + 1;
    // Competition functions on a Mole game.
    await expect(h.contract.connect(d0).accuse(mole, enc.handle, enc.proof)).to.be.revertedWithCustomError(
      h.contract,
      "WrongMode",
    );
    await expect(h.contract.resolveAccusation(mole, 1, "0x", "0x")).to.be.revertedWithCustomError(
      h.contract,
      "WrongMode",
    );
    await expect(h.contract.cancelAccusation(mole, 1)).to.be.revertedWithCustomError(h.contract, "WrongMode");
    // Mole functions on a Competition game.
    await expect(h.contract.connect(d0).submit(comp, 1, enc.handle, enc.proof)).to.be.revertedWithCustomError(
      h.contract,
      "WrongMode",
    );
    await expect(h.contract.closeRound(comp, 1)).to.be.revertedWithCustomError(h.contract, "WrongMode");
    await expect(h.contract.proveRound(comp, 1, "0x", "0x")).to.be.revertedWithCustomError(h.contract, "WrongMode");
    await expect(h.contract.annulRound(comp, 1)).to.be.revertedWithCustomError(h.contract, "WrongMode");
    // Reverted calls leave no ACL events in any later block: nothing became public.
    const logs = await ethers.provider.getLogs({ address: acl, fromBlock: start, toBlock: "latest" });
    expect(logs.length).to.equal(0);
    expect(await isPublic(acl, enc.handle)).to.equal(false);
  });

  it("after D, the proof that leaves nothing pending ends the game at once (review high 1 follow-up): wrong at D-1, D, D+1 and correct after D", async function () {
    for (const [label, offset, value, outcome] of [
      ["wrong, proof at D-1", -1, 0, OUTCOME.None],
      ["wrong, proof at D", 0, 0, OUTCOME.NoWinner],
      ["wrong, proof at D+1", 1, 0, OUTCOME.NoWinner],
      ["correct, proof at D+1", 1, RIGHT, OUTCOME.CompetitionWin],
    ] as const) {
      const g = await newGame(1000);
      const [activeAt, deadline] = await h.contract.timingOf(g);
      await setNextTime(Number(activeAt) + 900);
      const id = await accuse(g, 1, value);
      const p = await publicProof(await h.contract.accusationResultHandle(g, id));
      await setNextTime(Number(deadline) + offset);
      await wait(h.contract.resolveAccusation(g, id, p.abi, p.proof));
      expect(Number(await h.contract.outcomeOf(g)), label).to.equal(outcome);
      const [, , endBlock] = await h.contract.timingOf(g);
      if (outcome === OUTCOME.None) {
        expect(Number(await h.contract.stateOf(g)), label).to.equal(STATE.Active);
        expect(Number(endBlock), label).to.equal(0);
      } else {
        expect(Number(await h.contract.stateOf(g)), label).to.equal(STATE.Ended);
        expect(Number(endBlock), label).to.be.greaterThan(0);
        await expect(h.contract.finalize(g), label).to.be.revertedWithCustomError(h.contract, "WrongState");
      }
    }
  });
});
