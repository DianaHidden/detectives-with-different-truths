// Review 001-codex-contract, finding 6: nothing becomes publicly decryptable before reveal, in any
// receipt of the game's history (create, draw, every seal step, the move to Ended), and after reveal the
// whole history made exactly the expected handles public: suspect, tool, room, false slot and, in Mole
// mode, the mole seat. Clues and role cards never. Checked on the ACL events and the ACL state, separately
// from the per-user grants. No value is decrypted here.
import { expect } from "chai";
import { ethers, fhevm } from "hardhat";

import { MODE, type Players, aclAddress, getPlayers, startGame } from "./helpers/game";

const ACL_ABI = [
  "event AllowedForDecryption(address indexed caller, bytes32[] handlesList)",
  "function isAllowedForDecryption(bytes32 handle) view returns (bool)",
];
const ACL_IFACE = new ethers.Interface(ACL_ABI);

/** Handles made public by `caller` (default: anyone) in the given receipts. */
function publicHandles(
  receipts: readonly import("ethers").TransactionReceipt[],
  acl: string,
  caller?: string,
): string[] {
  const out: string[] = [];
  for (const receipt of receipts) {
    for (const log of receipt.logs) {
      if (log.address.toLowerCase() !== acl.toLowerCase()) continue;
      const parsed = ACL_IFACE.parseLog({ topics: [...log.topics], data: log.data });
      if (
        parsed?.name === "AllowedForDecryption" &&
        (caller === undefined || String(parsed.args.caller).toLowerCase() === caller.toLowerCase())
      ) {
        for (const h of parsed.args.handlesList as string[]) out.push(h.toLowerCase());
      }
    }
  }
  return out;
}

describe("CaseAndClues: no early publication, exact public set after reveal (review finding 6)", function () {
  this.timeout(600_000);
  let players: Players;

  before(async function () {
    players = await getPlayers();
  });

  for (const [name, mode] of [
    ["Competition", MODE.Competition],
    ["Mole", MODE.Mole],
  ] as const) {
    it(`${name}: no AllowedForDecryption before reveal; afterwards exactly the case, false slot${mode === MODE.Mole ? ", mole seat" : ""}`, async function () {
      const g = await startGame(players, mode);
      const acl = await aclAddress(g.address);
      const aclView = new ethers.Contract(acl, ACL_ABI, ethers.provider);
      const isPublic = async (h: string): Promise<boolean> =>
        Boolean(await aclView.getFunction("isAllowedForDecryption")(h));

      const clues: string[] = [];
      for (let slot = 0; slot < 12; slot++) clues.push((await g.contract.clueHandle(g.gameId, slot)).toLowerCase());
      const cards: string[] = [];
      if (mode === MODE.Mole) {
        for (const seat of [0, 1, 2]) cards.push((await g.contract.roleCardHandle(g.gameId, seat)).toLowerCase());
      }
      const [s, t, r] = await g.contract.caseHandles(g.gameId);
      const expected = [s, t, r, await g.contract.falseSlotHandle(g.gameId)].map((h) => h.toLowerCase());
      if (mode === MODE.Mole) expected.push((await g.contract.moleSeatHandle(g.gameId)).toLowerCase());

      const ended = await (await g.contract.endGameForTest(g.gameId)).wait();
      if (ended === null) throw new Error("no receipt");
      const beforeReveal = [...g.receipts, ended];
      expect(publicHandles(beforeReveal, acl), "AllowedForDecryption before reveal").to.deep.equal([]);
      for (const h of [...expected, ...clues, ...cards])
        expect(await isPublic(h), `${h} public before reveal`).to.equal(false);

      const revealed = await (await g.contract.reveal(g.gameId)).wait();
      if (revealed === null) throw new Error("no receipt");
      const all = publicHandles([...beforeReveal, revealed], acl);
      expect([...all].sort()).to.deep.equal([...expected].sort());
      for (const h of expected) expect(await isPublic(h)).to.equal(true);
      for (const h of [...clues, ...cards]) expect(await isPublic(h), `${h} public after reveal`).to.equal(false);
    });
  }

  // Review 001-codex-contract-2: the two leak-penalty endings publish nothing early either. The leak
  // here is a grant to another seat (no public event of its own); the contract is the only publisher.
  async function handlesOf(
    g: Awaited<ReturnType<typeof startGame>>,
    mode: number,
  ): Promise<{ expected: string[]; secret: string[] }> {
    const secret: string[] = [];
    for (let slot = 0; slot < 12; slot++) secret.push((await g.contract.clueHandle(g.gameId, slot)).toLowerCase());
    if (mode === MODE.Mole) {
      for (const seat of [0, 1, 2]) secret.push((await g.contract.roleCardHandle(g.gameId, seat)).toLowerCase());
    }
    const [s, t, r] = await g.contract.caseHandles(g.gameId);
    const expected = [s, t, r, await g.contract.falseSlotHandle(g.gameId)].map((h) => h.toLowerCase());
    if (mode === MODE.Mole) expected.push((await g.contract.moleSeatHandle(g.gameId)).toLowerCase());
    return { expected, secret };
  }

  async function grantToNext(g: Awaited<ReturnType<typeof startGame>>, seat: 0 | 1 | 2): Promise<void> {
    const acl = await aclAddress(g.address);
    const clue = await g.contract.clueHandle(g.gameId, seat * 4);
    const other = players.detectives[(seat + 1) % 3];
    if (other === undefined) throw new Error("seat");
    const aclAsSeat = new ethers.Contract(
      acl,
      ["function allow(bytes32 handle, address account)"],
      players.detectives[seat],
    );
    await (await aclAsSeat.getFunction("allow")(clue, other.address)).wait();
  }

  async function wait(
    tx: Promise<import("ethers").ContractTransactionResponse>,
  ): Promise<import("ethers").TransactionReceipt> {
    const receipt = await (await tx).wait();
    if (receipt === null) throw new Error("no receipt");
    return receipt;
  }

  it("Mole leak ending: reportLeak, reveal and settleLeak publish exactly the expected set, nothing before reveal", async function () {
    const g = await startGame(players, MODE.Mole);
    const acl = await aclAddress(g.address);
    const { expected, secret } = await handlesOf(g, MODE.Mole);
    await grantToNext(g, 1);
    const reported = await wait(g.contract.connect(players.outsider).reportLeak(g.gameId, 1));
    const beforeReveal = [...g.receipts, reported];
    expect(publicHandles(beforeReveal, acl)).to.deep.equal([]);
    const revealed = await wait(g.contract.reveal(g.gameId));
    const moleSeat = await g.contract.moleSeatHandle(g.gameId);
    const proof = await fhevm.publicDecrypt([moleSeat]);
    const settled = await wait(g.contract.settleLeak(g.gameId, proof.abiEncodedClearValues, proof.decryptionProof));
    const all = publicHandles([...beforeReveal, revealed, settled], acl);
    expect([...all].sort()).to.deep.equal([...expected].sort());
    expect(publicHandles([settled], acl)).to.deep.equal([]);
    const aclView = new ethers.Contract(acl, ACL_ABI, ethers.provider);
    for (const h of secret) expect(await aclView.getFunction("isAllowedForDecryption")(h), h).to.equal(false);
  });

  it("Competition leak ending (all three eliminated): nothing before reveal, exactly the expected set after", async function () {
    const g = await startGame(players, MODE.Competition);
    const acl = await aclAddress(g.address);
    const { expected, secret } = await handlesOf(g, MODE.Competition);
    for (const seat of [0, 1, 2] as const) await grantToNext(g, seat);
    const reported = await wait(g.contract.reportLeak(g.gameId, 0));
    expect(Number(await g.contract.outcomeOf(g.gameId))).to.equal(4); // NoWinner
    const beforeReveal = [...g.receipts, reported];
    expect(publicHandles(beforeReveal, acl)).to.deep.equal([]);
    const revealed = await wait(g.contract.reveal(g.gameId));
    const all = publicHandles([...beforeReveal, revealed], acl);
    expect([...all].sort()).to.deep.equal([...expected].sort());
    const aclView = new ethers.Contract(acl, ACL_ABI, ethers.provider);
    for (const h of secret) expect(await aclView.getFunction("isAllowedForDecryption")(h), h).to.equal(false);
  });
});
