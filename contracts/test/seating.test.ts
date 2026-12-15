// T008, T009 (spec 002, US1): tables, per-seat single-use invites, reserved ids, delegation checks at
// seating and before the first ACL grant, abandon before Active. Research R5, R6, R13.
import { expect } from "chai";
import type { Contract } from "ethers";
import { ethers } from "hardhat";

import { aclAddress } from "./helpers/game";
import {
  MODE,
  OUTCOME,
  type Players,
  STATE,
  TIMER,
  createTable,
  deployGame,
  getPlayers,
  join,
  latestTime,
  signJoin,
  wait,
} from "./helpers/table";

const ACL_ABI = [
  "function delegateForUserDecryption(address delegate, address contractAddress, uint64 expirationDate)",
  "function revokeDelegationForUserDecryption(address delegate, address contractAddress)",
  "function isAllowedForDecryption(bytes32 handle) view returns (bool)",
];

describe("DetectivesGame: tables and seating (T008)", function () {
  this.timeout(600_000);
  let players: Players;

  before(async function () {
    players = await getPlayers();
  });

  it("createTable validates mode, timer range and N; the creator sits at seat 0; ids are reserved", async function () {
    const game = await deployGame(players.deployer);
    const [d0] = players.detectives;
    const k = [ethers.Wallet.createRandom().address, ethers.Wallet.createRandom().address] as const;
    const c = game.contract.connect(d0);
    await expect(c.createTable(MODE.Mole, 1199, 2, k[0], k[1])).to.be.revertedWithCustomError(c, "BadTimer");
    await expect(c.createTable(MODE.Mole, 1801, 2, k[0], k[1])).to.be.revertedWithCustomError(c, "BadTimer");
    await expect(c.createTable(MODE.Competition, 599, 0, k[0], k[1])).to.be.revertedWithCustomError(c, "BadTimer");
    await expect(c.createTable(MODE.Competition, 1201, 0, k[0], k[1])).to.be.revertedWithCustomError(c, "BadTimer");
    for (const n of [0, 3]) {
      await expect(c.createTable(MODE.Mole, TIMER.Mole, n, k[0], k[1])).to.be.revertedWithCustomError(
        c,
        "BadAccusations",
      );
    }
    await expect(c.createTable(2, TIMER.Mole, 2, k[0], k[1])).to.be.reverted;

    const a = await createTable(game, d0, MODE.Mole, 1200, 1);
    const b = await createTable(game, d0, MODE.Competition, 1200);
    expect(b.tableId).to.equal(a.tableId + 1n);
    const t = await game.contract.tableOf(a.tableId);
    expect(t.creator).to.equal(d0.address);
    expect(Number(t.mode)).to.equal(MODE.Mole);
    expect(Number(t.timerSeconds)).to.equal(1200);
    expect(Number(t.maxAccusations)).to.equal(1);
    expect(Number(t.seatedMask)).to.equal(1);
    expect(t.inviteSigner[1]).to.equal(a.keys[0].address);
    expect(t.inviteSigner[2]).to.equal(a.keys[1].address);
    expect(Number(await game.contract.stateOf(a.tableId))).to.equal(STATE.None);
  });

  it("invite signers must be non-zero and distinct", async function () {
    const game = await deployGame(players.deployer);
    const c = game.contract.connect(players.detectives[0]);
    const k = ethers.Wallet.createRandom().address;
    await expect(c.createTable(MODE.Mole, TIMER.Mole, 2, k, k)).to.be.revertedWithCustomError(c, "BadInvite");
    await expect(c.createTable(MODE.Mole, TIMER.Mole, 2, ethers.ZeroAddress, k)).to.be.revertedWithCustomError(
      c,
      "BadInvite",
    );
  });

  it("joinTable seats exactly msg.sender at the signed seat; wrong seat, player, table, contract or version fail", async function () {
    const game = await deployGame(players.deployer);
    const [d0, d1, d2] = players.detectives;
    const { tableId, keys } = await createTable(game, d0, MODE.Mole, TIMER.Mole);
    const other = await createTable(game, d0, MODE.Mole, TIMER.Mole);
    const second = await deployGame(players.deployer);

    const sig = await signJoin(keys[0], game.address, tableId, 1, 0, d1.address);
    // Another address replaying the signature (front-run or copy from the mempool).
    await expect(game.contract.connect(d2).joinTable(tableId, 1, sig)).to.be.revertedWithCustomError(
      game.contract,
      "BadInvite",
    );
    // Same signature for the other seat, another table, another contract.
    await expect(game.contract.connect(d1).joinTable(tableId, 2, sig)).to.be.revertedWithCustomError(
      game.contract,
      "BadInvite",
    );
    await expect(game.contract.connect(d1).joinTable(other.tableId, 1, sig)).to.be.revertedWithCustomError(
      game.contract,
      "BadInvite",
    );
    const foreign = await signJoin(keys[0], second.address, tableId, 1, 0, d1.address);
    await expect(game.contract.connect(d1).joinTable(tableId, 1, foreign)).to.be.revertedWithCustomError(
      game.contract,
      "BadInvite",
    );
    // Seat 2's key cannot fill seat 1.
    const crossed = await signJoin(keys[1], game.address, tableId, 1, 0, d1.address);
    await expect(game.contract.connect(d1).joinTable(tableId, 1, crossed)).to.be.revertedWithCustomError(
      game.contract,
      "BadInvite",
    );
    await expect(game.contract.connect(d1).joinTable(tableId, 1, sig))
      .to.emit(game.contract, "PlayerJoined")
      .withArgs(tableId, 1, d1.address);
    // Single use: the seat is taken.
    const again = await signJoin(keys[0], game.address, tableId, 1, 0, d2.address);
    await expect(game.contract.connect(d2).joinTable(tableId, 1, again)).to.be.revertedWithCustomError(
      game.contract,
      "BadInvite",
    );
  });

  it("rejects seats outside 1..2, duplicates, the zero address and the contract address; the table fills once", async function () {
    const game = await deployGame(players.deployer);
    const [d0, d1, d2] = players.detectives;
    const { tableId, keys } = await createTable(game, d0, MODE.Competition, TIMER.Competition);
    for (const seat of [0, 3]) {
      const s = await signJoin(keys[0], game.address, tableId, seat, 0, d1.address);
      await expect(game.contract.connect(d1).joinTable(tableId, seat, s)).to.be.reverted;
    }
    // The creator cannot take another seat.
    const dup = await signJoin(keys[0], game.address, tableId, 1, 0, d0.address);
    await expect(game.contract.connect(d0).joinTable(tableId, 1, dup)).to.be.reverted;
    await join(game, tableId, 1, keys[0], d1);
    const dup2 = await signJoin(keys[1], game.address, tableId, 2, 0, d1.address);
    await expect(game.contract.connect(d1).joinTable(tableId, 2, dup2)).to.be.reverted;
    await join(game, tableId, 2, keys[1], d2);
    expect(Number(await game.contract.stateOf(tableId))).to.equal(STATE.Drawing);
    expect(await game.contract.detectivesOf(tableId)).to.deep.equal([d0.address, d1.address, d2.address]);
    // A full table accepts nobody.
    const late = await signJoin(keys[1], game.address, tableId, 2, 0, players.outsider.address);
    await expect(game.contract.connect(players.outsider).joinTable(tableId, 2, late)).to.be.reverted;
  });

  it("reissueInvite: creator only, seat free only; the old key and signer can never come back; both orders of join and reissue", async function () {
    const game = await deployGame(players.deployer);
    const [d0, d1, d2] = players.detectives;
    const { tableId, keys } = await createTable(game, d0, MODE.Mole, TIMER.Mole);
    const fresh = ethers.Wallet.createRandom();
    await expect(game.contract.connect(d1).reissueInvite(tableId, 1, fresh.address)).to.be.revertedWithCustomError(
      game.contract,
      "BadInvite",
    );
    // Signed before the reissue, used after it: fails.
    const oldSig = await signJoin(keys[0], game.address, tableId, 1, 0, d1.address);
    await expect(game.contract.connect(d0).reissueInvite(tableId, 1, fresh.address))
      .to.emit(game.contract, "InviteReissued")
      .withArgs(tableId, 1, 1);
    await expect(game.contract.connect(d1).joinTable(tableId, 1, oldSig)).to.be.revertedWithCustomError(
      game.contract,
      "BadInvite",
    );
    // The revoked key or the other seat's key cannot be set again.
    for (const reused of [keys[0].address, keys[1].address, ethers.ZeroAddress]) {
      await expect(game.contract.connect(d0).reissueInvite(tableId, 1, reused)).to.be.revertedWithCustomError(
        game.contract,
        "BadInvite",
      );
    }
    await join(game, tableId, 1, fresh, d1, 1);
    // Seat 1 is taken: no reissue for it any more; seat 2 still can.
    await expect(
      game.contract.connect(d0).reissueInvite(tableId, 1, ethers.Wallet.createRandom().address),
    ).to.be.revertedWithCustomError(game.contract, "BadInvite");
    await join(game, tableId, 2, keys[1], d2);
  });

  it("two tables in different modes filled in reverse order keep their own players, timers and ACL", async function () {
    const game = await deployGame(players.deployer);
    const [d0, d1, d2] = players.detectives;
    const first = await createTable(game, d0, MODE.Mole, 1300, 1);
    const second = await createTable(game, d1, MODE.Competition, 700);
    await join(game, second.tableId, 1, second.keys[0], d2);
    await join(game, second.tableId, 2, second.keys[1], d0);
    await join(game, first.tableId, 1, first.keys[0], d2);
    await join(game, first.tableId, 2, first.keys[1], d1);
    expect(await game.contract.detectivesOf(second.tableId)).to.deep.equal([d1.address, d2.address, d0.address]);
    expect(await game.contract.detectivesOf(first.tableId)).to.deep.equal([d0.address, d2.address, d1.address]);
    expect(Number(await game.contract.modeOf(first.tableId))).to.equal(MODE.Mole);
    expect(Number(await game.contract.modeOf(second.tableId))).to.equal(MODE.Competition);
    for (const [id, timer] of [
      [second.tableId, 700],
      [first.tableId, 1300],
    ] as const) {
      await wait(game.contract.drawCase(id));
      await wait(game.contract.sealClues(id, 0));
      const [activeAt, deadline] = await game.contract.timingOf(id);
      expect(Number(deadline - activeAt)).to.equal(timer);
      expect(Number(await game.contract.stateOf(id))).to.equal(STATE.Active);
    }
    // Clue 4 of the first table belongs to its seat 1 (d2).
    const clue = await game.contract.clueHandle(first.tableId, 4);
    const acl = new ethers.Contract(
      await aclAddress(game.address),
      ["function isAllowed(bytes32,address) view returns (bool)"],
      ethers.provider,
    );
    expect(await acl.getFunction("isAllowed")(clue, d2.address)).to.equal(true);
    expect(await acl.getFunction("isAllowed")(clue, d1.address)).to.equal(false);
  });
});

describe("DetectivesGame: delegation checks and abandon (T009)", function () {
  this.timeout(600_000);
  let players: Players;

  before(async function () {
    players = await getPlayers();
  });

  async function aclAs(game: { address: string }, who: Players["detectives"][number]): Promise<Contract> {
    return new ethers.Contract(await aclAddress(game.address), ACL_ABI, who);
  }

  it("joinTable reverts on an active delegation joiner -> seated or seated -> joiner; expired or revoked ones pass", async function () {
    const game = await deployGame(players.deployer);
    const [d0, d1, d2] = players.detectives;
    const { tableId, keys } = await createTable(game, d0, MODE.Mole, TIMER.Mole);

    // Joiner d1 -> seated d0.
    const now = await latestTime();
    await wait((await aclAs(game, d1)).getFunction("delegateForUserDecryption")(d0.address, game.address, now + 7_200));
    const sig = await signJoin(keys[0], game.address, tableId, 1, 0, d1.address);
    await expect(game.contract.connect(d1).joinTable(tableId, 1, sig)).to.be.revertedWithCustomError(
      game.contract,
      "ActiveDelegation",
    );
    await wait((await aclAs(game, d1)).getFunction("revokeDelegationForUserDecryption")(d0.address, game.address));
    await wait(game.contract.connect(d1).joinTable(tableId, 1, sig));

    // Seated d0 -> joiner d2.
    const now2 = await latestTime();
    await wait(
      (await aclAs(game, d0)).getFunction("delegateForUserDecryption")(d2.address, game.address, now2 + 7_200),
    );
    const sig2 = await signJoin(keys[1], game.address, tableId, 2, 0, d2.address);
    await expect(game.contract.connect(d2).joinTable(tableId, 2, sig2)).to.be.revertedWithCustomError(
      game.contract,
      "ActiveDelegation",
    );
    // Let it expire.
    await ethers.provider.send("evm_increaseTime", [7_300]);
    await ethers.provider.send("evm_mine", []);
    await wait(game.contract.connect(d2).joinTable(tableId, 2, sig2));
    expect(Number(await game.contract.stateOf(tableId))).to.equal(STATE.Drawing);
  });

  it("a delegation between seated players, or made after the last join, blocks sealClues until revoked", async function () {
    const game = await deployGame(players.deployer);
    const [d0, d1, d2] = players.detectives;
    const { tableId, keys } = await createTable(game, d0, MODE.Competition, TIMER.Competition);
    await join(game, tableId, 1, keys[0], d1);
    // Between two already seated players, before the third joins.
    const now = await latestTime();
    await wait((await aclAs(game, d0)).getFunction("delegateForUserDecryption")(d1.address, game.address, now + 7_200));
    await join(game, tableId, 2, keys[1], d2);
    await wait(game.contract.drawCase(tableId));
    await expect(game.contract.sealClues(tableId, 0)).to.be.revertedWithCustomError(game.contract, "ActiveDelegation");
    await wait((await aclAs(game, d0)).getFunction("revokeDelegationForUserDecryption")(d1.address, game.address));
    // After the last join: d2 -> d1.
    const now2 = await latestTime();
    await wait(
      (await aclAs(game, d2)).getFunction("delegateForUserDecryption")(d1.address, game.address, now2 + 7_200),
    );
    await expect(game.contract.sealClues(tableId, 0)).to.be.revertedWithCustomError(game.contract, "ActiveDelegation");
    await wait((await aclAs(game, d2)).getFunction("revokeDelegationForUserDecryption")(d1.address, game.address));
    await wait(game.contract.sealClues(tableId, 0));
    expect(Number(await game.contract.stateOf(tableId))).to.equal(STATE.Active);
  });

  it("abandonTable before Active: Abandoned, never revealed, nothing public; only seated players; not after Active", async function () {
    const game = await deployGame(players.deployer);
    const [d0, d1, d2] = players.detectives;
    const { tableId, keys } = await createTable(game, d0, MODE.Mole, TIMER.Mole);
    await expect(game.contract.connect(players.outsider).abandonTable(tableId)).to.be.revertedWithCustomError(
      game.contract,
      "NotSeated",
    );
    // A table that never filled can be abandoned by its creator.
    const lonely = await createTable(game, d0, MODE.Competition, TIMER.Competition);
    await expect(game.contract.connect(d0).abandonTable(lonely.tableId))
      .to.emit(game.contract, "TableAbandoned")
      .withArgs(lonely.tableId, 0);
    const late = await signJoin(lonely.keys[0], game.address, lonely.tableId, 1, 0, d1.address);
    await expect(game.contract.connect(d1).joinTable(lonely.tableId, 1, late)).to.be.reverted;

    await join(game, tableId, 1, keys[0], d1);
    await join(game, tableId, 2, keys[1], d2);
    await wait(game.contract.drawCase(tableId));
    await wait(game.contract.connect(d2).abandonTable(tableId));
    expect(Number(await game.contract.stateOf(tableId))).to.equal(STATE.Ended);
    expect(Number(await game.contract.outcomeOf(tableId))).to.equal(OUTCOME.Abandoned);
    await ethers.provider.send("hardhat_mine", [ethers.toQuantity(200)]);
    await expect(game.contract.reveal(tableId)).to.be.revertedWithCustomError(game.contract, "NotFinal");
    const acl = new ethers.Contract(await aclAddress(game.address), ACL_ABI, ethers.provider);
    const [s, t, r] = await game.contract.caseHandles(tableId);
    for (const h of [
      s,
      t,
      r,
      await game.contract.falseSlotHandle(tableId),
      await game.contract.moleSeatHandle(tableId),
    ]) {
      expect(await acl.getFunction("isAllowedForDecryption")(h)).to.equal(false);
    }

    const active = await createTable(game, d0, MODE.Competition, TIMER.Competition);
    await join(game, active.tableId, 1, active.keys[0], d1);
    await join(game, active.tableId, 2, active.keys[1], d2);
    await wait(game.contract.drawCase(active.tableId));
    await wait(game.contract.sealClues(active.tableId, 0));
    await expect(game.contract.connect(d0).abandonTable(active.tableId)).to.be.revertedWithCustomError(
      game.contract,
      "WrongState",
    );
  });
});
