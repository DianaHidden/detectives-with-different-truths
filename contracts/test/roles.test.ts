// T026 (spec 001, US4): Mole-mode role cards. One same-shape card per seat; only the mole's card holds
// the case code; nothing on-chain (ACL events, gas, HCU) depends on who the mole is.
// Principle I: role cards and the mole seat are decrypted only after Ended (a fixture that decrypted all
// three cards during play would learn the case). During play only failed decryption attempts are made.
import { FhevmType } from "@fhevm/hardhat-plugin";
import type { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { expect } from "chai";
import { ethers, fhevm } from "hardhat";

import type { CaseAndCluesHarness } from "../types";
import { MODE, type Players, aclAddress, aclGrants, decryptOwn, deployHarness, getPlayers } from "./helpers/game";
import { withSeededRandom } from "./helpers/seeded-random";

const HONEST = 255;
const UNIFORMITY_GAMES = 1_200;
const CRITICAL = { df2: 13.816, df4: 18.467 } as const; // chi-square, p = 0.001
const ACL_VIEW = ["function isAllowed(bytes32 handle, address account) view returns (bool)"];

interface Played {
  readonly id: bigint;
  readonly receipts: {
    readonly draw: import("ethers").TransactionReceipt;
    readonly seal: import("ethers").TransactionReceipt;
  };
}

async function wait(
  sent: Promise<import("ethers").ContractTransactionResponse>,
): Promise<import("ethers").TransactionReceipt> {
  const receipt = await (await sent).wait();
  if (receipt === null) throw new Error("no receipt");
  return receipt;
}

async function play(contract: CaseAndCluesHarness, players: Players, mode: number): Promise<Played> {
  const addrs = players.detectives.map((d) => d.address) as [string, string, string];
  const id = await contract.createGame.staticCall(addrs, mode);
  await wait(contract.createGame(addrs, mode));
  const draw = await wait(contract.drawCase(id));
  const seal = await wait(contract.sealClues(id, 0));
  return { id, receipts: { draw, seal } };
}

async function publicValue(handle: string): Promise<number> {
  return Number(await fhevm.publicDecryptEuint(FhevmType.euint8, handle));
}

async function failsToDecrypt(handle: string, address: string, who: HardhatEthersSigner): Promise<boolean> {
  try {
    await decryptOwn(handle, address, who);
    return false;
  } catch {
    return true;
  }
}

/** ACL grant shape of a transaction: who (contract / seat n / other) gets the k-th distinct handle. */
function grantShape(
  receipt: import("ethers").TransactionReceipt,
  acl: string,
  contract: string,
  seats: readonly string[],
): string[] {
  const order = new Map<string, number>();
  return aclGrants([receipt], acl).map((g) => {
    if (!order.has(g.handle)) order.set(g.handle, order.size);
    const account = g.account.toLowerCase();
    const who =
      account === contract.toLowerCase() ? "contract" : `seat${seats.findIndex((s) => s.toLowerCase() === account)}`;
    return `${who}:${order.get(g.handle)}`;
  });
}

describe("CaseAndClues: Mole role cards (T026)", function () {
  this.timeout(3_600_000);
  let players: Players;

  before(async function () {
    players = await getPlayers();
  });

  it("Competition games have no role cards and no mole seat", async function () {
    const { contract } = await deployHarness(players.deployer);
    const { id } = await play(contract, players, MODE.Competition);
    for (let seat = 0; seat < 3; seat++) expect(await contract.roleCardHandle(id, seat)).to.equal(ethers.ZeroHash);
    expect(await contract.moleSeatHandle(id)).to.equal(ethers.ZeroHash);
  });

  it("each seat's card is owner-only; after Ended the mole's card is the case code, the others 255; nothing depends on the mole seat", async function () {
    const { contract } = await deployHarness(players.deployer);
    const address = await contract.getAddress();
    const acl = await aclAddress(address);
    const aclView = new ethers.Contract(acl, ACL_VIEW, players.deployer);
    const seats = players.detectives.map((d) => d.address);
    const everyone = [...players.detectives, players.outsider, players.deployer];

    await play(contract, players, MODE.Mole); // warm-up: first use of fresh storage costs more gas

    const bySeat = new Map<
      number,
      { gas: [bigint, bigint]; hcu: [number, number]; depth: [number, number]; shape: string }
    >();
    for (let game = 0; game < 60 && bySeat.size < 3; game++) {
      const { id, receipts } = await play(contract, players, MODE.Mole);

      // During play: each card is allowed to its owner (and the contract) only; nobody else decrypts it.
      for (let seat = 0; seat < 3; seat++) {
        const card = await contract.roleCardHandle(id, seat);
        expect(card, `seat ${seat} has a role card`).to.not.equal(ethers.ZeroHash);
        expect(await aclView.getFunction("isAllowed")(card, address)).to.equal(true);
        for (const who of everyone) {
          const isOwner = who.address === seats[seat];
          expect(await aclView.getFunction("isAllowed")(card, who.address), `card ${seat} for ${who.address}`).to.equal(
            isOwner,
          );
          if (!isOwner) expect(await failsToDecrypt(card, address, who)).to.equal(true);
        }
      }
      const moleHandle = await contract.moleSeatHandle(id);
      for (const who of everyone)
        expect(await aclView.getFunction("isAllowed")(moleHandle, who.address)).to.equal(false);

      // After Ended: the mole seat becomes public; each owner reads their own card.
      await contract.endGameForTest(id);
      await contract.reveal(id);
      const mole = await publicValue(moleHandle);
      expect(mole).to.be.within(0, 2);
      const [hs, ht, hr] = await contract.caseHandles(id);
      const caseCode = (await publicValue(hs)) * 16 + (await publicValue(ht)) * 4 + (await publicValue(hr));
      for (let seat = 0; seat < 3; seat++) {
        const owner = players.detectives[seat];
        if (owner === undefined) throw new Error("seat");
        const value = await decryptOwn(await contract.roleCardHandle(id, seat), address, owner);
        expect(value, `seat ${seat} card`).to.equal(seat === mole ? caseCode : HONEST);
      }

      // Public traces must not depend on the mole seat.
      const shape = JSON.stringify([
        grantShape(receipts.draw, acl, address, seats),
        grantShape(receipts.seal, acl, address, seats),
      ]);
      const draw = fhevm.computeTransactionHCU(receipts.draw);
      const seal = fhevm.computeTransactionHCU(receipts.seal);
      const trace = {
        gas: [receipts.draw.gasUsed, receipts.seal.gasUsed] as [bigint, bigint],
        hcu: [draw.globalHCU, seal.globalHCU] as [number, number],
        depth: [draw.maxHCUDepth, seal.maxHCUDepth] as [number, number],
        shape,
      };
      if (!bySeat.has(mole)) bySeat.set(mole, trace);
    }
    expect(bySeat.size, "all three mole seats occurred").to.equal(3);
    const traces = [...bySeat.values()];
    const first = traces[0];
    if (first === undefined) throw new Error("traces");
    for (const t of traces) {
      expect(t.gas, "gas of drawCase and sealClues").to.deep.equal(first.gas);
      expect(t.hcu, "HCU of drawCase and sealClues").to.deep.equal(first.hcu);
      expect(t.depth, "HCU depth of drawCase and sealClues").to.deep.equal(first.depth);
      expect(t.shape, "ACL grant sequence").to.equal(first.shape);
    }
  });

  it(`${UNIFORMITY_GAMES} Mole games: the mole seat is uniform and independent of the false-slot owner (p = 0.001)`, async function () {
    const { contract } = await deployHarness(players.deployer);
    const seatCounts = [0, 0, 0];
    const joint = [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ];
    // Fixed seed (review finding 7): the same run reproduces the same draws.
    await withSeededRandom("T026-mole-seat-uniformity", async () => {
      for (let game = 0; game < UNIFORMITY_GAMES; game++) {
        const { id } = await play(contract, players, MODE.Mole);
        await contract.endGameForTest(id);
        await contract.reveal(id);
        const mole = await publicValue(await contract.moleSeatHandle(id));
        const falseOwner = Math.floor((await publicValue(await contract.falseSlotHandle(id))) / 4);
        const row = joint[mole];
        if (row === undefined || row[falseOwner] === undefined || seatCounts[mole] === undefined)
          throw new Error("range");
        seatCounts[mole] += 1;
        row[falseOwner] += 1;
      }
    });
    const expectedSeat = UNIFORMITY_GAMES / 3;
    const x2seat = seatCounts.reduce((s, c) => s + (c - expectedSeat) ** 2 / expectedSeat, 0);
    const colTotals = [0, 1, 2].map((j) => joint.reduce((s, r) => s + (r[j] ?? 0), 0));
    let x2joint = 0;
    joint.forEach((r, i) =>
      r.forEach((c, j) => {
        const e = ((seatCounts[i] ?? 0) * (colTotals[j] ?? 0)) / UNIFORMITY_GAMES;
        x2joint += (c - e) ** 2 / e;
      }),
    );
    console.log(
      `      mole seat: ${seatCounts.join(" / ")}  chi2 = ${x2seat.toFixed(2)}; independence chi2 = ${x2joint.toFixed(2)}`,
    );
    expect(x2seat).to.be.lessThan(CRITICAL.df2);
    expect(x2joint).to.be.lessThan(CRITICAL.df4);
  });
});
