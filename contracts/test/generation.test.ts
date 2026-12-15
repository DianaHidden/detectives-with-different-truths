// T017 (spec 001, US2): game creation, generation state machine and each detective's own clues.
// The comparison of all 12 clues with the reference generator needs the reveal and lives in
// generation.reveal.test.ts (it passes at T025). During play a detective only decrypts their own clues.
import { expect } from "chai";
import { ethers } from "hardhat";

import {
  MAX_SEAL_STEPS,
  MODE,
  STATE,
  type Players,
  decryptOwn,
  deployHarness,
  getPlayers,
  startGame,
} from "./helpers/game";

function popcount(n: number): number {
  let c = 0;
  for (let b = 0; b < 8; b++) if ((n >> b) & 1) c++;
  return c;
}

describe("CaseAndClues: creation and generation (T017)", function () {
  this.timeout(600_000);
  let players: Players;

  before(async function () {
    players = await getPlayers();
  });

  describe("createGame", function () {
    it("stores the detectives and the mode, starts in Drawing and emits public data only", async function () {
      const { contract } = await deployHarness(players.deployer);
      const addrs = players.detectives.map((d) => d.address) as [string, string, string];
      for (const mode of [MODE.Competition, MODE.Mole]) {
        const id = await contract.createGame.staticCall(addrs, mode);
        await expect(contract.createGame(addrs, mode)).to.emit(contract, "GameCreated").withArgs(id, addrs, mode);
        expect(await contract.detectivesOf(id)).to.deep.equal(addrs);
        expect(Number(await contract.modeOf(id))).to.equal(mode);
        expect(Number(await contract.stateOf(id))).to.equal(STATE.Drawing);
      }
    });

    it("rejects a zero address and repeated addresses", async function () {
      const { contract } = await deployHarness(players.deployer);
      const [d0, d1] = players.detectives;
      await expect(contract.createGame([d0.address, d1.address, ethers.ZeroAddress], MODE.Competition)).to.be.reverted;
      await expect(contract.createGame([d0.address, d1.address, d0.address], MODE.Competition)).to.be.reverted;
      await expect(contract.createGame([d1.address, d1.address, d0.address], MODE.Mole)).to.be.reverted;
    });

    it("rejects the contract's own address at any seat (review 001-codex-contract-2)", async function () {
      const { contract, address } = await deployHarness(players.deployer);
      const [d0, d1] = players.detectives;
      for (const seats of [
        [address, d0.address, d1.address],
        [d0.address, address, d1.address],
        [d0.address, d1.address, address],
      ] as [string, string, string][]) {
        for (const mode of [MODE.Competition, MODE.Mole]) {
          await expect(contract.createGame(seats, mode)).to.be.revertedWithCustomError(contract, "InvalidDetectives");
        }
      }
    });

    it("rejects an unknown mode", async function () {
      const { contract } = await deployHarness(players.deployer);
      const addrs = players.detectives.map((d) => d.address) as [string, string, string];
      await expect(contract.createGame(addrs, 2)).to.be.reverted;
    });
  });

  describe("generation state machine", function () {
    it("draws once, seals in order and reaches Active", async function () {
      const { contract } = await deployHarness(players.deployer);
      const addrs = players.detectives.map((d) => d.address) as [string, string, string];
      const id = await contract.createGame.staticCall(addrs, MODE.Competition);
      await contract.createGame(addrs, MODE.Competition);

      await expect(contract.sealClues(id, 0)).to.be.reverted; // not drawn yet
      await expect(contract.drawCase(id)).to.emit(contract, "CaseDrawn").withArgs(id);
      expect(Number(await contract.stateOf(id))).to.equal(STATE.CaseDrawn);
      await expect(contract.drawCase(id)).to.be.reverted; // only once
      await expect(contract.sealClues(id, 1)).to.be.reverted; // out of order

      let step = 0;
      for (; step < MAX_SEAL_STEPS; step++) {
        await expect(contract.sealClues(id, step)).to.emit(contract, "CluesSealed");
        if (step > 0) await expect(contract.sealClues(id, step - 1)).to.be.reverted; // repeated step
        if (Number(await contract.stateOf(id)) === STATE.Active) break;
      }
      expect(Number(await contract.stateOf(id))).to.equal(STATE.Active);
      await expect(contract.sealClues(id, step + 1)).to.be.reverted;
      await expect(contract.drawCase(id)).to.be.reverted;
    });

    it("rejects calls for an unknown game", async function () {
      const { contract } = await deployHarness(players.deployer);
      await expect(contract.drawCase(999)).to.be.reverted;
      await expect(contract.sealClues(999, 0)).to.be.reverted;
    });
  });

  describe("each detective's own clues during play", function () {
    for (const [name, mode] of [
      ["Competition", MODE.Competition],
      ["Mole", MODE.Mole],
    ] as const) {
      it(`${name}: every own clue has exactly two values and the expert's two cards share exactly one`, async function () {
        for (let game = 0; game < 4; game++) {
          const g = await startGame(players, mode);
          for (let seat = 0; seat < 3; seat++) {
            const signer = players.detectives[seat];
            if (signer === undefined) throw new Error("seat");
            const own: number[] = [];
            for (let k = 0; k < 4; k++) {
              const slot = seat * 4 + k;
              const mask = await decryptOwn(await g.contract.clueHandle(g.gameId, slot), g.address, signer);
              expect(mask & ~0b1111, `slot ${slot} uses only 4 bits`).to.equal(0);
              expect(popcount(mask), `slot ${slot} has two values`).to.equal(2);
              expect(Number(await g.contract.slotCategory(slot))).to.be.lessThan(3);
              own.push(mask);
            }
            const [a1, a2] = own;
            if (a1 === undefined || a2 === undefined) throw new Error("expert cards");
            expect(popcount(a1 & a2), "expert cards intersect in exactly one value").to.equal(1);
          }
        }
      });
    }
  });
});
