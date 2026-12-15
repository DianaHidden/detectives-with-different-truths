// T023 (spec 001, US3): the case values and the false slot are uniform. Mock mode with a fixed seed
// (helpers/seeded-random.ts: the mock draws FHE.rand* from ethers.randomBytes, which the helper seeds;
// review 001-codex-contract, finding 7), so a run is reproducible. On Sepolia the real source is Zama's
// on-chain randomness. Values are read only after Ended and reveal (principle I).
// The mole seat's uniformity is checked in roles.test.ts (T026).
import { FhevmType } from "@fhevm/hardhat-plugin";
import { expect } from "chai";
import { fhevm } from "hardhat";

import type { CaseAndCluesHarness } from "../types";
import { MODE, type Players, deployHarness, getPlayers } from "./helpers/game";
import { withSeededRandom } from "./helpers/seeded-random";

const GAMES = 1_200;
// Chi-square critical values for p = 0.001.
const CRITICAL = { df3: 16.266, df11: 31.264 } as const;

function chiSquare(counts: readonly number[], total: number): number {
  const expected = total / counts.length;
  return counts.reduce((sum, c) => sum + (c - expected) ** 2 / expected, 0);
}

async function publicValue(handle: string): Promise<number> {
  return Number(await fhevm.publicDecryptEuint(FhevmType.euint8, handle));
}

describe("CaseAndClues: uniformity of the case and the false slot (T023)", function () {
  this.timeout(3_600_000);
  let players: Players;

  before(async function () {
    players = await getPlayers();
  });

  /** Plays n Competition games to the reveal; returns [suspect, tool, room, falseSlot] per game. */
  async function drawGames(contract: CaseAndCluesHarness, n: number): Promise<number[][]> {
    const addrs = players.detectives.map((d) => d.address) as [string, string, string];
    const out: number[][] = [];
    for (let game = 0; game < n; game++) {
      const id = await contract.createGame.staticCall(addrs, MODE.Competition);
      await contract.createGame(addrs, MODE.Competition);
      await contract.drawCase(id);
      await contract.sealClues(id, 0);
      await contract.endGameForTest(id);
      await contract.reveal(id);
      const [hs, ht, hr] = await contract.caseHandles(id);
      out.push([
        await publicValue(hs),
        await publicValue(ht),
        await publicValue(hr),
        await publicValue(await contract.falseSlotHandle(id)),
      ]);
    }
    return out;
  }

  it("a fixed seed reproduces the same draws; another seed gives other draws", async function () {
    const { contract } = await deployHarness(players.deployer);
    // Warm-up outside the seed: one-time lazy initialisation in the mock (first public decryption)
    // draws random bytes; it must not land inside one of the compared runs.
    await drawGames(contract, 1);
    const a = await withSeededRandom("T023-reproducibility", () => drawGames(contract, 20));
    const b = await withSeededRandom("T023-reproducibility", () => drawGames(contract, 20));
    const c = await withSeededRandom("T023-another-seed", () => drawGames(contract, 20));
    expect(b).to.deep.equal(a);
    expect(c).to.not.deep.equal(a);
  });

  it(`${GAMES} games: each case category and the false slot pass a chi-square test at p = 0.001`, async function () {
    const { contract } = await deployHarness(players.deployer);
    const categories = [new Array<number>(4).fill(0), new Array<number>(4).fill(0), new Array<number>(4).fill(0)];
    const falseSlots = new Array<number>(12).fill(0);
    const games = await withSeededRandom("T023-uniformity", () => drawGames(contract, GAMES));
    for (const [s, t, r, f] of games) {
      [s, t, r].forEach((v, k) => {
        const row = categories[k];
        if (v === undefined || row === undefined || row[v] === undefined) throw new Error(`value ${v} out of range`);
        row[v] += 1;
      });
      if (f === undefined || falseSlots[f] === undefined) throw new Error(`false slot ${f} out of range`);
      falseSlots[f] += 1;
    }

    const names = ["suspect", "tool", "room"];
    categories.forEach((counts, k) => {
      const x2 = chiSquare(counts, GAMES);
      console.log(`      ${names[k]}: ${counts.join(" / ")}  chi2 = ${x2.toFixed(2)}`);
      expect(x2, `${names[k]} chi-square`).to.be.lessThan(CRITICAL.df3);
    });
    const x2f = chiSquare(falseSlots, GAMES);
    console.log(`      false slot: ${falseSlots.join(" / ")}  chi2 = ${x2f.toFixed(2)}`);
    expect(x2f, "false slot chi-square").to.be.lessThan(CRITICAL.df11);
  });
});
