// T023 (spec 002, US4): every ending goes through spec 001's _endGame, so _onEnd records the ending
// block exactly once (the finality check of the reveal depends on it). Research R12.
import { expect } from "chai";
import { ethers } from "hardhat";

import type { DetectivesGameHarness } from "../types";
import { aclAddress } from "./helpers/game";
import {
  MODE,
  OUTCOME,
  STATE,
  type Deployed,
  type Players,
  caseCode,
  deployHarness,
  encrypt8,
  getPlayers,
  publicProof,
  setNextTime,
  startTable,
  wait,
} from "./helpers/table";

const CASE = { suspect: 0, tool: 1, room: 2, moleSeat: 1 };
const RIGHT = caseCode(0, 1, 2);
const WRONG = caseCode(3, 3, 3);

describe("DetectivesGame: every ending records its block (T023)", function () {
  this.timeout(1_800_000);
  let players: Players;
  let h: Deployed<DetectivesGameHarness>;
  let acl: string;

  before(async function () {
    players = await getPlayers();
    h = await deployHarness(players.deployer);
    acl = await aclAddress(h.address);
  });

  async function game(mode: number, accusations = 2, timer = 100_000): Promise<bigint> {
    return (await startTable(h, players, mode, { timer, accusations, madeUpCase: CASE })).gameId;
  }

  async function round(g: bigint, id: number, values: number[]): Promise<void> {
    await wait(h.contract.connect(players.detectives[0]).openRound(g));
    for (const [seat, v] of values.entries()) {
      const signer = players.detectives[seat as 0 | 1 | 2];
      const enc = await encrypt8(h.address, signer, v);
      await wait(h.contract.connect(signer).submit(g, id, enc.handle, enc.proof));
    }
    const [state, , closesAt] = await h.contract.roundOf(g, id);
    if (Number(state) === 1) {
      await setNextTime(Number(closesAt));
      await wait(h.contract.closeRound(g, id));
    }
    const [after] = await h.contract.roundOf(g, id);
    if (Number(after) === 2) {
      const p = await publicProof(await h.contract.roundResultHandle(g, id));
      await wait(h.contract.proveRound(g, id, p.abi, p.proof));
    }
  }

  async function accuse(g: bigint, seat: 0 | 1 | 2, value: number): Promise<void> {
    const signer = players.detectives[seat];
    const enc = await encrypt8(h.address, signer, value);
    await wait(h.contract.connect(signer).accuse(g, enc.handle, enc.proof));
    const id = (await h.contract.queryFilter(h.contract.filters.Accused(g))).length;
    const p = await publicProof(await h.contract.accusationResultHandle(g, id));
    await wait(h.contract.resolveAccusation(g, id, p.abi, p.proof));
  }

  async function leak(g: bigint, from: 0 | 1 | 2): Promise<void> {
    const clue = await h.contract.clueHandle(g, from * 4);
    const next = players.detectives[((from + 1) % 3) as 0 | 1 | 2];
    const c = new ethers.Contract(acl, ["function allow(bytes32,address)"], players.detectives[from]);
    await wait(c.getFunction("allow")(clue, next.address));
  }

  const endings: [string, number, () => Promise<bigint>][] = [
    [
      "Mole result 1",
      OUTCOME.HonestWin,
      async () => {
        const g = await game(MODE.Mole);
        await round(g, 1, [RIGHT, RIGHT]);
        return g;
      },
    ],
    [
      "Mole accusations used",
      OUTCOME.MoleWin,
      async () => {
        const g = await game(MODE.Mole, 1);
        await round(g, 1, [WRONG, WRONG]);
        return g;
      },
    ],
    [
      "Mole 6th opening",
      OUTCOME.MoleWin,
      async () => {
        const g = await game(MODE.Mole);
        for (let i = 1; i <= 6; i++) await round(g, i, []);
        return g;
      },
    ],
    [
      "Mole deadline",
      OUTCOME.MoleWin,
      async () => {
        const g = await game(MODE.Mole, 2, 1000);
        const [, d] = await h.contract.timingOf(g);
        await setNextTime(Number(d));
        await wait(h.contract.finalize(g));
        return g;
      },
    ],
    [
      "Mole leak",
      OUTCOME.None,
      async () => {
        const g = await game(MODE.Mole);
        await leak(g, 0);
        await wait(h.contract.reportLeak(g, 0));
        return g;
      },
    ],
    [
      "Competition win",
      OUTCOME.CompetitionWin,
      async () => {
        const g = await game(MODE.Competition);
        await accuse(g, 2, RIGHT);
        return g;
      },
    ],
    [
      "Competition everyone eliminated",
      OUTCOME.NoWinner,
      async () => {
        const g = await game(MODE.Competition);
        for (const s of [0, 1, 2] as const) await accuse(g, s, WRONG);
        return g;
      },
    ],
    [
      "Competition deadline",
      OUTCOME.NoWinner,
      async () => {
        const g = await game(MODE.Competition, 2, 1000);
        const [, d] = await h.contract.timingOf(g);
        await setNextTime(Number(d));
        await wait(h.contract.finalize(g));
        return g;
      },
    ],
    [
      "Competition all leaked",
      OUTCOME.NoWinner,
      async () => {
        const g = await game(MODE.Competition);
        for (const s of [0, 1, 2] as const) await leak(g, s);
        await wait(h.contract.reportLeak(g, 0));
        return g;
      },
    ],
  ];

  for (const [name, outcome, run] of endings) {
    it(name, async function () {
      const g = await run();
      expect(Number(await h.contract.stateOf(g))).to.equal(STATE.Ended);
      expect(Number(await h.contract.outcomeOf(g))).to.equal(outcome);
      const [, , endBlock] = await h.contract.timingOf(g);
      expect(Number(endBlock)).to.be.greaterThan(0);
      expect(Number(endBlock)).to.be.at.most(await ethers.provider.getBlockNumber());
      expect(Number(await h.contract.revealableAt(g))).to.equal(Number(endBlock) + 96);
    });
  }
});
