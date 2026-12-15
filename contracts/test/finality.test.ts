// T025 (spec 002, US5): the winner is visible at once; reveal and settleLeak only after the ending block
// is final (block.number > endBlock + 95, Zama "Reorgs handling"); abandoned tables are never revealed.
import { expect } from "chai";
import { ethers, network } from "hardhat";

import type { DetectivesGameHarness } from "../types";
import { aclAddress } from "./helpers/game";
import {
  MODE,
  OUTCOME,
  type Deployed,
  type Players,
  caseCode,
  createTable,
  deployHarness,
  encrypt8,
  getPlayers,
  publicProof,
  startTable,
  wait,
} from "./helpers/table";

async function mine(blocks: number): Promise<void> {
  if (blocks > 0) await network.provider.send("hardhat_mine", [ethers.toQuantity(blocks)]);
}

describe("DetectivesGame: reveal after finality (T025)", function () {
  this.timeout(600_000);
  let players: Players;
  let h: Deployed<DetectivesGameHarness>;
  let acl: string;

  before(async function () {
    players = await getPlayers();
    h = await deployHarness(players.deployer);
    acl = await aclAddress(h.address);
  });

  it("Mole result 1: outcome at once; reveal refused at endBlock + 95 and accepted at endBlock + 96", async function () {
    const { gameId } = await startTable(h, players, MODE.Mole, {
      timer: 100_000,
      madeUpCase: { suspect: 1, tool: 0, room: 3, moleSeat: 0 },
    });
    await wait(h.contract.connect(players.detectives[0]).openRound(gameId));
    for (const seat of [0, 1, 2] as const) {
      const enc = await encrypt8(h.address, players.detectives[seat], caseCode(1, 0, 3));
      await wait(h.contract.connect(players.detectives[seat]).submit(gameId, 1, enc.handle, enc.proof));
    }
    const p = await publicProof(await h.contract.roundResultHandle(gameId, 1));
    await wait(h.contract.proveRound(gameId, 1, p.abi, p.proof));
    expect(Number(await h.contract.outcomeOf(gameId))).to.equal(OUTCOME.HonestWin);
    const [, , endBlock] = await h.contract.timingOf(gameId);
    await expect(h.contract.reveal(gameId)).to.be.revertedWithCustomError(h.contract, "NotFinal");
    // The next transaction lands in block endBlock + 95: still refused.
    await mine(Number(endBlock) + 94 - (await ethers.provider.getBlockNumber()));
    await expect(h.contract.reveal(gameId)).to.be.revertedWithCustomError(h.contract, "NotFinal");
    expect(await ethers.provider.getBlockNumber()).to.equal(Number(endBlock) + 95);
    await wait(h.contract.reveal(gameId)); // block endBlock + 96
  });

  it("Mole leak: settleLeak is refused until the reveal, which waits for finality", async function () {
    const { gameId } = await startTable(h, players, MODE.Mole, {
      timer: 100_000,
      madeUpCase: { suspect: 0, tool: 0, room: 0, moleSeat: 1 },
    });
    const clue = await h.contract.clueHandle(gameId, 4);
    const c = new ethers.Contract(acl, ["function allow(bytes32,address)"], players.detectives[1]);
    await wait(c.getFunction("allow")(clue, players.detectives[2].address));
    await wait(h.contract.reportLeak(gameId, 1));
    expect(Number(await h.contract.outcomeOf(gameId))).to.equal(OUTCOME.None);
    await expect(h.contract.reveal(gameId)).to.be.revertedWithCustomError(h.contract, "NotFinal");
    await expect(h.contract.settleLeak(gameId, "0x", "0x")).to.be.revertedWithCustomError(h.contract, "WrongState");
    await mine(96);
    await wait(h.contract.reveal(gameId));
    const p = await publicProof(await h.contract.moleSeatHandle(gameId));
    await wait(h.contract.settleLeak(gameId, p.abi, p.proof));
    expect(Number(await h.contract.outcomeOf(gameId))).to.equal(OUTCOME.HonestWin);
  });

  it("an abandoned table is never revealed", async function () {
    const { tableId } = await createTable(h, players.detectives[0], MODE.Competition, 900);
    await wait(h.contract.connect(players.detectives[0]).abandonTable(tableId));
    await mine(500);
    await expect(h.contract.reveal(tableId)).to.be.revertedWithCustomError(h.contract, "NotFinal");
  });
});
