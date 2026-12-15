// T015 (spec 002, US2): gas, HCU and the ACL event sequence of round operations do not depend on the
// mole seat or on the submitted value (triple, pass, right, wrong, out of range). Research R9. Values
// that are public (number of submissions, the applied result) may change the cost; secrets may not.
import { expect } from "chai";
import { ethers, fhevm } from "hardhat";

import type { DetectivesGameHarness } from "../types";
import { aclAddress, aclGrants } from "./helpers/game";
import {
  MODE,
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

const HCU_GLOBAL_LIMIT = 20_000_000;
const HCU_DEPTH_LIMIT = 5_000_000;
const GAS_CAP = 16_777_216n;

interface Cost {
  readonly gas: bigint;
  readonly hcu: number;
  readonly depth: number;
  readonly acl: string;
}

describe("DetectivesGame: round costs independent of secrets (T015)", function () {
  this.timeout(1_800_000);
  let players: Players;
  let h: Deployed<DetectivesGameHarness>;
  let acl: string;

  before(async function () {
    players = await getPlayers();
    h = await deployHarness(players.deployer);
    acl = await aclAddress(h.address);
  });

  /**
   * Execution gas: gasUsed minus the base 21,000 and the calldata cost (16 per non-zero byte, 4 per zero
   * byte). Input proofs and ciphertexts are random bytes, so raw gasUsed varies for reasons unrelated to
   * any secret; the execution cost must not vary.
   */
  async function cost(receipt: import("ethers").ContractTransactionReceipt): Promise<Cost> {
    const tx = await ethers.provider.getTransaction(receipt.hash);
    if (tx === null) throw new Error("no tx");
    const bytes = ethers.getBytes(tx.data);
    const calldata = bytes.reduce((sum, b) => sum + (b === 0 ? 4n : 16n), 0n);
    const info = fhevm.computeTransactionHCU(receipt);
    expect(info.globalHCU).to.be.lessThan(HCU_GLOBAL_LIMIT);
    expect(info.maxHCUDepth).to.be.lessThan(HCU_DEPTH_LIMIT);
    expect(receipt.gasUsed < GAS_CAP).to.equal(true);
    const shape = aclGrants([receipt], acl)
      .map((g) => (g.account.toLowerCase() === h.address.toLowerCase() ? "contract" : "player"))
      .join(",");
    return { gas: receipt.gasUsed - 21_000n - calldata, hcu: info.globalHCU, depth: info.maxHCUDepth, acl: shape };
  }

  async function game(moleSeat: number): Promise<bigint> {
    const { gameId } = await startTable(h, players, MODE.Mole, {
      timer: 100_000,
      madeUpCase: { suspect: 2, tool: 1, room: 0, moleSeat },
    });
    return gameId;
  }

  async function submit(gameId: bigint, round: number, seat: 0 | 1 | 2, value: number): Promise<Cost> {
    const signer = players.detectives[seat];
    const enc = await encrypt8(h.address, signer, value);
    return cost(await wait(h.contract.connect(signer).submit(gameId, round, enc.handle, enc.proof)));
  }

  function allEqual(costs: readonly Cost[], what: string): void {
    const first = costs[0];
    if (first === undefined) throw new Error("no costs");
    for (const c of costs) expect(c, what).to.deep.equal(first);
  }

  it("submit costs the same for a right triple, a wrong one, a pass and an out-of-range value, for every mole seat", async function () {
    const right = caseCode(2, 1, 0);
    const costs: Cost[] = [];
    for (const moleSeat of [0, 1, 2]) {
      for (const value of [right, caseCode(0, 0, 0), 200, 64]) {
        const gameId = await game(moleSeat);
        await wait(h.contract.connect(players.detectives[0]).openRound(gameId));
        costs.push(await submit(gameId, 1, 1, value));
      }
    }
    allEqual(costs, "submit");
  });

  it("closeRound, proveRound and annulRound cost the same for every mole seat and for right versus wrong triples with the same public result", async function () {
    const close: Cost[] = [];
    const prove: Cost[] = [];
    const annul: Cost[] = [];
    for (const moleSeat of [0, 1, 2]) {
      for (const [a, b] of [
        [caseCode(0, 0, 0), caseCode(0, 0, 0)],
        [caseCode(3, 3, 3), caseCode(3, 3, 3)],
      ] as const) {
        const gameId = await game(moleSeat);
        await wait(h.contract.connect(players.detectives[0]).openRound(gameId));
        await submit(gameId, 1, 0, a);
        await submit(gameId, 1, 2, b);
        const [, , closesAt] = await h.contract.roundOf(gameId, 1);
        await setNextTime(Number(closesAt));
        close.push(await cost(await wait(h.contract.closeRound(gameId, 1))));
        const p = await publicProof(await h.contract.roundResultHandle(gameId, 1));
        prove.push(await cost(await wait(h.contract.proveRound(gameId, 1, p.abi, p.proof))));

        const other = await game(moleSeat);
        await wait(h.contract.connect(players.detectives[0]).openRound(other));
        await submit(other, 1, 0, a);
        await submit(other, 1, 1, b);
        const [, , c2] = await h.contract.roundOf(other, 1);
        await setNextTime(Number(c2));
        await wait(h.contract.closeRound(other, 1));
        await setNextTime(Number(c2) + 600);
        annul.push(await cost(await wait(h.contract.annulRound(other, 1))));
      }
    }
    allEqual(close, "closeRound");
    allEqual(prove, "proveRound (result 2)");
    allEqual(annul, "annulRound");
  });
});
