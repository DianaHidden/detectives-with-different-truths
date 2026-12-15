// T021: gas and HCU of game start in the FHEVM mock, checked against Zama's per-transaction limits
//. Prints public numbers only.
import { expect } from "chai";
import { fhevm } from "hardhat";

import { MODE, type Players, getPlayers, startGame } from "./helpers/game";

const HCU_GLOBAL_LIMIT = 20_000_000;
const HCU_DEPTH_LIMIT = 5_000_000;

describe("CaseAndClues: gas and HCU of game start (T021)", function () {
  this.timeout(600_000);
  let players: Players;

  before(async function () {
    players = await getPlayers();
  });

  for (const [name, mode] of [
    ["Competition", MODE.Competition],
    ["Mole", MODE.Mole],
  ] as const) {
    it(`${name}: every transaction stays within the HCU limits`, async function () {
      const g = await startGame(players, mode);
      const rows = g.receipts.slice(1).map((receipt, i) => {
        const info = fhevm.computeTransactionHCU(receipt);
        return {
          call: i === 0 ? "drawCase" : `sealClues(${i - 1})`,
          gas: receipt.gasUsed,
          hcu: info.globalHCU,
          depth: info.maxHCUDepth,
        };
      });
      console.log(`\n      ${name}`);
      for (const r of rows) console.log(`      | ${r.call} | gas ${r.gas} | HCU ${r.hcu} | depth ${r.depth} |`);
      for (const r of rows) {
        expect(r.hcu, `${r.call} global HCU`).to.be.at.most(HCU_GLOBAL_LIMIT);
        expect(r.depth, `${r.call} HCU depth`).to.be.at.most(HCU_DEPTH_LIMIT);
      }
    });
  }
});
