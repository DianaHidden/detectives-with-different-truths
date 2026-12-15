// T013 (spec 002, US2): every RT case of the design research against the
// contract (DetectivesGameHarness), with the same data as the reference machine (reference.test.ts).
import { expect } from "chai";
import { ethers } from "hardhat";

import type { DetectivesGameHarness } from "../../types";
import { type Deployed, type Players, deployHarness, getPlayers } from "../helpers/table";
import { runOnContract } from "./contract-runner";
import { CASES } from "./transitions.cases";
import { DEFAULT_CONFIG, type RoundConfig } from "./types";

describe("Round state transitions against the contract (T013)", function () {
  this.timeout(3_600_000);
  let h: Deployed<DetectivesGameHarness>;
  let game1: Players;
  let game2: Players;
  let executed = 0;

  before(async function () {
    game1 = await getPlayers();
    const s = await ethers.getSigners();
    const [a, b, c] = [s[5], s[6], s[7]];
    if (a === undefined || b === undefined || c === undefined) throw new Error("eight signers expected");
    game2 = { deployer: game1.deployer, detectives: [a, b, c], outsider: game1.outsider };
    h = await deployHarness(game1.deployer);
  });

  for (const c of CASES) {
    it(`${c.id}: ${c.title}`, async function () {
      const config: RoundConfig = { ...DEFAULT_CONFIG, ...c.config };
      for (const [i, run] of c.runs.entries()) {
        await runOnContract(
          h,
          { game1, game2 },
          config,
          run,
          `${c.id}${run.name === undefined ? "" : ` (${run.name})`} run ${i}`,
        );
        executed++;
      }
    });
  }

  it("every case id has exactly one test and all 110 runs executed", function () {
    expect(new Set(CASES.map((c) => c.id)).size).to.equal(88);
    expect(executed).to.equal(110);
  });
});
