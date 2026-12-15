// T022 (spec 001, US3): nothing secret is decryptable before Ended; after Ended and reveal exactly the
// case and the false slot become public (the mole seat is checked in roles.test.ts, T026). No secret is
// decrypted before Ended (principle I).
import { FhevmType } from "@fhevm/hardhat-plugin";
import { expect } from "chai";
import { ethers, fhevm } from "hardhat";

import {
  MODE,
  STATE,
  type Players,
  type StartedGame,
  aclAddress,
  decryptOwn,
  deployHarness,
  getPlayers,
  startGame,
} from "./helpers/game";

const ACL_ABI = [
  "function isAllowedForDecryption(bytes32 handle) view returns (bool)",
  "event AllowedForDecryption(address indexed caller, bytes32[] handlesList)",
];

async function publicValue(handle: string): Promise<number> {
  return Number(await fhevm.publicDecryptEuint(FhevmType.euint8, handle));
}

async function secretHandles(g: StartedGame): Promise<string[]> {
  const [hs, ht, hr] = await g.contract.caseHandles(g.gameId);
  return [hs, ht, hr, await g.contract.falseSlotHandle(g.gameId)];
}

describe("CaseAndClues: reveal (T022)", function () {
  this.timeout(600_000);
  let players: Players;

  before(async function () {
    players = await getPlayers();
  });

  it("reveal and endGameForTest revert in the wrong state; reveal works once", async function () {
    const { contract } = await deployHarness(players.deployer);
    const addrs = players.detectives.map((d) => d.address) as [string, string, string];
    const id = await contract.createGame.staticCall(addrs, MODE.Competition);
    await contract.createGame(addrs, MODE.Competition);
    await expect(contract.reveal(id)).to.be.reverted; // Drawing
    await expect(contract.endGameForTest(id)).to.be.reverted;
    await contract.drawCase(id);
    await expect(contract.reveal(id)).to.be.reverted; // CaseDrawn
    await contract.sealClues(id, 0);
    expect(Number(await contract.stateOf(id))).to.equal(STATE.Active);
    await expect(contract.reveal(id)).to.be.reverted; // Active
    await expect(contract.endGameForTest(id)).to.emit(contract, "GameEnded").withArgs(id);
    expect(Number(await contract.stateOf(id))).to.equal(STATE.Ended);
    await expect(contract.endGameForTest(id)).to.be.reverted; // already Ended
    await expect(contract.reveal(id)).to.emit(contract, "CaseRevealable").withArgs(id);
    await expect(contract.reveal(id)).to.be.reverted; // only once
    await expect(contract.reveal(999)).to.be.reverted; // unknown game
  });

  for (const [name, mode] of [
    ["Competition", MODE.Competition],
    ["Mole", MODE.Mole],
  ] as const) {
    it(`${name}: before Ended nobody can decrypt the case or the false slot`, async function () {
      const g = await startGame(players, mode);
      const acl = new ethers.Contract(await aclAddress(g.address), ACL_ABI, players.deployer);
      const everyone = [...players.detectives, players.outsider, players.deployer];
      for (const handle of await secretHandles(g)) {
        expect(await acl.getFunction("isAllowedForDecryption")(handle)).to.equal(false);
        for (const who of everyone) {
          let failed = false;
          try {
            await decryptOwn(handle, g.address, who);
          } catch {
            failed = true;
          }
          expect(failed, `secret decryptable by ${who.address}`).to.equal(true);
        }
      }
    });

    it(`${name}: after Ended and reveal exactly the case and the false slot are public and fit every clue`, async function () {
      const g = await startGame(players, mode);
      await g.contract.endGameForTest(g.gameId);
      const receipt = await (await g.contract.reveal(g.gameId)).wait();
      if (receipt === null) throw new Error("no receipt");

      // Exactly these handles were made publicly decryptable (no permutation, case code or role card).
      const aclIface = new ethers.Interface(ACL_ABI);
      const acl = await aclAddress(g.address);
      const published = new Set<string>();
      for (const log of receipt.logs) {
        if (log.address.toLowerCase() !== acl.toLowerCase()) continue;
        const parsed = aclIface.parseLog({ topics: [...log.topics], data: log.data });
        if (parsed?.name !== "AllowedForDecryption") continue;
        for (const h of parsed.args.handlesList as string[]) published.add(h.toLowerCase());
      }
      const expected = new Set((await secretHandles(g)).map((h) => h.toLowerCase()));
      if (mode === MODE.Mole) {
        const mole = (await g.contract.moleSeatHandle(g.gameId)).toLowerCase();
        if (mole !== ethers.ZeroHash) expected.add(mole); // the mole seat exists from T027 on
      }
      expect(published).to.deep.equal(expected);

      const [hs, ht, hr, hf] = await secretHandles(g);
      if (hs === undefined || ht === undefined || hr === undefined || hf === undefined) throw new Error("handles");
      const theCase = [await publicValue(hs), await publicValue(ht), await publicValue(hr)];
      const falseSlot = await publicValue(hf);
      for (const v of theCase) expect(v).to.be.within(0, 3);
      expect(falseSlot).to.be.within(0, 11);

      // Every true clue contains the case value of its category; exactly the false slot does not.
      for (let slot = 0; slot < 12; slot++) {
        const owner = players.detectives[Math.floor(slot / 4)];
        if (owner === undefined) throw new Error("owner");
        const mask = await decryptOwn(await g.contract.clueHandle(g.gameId, slot), g.address, owner);
        const value = theCase[Number(await g.contract.slotCategory(slot))];
        if (value === undefined) throw new Error("category");
        expect(((mask >> value) & 1) === 1, `slot ${slot}`).to.equal(slot !== falseSlot);
      }
    });
  }
});
