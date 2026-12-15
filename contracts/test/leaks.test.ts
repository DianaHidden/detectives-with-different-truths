// Leak detection and penalty (research R8; owner decision 2026-12-13 on review 001-codex-contract,
// finding 1). An owner cannot be stopped from passing on access to their own card, so the contract
// detects it on-chain and penalises it. Principle I: no test learns the mole seat or the case before
// the game is Ended; outcomes are checked against the mole seat only after reveal.
import { expect } from "chai";
import { ethers, fhevm } from "hardhat";

import type { CaseAndCluesHarness } from "../types";
import { MODE, STATE, type Players, aclAddress, deployHarness, getPlayers } from "./helpers/game";
import { withSeededRandom } from "./helpers/seeded-random";

const OUTCOME = { None: 0, HonestWin: 1, MoleWin: 2, TechnicalDraw: 3, NoWinner: 4 } as const;
const ACL_ABI = [
  "function allow(bytes32 handle, address account)",
  "function allowForDecryption(bytes32[] handlesList)",
  "function delegateForUserDecryption(address delegate, address contractAddress, uint64 expirationDate)",
];

describe("CaseAndClues: leak detection and penalty (R8)", function () {
  this.timeout(1_800_000);
  let players: Players;
  let contract: CaseAndCluesHarness;
  let address: string;
  let acl: string;

  before(async function () {
    players = await getPlayers();
    ({ contract, address } = await deployHarness(players.deployer));
    acl = await aclAddress(address);
  });

  const addrs = (): [string, string, string] => players.detectives.map((d) => d.address) as [string, string, string];

  async function activeGame(mode: number): Promise<bigint> {
    const id = await contract.createGame.staticCall(addrs(), mode);
    await (await contract.createGame(addrs(), mode)).wait();
    await (await contract.drawCase(id)).wait();
    await (await contract.sealClues(id, 0)).wait();
    return id;
  }

  function aclAs(seat: 0 | 1 | 2): import("ethers").Contract {
    return new ethers.Contract(acl, ACL_ABI, players.detectives[seat]);
  }

  async function publishRoleCard(id: bigint, seat: 0 | 1 | 2): Promise<void> {
    const handle = await contract.roleCardHandle(id, seat);
    await (await aclAs(seat).getFunction("allowForDecryption")([handle])).wait();
  }

  /** After a leak ended a Mole game: reveal, publicly decrypt the mole seat, settle. Returns the seat. */
  async function revealAndSettle(id: bigint): Promise<number> {
    await (await contract.reveal(id)).wait();
    const handle = await contract.moleSeatHandle(id);
    const result = await fhevm.publicDecrypt([handle]);
    await (
      await contract.connect(players.outsider).settleLeak(id, result.abiEncodedClearValues, result.decryptionProof)
    ).wait();
    return Number(result.clearValues[handle as `0x${string}`]);
  }

  it("no leak: detectLeaks is 0 and reportLeak reverts for every seat", async function () {
    for (const mode of [MODE.Competition, MODE.Mole]) {
      const id = await activeGame(mode);
      expect(await contract.detectLeaks(id)).to.equal(0);
      for (const seat of [0, 1, 2]) {
        await expect(contract.connect(players.outsider).reportLeak(id, seat)).to.be.revertedWithCustomError(
          contract,
          "NoLeak",
        );
      }
      await expect(contract.reportLeak(id, 3)).to.be.revertedWithCustomError(contract, "SeatOutOfRange");
    }
  });

  it("Mole: a seat publishes its role card; honest leaker -> the mole wins, mole leaker -> the honest win; reportLeak gas is the same for every mole seat", async function () {
    const outcomes = new Map<number, number>(); // mole seat -> outcome, leaker is always seat 0
    const gas = new Map<number, bigint>();
    await withSeededRandom("leaks-role-card", async () => {
      for (let game = 0; game < 40 && gas.size < 3; game++) {
        const id = await activeGame(MODE.Mole);
        await publishRoleCard(id, 0);
        expect(await contract.detectLeaks(id)).to.equal(1);
        const receipt = await (await contract.connect(players.outsider).reportLeak(id, 0)).wait();
        if (receipt === null) throw new Error("no receipt");
        expect(Number(await contract.stateOf(id))).to.equal(STATE.Ended);
        expect(Number(await contract.outcomeOf(id))).to.equal(OUTCOME.None); // settled only after reveal
        const mole = await revealAndSettle(id);
        outcomes.set(mole, Number(await contract.outcomeOf(id)));
        const seen = gas.get(mole);
        if (seen !== undefined) expect(receipt.gasUsed).to.equal(seen);
        gas.set(mole, receipt.gasUsed);
      }
    });
    expect([...gas.keys()].sort()).to.deep.equal([0, 1, 2]);
    expect(outcomes.get(0)).to.equal(OUTCOME.HonestWin); // the mole published the case
    expect(outcomes.get(1)).to.equal(OUTCOME.MoleWin); // an honest detective published their card
    expect(outcomes.get(2)).to.equal(OUTCOME.MoleWin);
    const values = [...gas.values()];
    expect(values.every((g) => g === values[0])).to.equal(true);
    console.log(`      reportLeak gas by mole seat: ${[0, 1, 2].map((s) => `${s}: ${gas.get(s)}`).join(", ")}`);
  });

  it("Competition: granting a clue to another seat is detected and eliminates that seat; the game goes on", async function () {
    const id = await activeGame(MODE.Competition);
    const clue = await contract.clueHandle(id, 4); // seat 1's first clue
    await (await aclAs(1).getFunction("allow")(clue, players.detectives[2].address)).wait();
    expect(await contract.detectLeaks(id)).to.equal(2);
    await expect(contract.connect(players.outsider).reportLeak(id, 1))
      .to.emit(contract, "SeatEliminated")
      .withArgs(id, 1);
    expect(Number(await contract.stateOf(id))).to.equal(STATE.Active);
    const [, eliminated] = await contract.leaksOf(id);
    expect(eliminated).to.equal(2);
    await expect(contract.reportLeak(id, 1)).to.be.revertedWithCustomError(contract, "NoLeak");
  });

  it("Mole: granting a clue to another seat is detected and ends the game", async function () {
    const id = await activeGame(MODE.Mole);
    const clue = await contract.clueHandle(id, 8); // seat 2's first clue
    await (await aclAs(2).getFunction("allow")(clue, players.detectives[0].address)).wait();
    expect(await contract.detectLeaks(id)).to.equal(4);
    await (await contract.connect(players.outsider).reportLeak(id, 2)).wait();
    expect(Number(await contract.stateOf(id))).to.equal(STATE.Ended);
    const [leakMask] = await contract.leaksOf(id);
    expect(leakMask).to.equal(4);
  });

  it("delegating user decryption to another seat is detected (and stays a leak while it is active)", async function () {
    // A delegation covers every handle of the contract, so it also marks later games: own contract here.
    const shared = { contract, address };
    ({ contract, address } = await deployHarness(players.deployer));
    const id = await activeGame(MODE.Competition);
    const now = (await ethers.provider.getBlock("latest"))?.timestamp ?? 0;
    await (
      await aclAs(2).getFunction("delegateForUserDecryption")(players.detectives[0].address, address, now + 7_200)
    ).wait();
    expect(await contract.detectLeaks(id)).to.equal(4);
    await expect(contract.reportLeak(id, 2)).to.emit(contract, "SeatEliminated").withArgs(id, 2);
    const next = await activeGame(MODE.Competition);
    expect(await contract.detectLeaks(next)).to.equal(4);
    ({ contract, address } = shared);
  });

  it("residual risk: a grant or delegation to an outside address is not detected on-chain", async function () {
    const id = await activeGame(MODE.Competition);
    const clue = await contract.clueHandle(id, 0);
    await (await aclAs(0).getFunction("allow")(clue, players.outsider.address)).wait();
    const now = (await ethers.provider.getBlock("latest"))?.timestamp ?? 0;
    await (
      await aclAs(1).getFunction("delegateForUserDecryption")(players.outsider.address, address, now + 7_200)
    ).wait();
    expect(await contract.detectLeaks(id)).to.equal(0);
  });

  it("Competition: all three seats leak -> the game ends with no winner", async function () {
    const id = await activeGame(MODE.Competition);
    for (const seat of [0, 1, 2] as const) {
      const clue = await contract.clueHandle(id, seat * 4);
      await (await aclAs(seat).getFunction("allowForDecryption")([clue])).wait();
    }
    await (await contract.reportLeak(id, 0)).wait();
    expect(Number(await contract.stateOf(id))).to.equal(STATE.Ended);
    expect(Number(await contract.outcomeOf(id))).to.equal(OUTCOME.NoWinner);
  });

  it("Mole: the mole and an honest seat leak -> technical draw", async function () {
    const id = await activeGame(MODE.Mole);
    for (const seat of [0, 1, 2] as const) await publishRoleCard(id, seat);
    await (await contract.reportLeak(id, 1)).wait();
    const [leakMask] = await contract.leaksOf(id);
    expect(leakMask).to.equal(7);
    await revealAndSettle(id);
    expect(Number(await contract.outcomeOf(id))).to.equal(OUTCOME.TechnicalDraw);
  });

  it("settleLeak: rejects a forged proof, a call before reveal, a game without a leak and a second call", async function () {
    const id = await activeGame(MODE.Mole);
    await publishRoleCard(id, 1);
    await (await contract.reportLeak(id, 1)).wait();
    await expect(contract.settleLeak(id, "0x", "0x")).to.be.revertedWithCustomError(contract, "WrongState");
    await (await contract.reveal(id)).wait();
    const handle = await contract.moleSeatHandle(id);
    const result = await fhevm.publicDecrypt([handle]);
    const clear = BigInt(result.clearValues[handle as `0x${string}`] as bigint);
    const forged = ethers.AbiCoder.defaultAbiCoder().encode(["uint8"], [(clear + 1n) % 3n]);
    await expect(contract.settleLeak(id, forged, result.decryptionProof)).to.be.reverted;
    await (await contract.settleLeak(id, result.abiEncodedClearValues, result.decryptionProof)).wait();
    await expect(
      contract.settleLeak(id, result.abiEncodedClearValues, result.decryptionProof),
    ).to.be.revertedWithCustomError(contract, "WrongState");

    const clean = await activeGame(MODE.Mole);
    await (await contract.endGameForTest(clean)).wait();
    await (await contract.reveal(clean)).wait();
    await expect(contract.settleLeak(clean, "0x", "0x")).to.be.revertedWithCustomError(contract, "WrongState");
  });

  it("reportLeak only while Active; the spec 002 hook applies the same penalty", async function () {
    const id = await activeGame(MODE.Mole);
    await (await contract.endGameForTest(id)).wait();
    await expect(contract.reportLeak(id, 0)).to.be.revertedWithCustomError(contract, "WrongState");

    const hooked = await activeGame(MODE.Mole);
    await (await contract.checkLeaksForTest(hooked)).wait(); // nothing leaked: no change
    expect(Number(await contract.stateOf(hooked))).to.equal(STATE.Active);
    await publishRoleCard(hooked, 2);
    await expect(contract.checkLeaksForTest(hooked)).to.emit(contract, "LeakDetected").withArgs(hooked, 4);
    expect(Number(await contract.stateOf(hooked))).to.equal(STATE.Ended);
  });

  // Limits of the guarantee (docs/privacy-model.md). Known and accepted by the owner (2026-12-13): these
  // tests pin the limits down so that a change in them is noticed. They are not bugs.
  describe("known limits of detection (accepted residual risk, not bugs)", function () {
    it("a seat whose address has code publishes a value derived from its card: not detected", async function () {
      const wallet = await (await ethers.getContractFactory("DerivedLeakWallet")).deploy();
      await wallet.waitForDeployment();
      const walletAddress = await wallet.getAddress();
      const seats = [walletAddress, players.detectives[1].address, players.detectives[2].address] as [
        string,
        string,
        string,
      ];
      const id = await contract.createGame.staticCall(seats, MODE.Mole);
      await (await contract.createGame(seats, MODE.Mole)).wait();
      await (await contract.drawCase(id)).wait();
      await (await contract.sealClues(id, 0)).wait();

      const card = await contract.roleCardHandle(id, 0);
      const receipt = await (await wallet.publishIsHonest(card)).wait();
      if (receipt === null) throw new Error("no receipt");
      const event = receipt.logs
        .map((l) => wallet.interface.parseLog({ topics: [...l.topics], data: l.data }))
        .find((p) => p?.name === "DerivedPublished");
      const derived = String(event?.args.handle);
      const aclView = new ethers.Contract(
        acl,
        ["function isAllowedForDecryption(bytes32) view returns (bool)"],
        ethers.provider,
      );
      // The derived "card == 255" is public (its value is never read here), the card itself is not...
      expect(await aclView.getFunction("isAllowedForDecryption")(derived)).to.equal(true);
      expect(await aclView.getFunction("isAllowedForDecryption")(card)).to.equal(false);
      // ...so the contract sees no leak.
      expect(await contract.detectLeaks(id)).to.equal(0);
      await expect(contract.reportLeak(id, 0)).to.be.revertedWithCustomError(contract, "NoLeak");
    });

    it("a delegation to another seat revoked before the check: not detected", async function () {
      const shared = { contract, address };
      ({ contract, address } = await deployHarness(players.deployer));
      const id = await activeGame(MODE.Competition);
      const now = (await ethers.provider.getBlock("latest"))?.timestamp ?? 0;
      await (
        await aclAs(1).getFunction("delegateForUserDecryption")(players.detectives[0].address, address, now + 7_200)
      ).wait();
      expect(await contract.detectLeaks(id)).to.equal(2);
      const revoke = new ethers.Contract(
        acl,
        ["function revokeDelegationForUserDecryption(address delegate, address contractAddress)"],
        players.detectives[1],
      );
      await (
        await revoke.getFunction("revokeDelegationForUserDecryption")(players.detectives[0].address, address)
      ).wait();
      expect(await contract.detectLeaks(id)).to.equal(0);
      ({ contract, address } = shared);
    });
  });
});
