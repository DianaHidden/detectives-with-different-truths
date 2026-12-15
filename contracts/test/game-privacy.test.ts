// T026 (spec 002, US5): privacy over the whole history of full games.
// - Before the end: the contract makes public only allowed results (round results, Competition results).
// - After reveal: the newly public set is exactly the case, the false slot, the mole seat (Mole) and the
//   archived triples; submissions, accusation codes, clues and role cards are never public.
// - No ACL grant to a player beyond spec 001 (own clues, own role card).
// - Every event of the ABI carries public fields only.
import { expect } from "chai";
import { ethers } from "hardhat";

import type { DetectivesGameHarness } from "../types";
import { aclAddress } from "./helpers/game";
import {
  MODE,
  STATE,
  type Deployed,
  type Players,
  caseCode,
  createTable,
  deployHarness,
  encrypt8,
  getPlayers,
  join,
  mineToFinal,
  publicProof,
  setNextTime,
  startTable,
  wait,
} from "./helpers/table";

const ACL_EVENTS = new ethers.Interface([
  "event Allowed(address indexed caller, address indexed account, bytes32 handle)",
  "event AllowedForDecryption(address indexed caller, bytes32[] handlesList)",
]);
const CASE = { suspect: 2, tool: 3, room: 1, moleSeat: 0 };
const RIGHT = caseCode(2, 3, 1);
const WRONG = caseCode(1, 1, 1);

interface History {
  readonly published: string[];
  readonly playerGrants: { account: string; handle: string }[];
}

describe("DetectivesGame: privacy over full games (T026)", function () {
  this.timeout(1_800_000);
  let players: Players;

  before(async function () {
    players = await getPlayers();
  });

  /** ACL events of `contract` (as caller) in blocks [from, to]. */
  async function history(acl: string, contract: string, from: number, to: number): Promise<History> {
    const logs = await ethers.provider.getLogs({ address: acl, fromBlock: from, toBlock: to });
    const published: string[] = [];
    const playerGrants: { account: string; handle: string }[] = [];
    for (const log of logs) {
      const parsed = ACL_EVENTS.parseLog({ topics: [...log.topics], data: log.data });
      if (parsed === null || String(parsed.args.caller).toLowerCase() !== contract.toLowerCase()) continue;
      if (parsed.name === "AllowedForDecryption") {
        for (const h of parsed.args.handlesList as string[]) published.push(h.toLowerCase());
      } else if (String(parsed.args.account).toLowerCase() !== contract.toLowerCase()) {
        playerGrants.push({
          account: String(parsed.args.account).toLowerCase(),
          handle: String(parsed.args.handle).toLowerCase(),
        });
      }
    }
    return { published, playerGrants };
  }

  async function ownCards(
    h: Deployed<DetectivesGameHarness>,
    gameId: bigint,
    mode: number,
  ): Promise<Map<string, string>> {
    const owner = new Map<string, string>();
    const detectives = await h.contract.detectivesOf(gameId);
    for (let slot = 0; slot < 12; slot++) {
      owner.set(
        (await h.contract.clueHandle(gameId, slot)).toLowerCase(),
        String(detectives[Math.floor(slot / 4)]).toLowerCase(),
      );
    }
    if (mode === MODE.Mole) {
      for (const seat of [0, 1, 2])
        owner.set(
          (await h.contract.roleCardHandle(gameId, seat)).toLowerCase(),
          String(detectives[seat]).toLowerCase(),
        );
    }
    return owner;
  }

  async function checkGame(
    h: Deployed<DetectivesGameHarness>,
    gameId: bigint,
    mode: number,
    startBlock: number,
    allowedDuringPlay: string[],
  ): Promise<void> {
    const acl = await aclAddress(h.address);
    expect(Number(await h.contract.stateOf(gameId))).to.equal(STATE.Ended);
    const endBlock = await ethers.provider.getBlockNumber();
    const play = await history(acl, h.address, startBlock, endBlock);
    expect([...play.published].sort(), "public during play").to.deep.equal(
      [...allowedDuringPlay].map((x) => x.toLowerCase()).sort(),
    );
    const owners = await ownCards(h, gameId, mode);
    for (const g of play.playerGrants) {
      expect(owners.get(g.handle), `grant of ${g.handle} to ${g.account}`).to.equal(g.account);
    }
    await mineToFinal();
    const before = await ethers.provider.getBlockNumber();
    await wait(h.contract.reveal(gameId));
    const reveal = await history(acl, h.address, before + 1, await ethers.provider.getBlockNumber());
    const [s, t, r] = await h.contract.caseHandles(gameId);
    const expected = [s, t, r, await h.contract.falseSlotHandle(gameId)];
    if (mode === MODE.Mole)
      expected.push(await h.contract.moleSeatHandle(gameId), ...(await h.contract.archivedTriples(gameId)));
    expect([...reveal.published].sort(), "published by reveal").to.deep.equal(
      expected.map((x) => x.toLowerCase()).sort(),
    );
    for (const handle of owners.keys()) expect(reveal.published.includes(handle)).to.equal(false);
  }

  async function submitAll(
    h: Deployed<DetectivesGameHarness>,
    gameId: bigint,
    round: number,
    values: number[],
  ): Promise<void> {
    for (const [seat, v] of values.entries()) {
      const signer = players.detectives[seat as 0 | 1 | 2];
      const enc = await encrypt8(h.address, signer, v);
      await wait(h.contract.connect(signer).submit(gameId, round, enc.handle, enc.proof));
    }
  }

  it("Mole: a result 2 then result 1; nothing but the round results during play; reveal adds exactly the allowed set", async function () {
    const h = await deployHarness(players.deployer);
    const start = await ethers.provider.getBlockNumber();
    const { gameId } = await startTable(h, players, MODE.Mole, { timer: 100_000, madeUpCase: CASE });
    const results: string[] = [];
    for (const [id, values] of [
      [1, [WRONG, WRONG, 7]],
      [2, [RIGHT, RIGHT, 200]],
    ] as const) {
      await wait(h.contract.connect(players.detectives[1]).openRound(gameId));
      await submitAll(h, gameId, id, [...values]);
      const handle = await h.contract.roundResultHandle(gameId, id);
      results.push(handle);
      const p = await publicProof(handle);
      await wait(h.contract.proveRound(gameId, id, p.abi, p.proof));
    }
    expect((await h.contract.archivedTriples(gameId)).length).to.equal(1);
    await checkGame(h, gameId, MODE.Mole, start, results);
  });

  it("Mole: deadline ending after an annulled round and a leak ending", async function () {
    const h = await deployHarness(players.deployer);
    const start = await ethers.provider.getBlockNumber();
    const { gameId } = await startTable(h, players, MODE.Mole, { timer: 5_000, madeUpCase: CASE });
    await wait(h.contract.connect(players.detectives[0]).openRound(gameId));
    await submitAll(h, gameId, 1, [WRONG, RIGHT]);
    const [, , closesAt] = await h.contract.roundOf(gameId, 1);
    await setNextTime(Number(closesAt));
    await wait(h.contract.closeRound(gameId, 1));
    await setNextTime(Number(closesAt) + 600);
    await wait(h.contract.annulRound(gameId, 1));
    const [, deadline] = await h.contract.timingOf(gameId);
    await setNextTime(Number(deadline));
    await wait(h.contract.finalize(gameId));
    await checkGame(h, gameId, MODE.Mole, start, [await h.contract.roundResultHandle(gameId, 1)]);

    const h2 = await deployHarness(players.deployer);
    const start2 = await ethers.provider.getBlockNumber();
    const g2 = (await startTable(h2, players, MODE.Mole, { timer: 100_000, madeUpCase: CASE })).gameId;
    const clue = await h2.contract.clueHandle(g2, 0);
    const acl = new ethers.Contract(
      await aclAddress(h2.address),
      ["function allow(bytes32,address)"],
      players.detectives[0],
    );
    await wait(acl.getFunction("allow")(clue, players.detectives[1].address));
    await wait(h2.contract.reportLeak(g2, 0));
    await checkGame(h2, g2, MODE.Mole, start2, []);
  });

  it("Competition: a wrong and a correct accusation, and a cancel draw; accusation codes never public", async function () {
    const h = await deployHarness(players.deployer);
    const start = await ethers.provider.getBlockNumber();
    const { gameId } = await startTable(h, players, MODE.Competition, { timer: 100_000, madeUpCase: CASE });
    const results: string[] = [];
    for (const [seat, value] of [
      [0, WRONG],
      [1, RIGHT],
    ] as const) {
      const enc = await encrypt8(h.address, players.detectives[seat], value);
      await wait(h.contract.connect(players.detectives[seat]).accuse(gameId, enc.handle, enc.proof));
      const id = (await h.contract.queryFilter(h.contract.filters.Accused(gameId))).length;
      const handle = await h.contract.accusationResultHandle(gameId, id);
      results.push(handle);
      const p = await publicProof(handle);
      await wait(h.contract.resolveAccusation(gameId, id, p.abi, p.proof));
    }
    await checkGame(h, gameId, MODE.Competition, start, results);

    const h2 = await deployHarness(players.deployer);
    const start2 = await ethers.provider.getBlockNumber();
    const g2 = (await startTable(h2, players, MODE.Competition, { timer: 100_000, madeUpCase: CASE })).gameId;
    const enc = await encrypt8(h2.address, players.detectives[2], RIGHT);
    await wait(h2.contract.connect(players.detectives[2]).accuse(g2, enc.handle, enc.proof));
    const [, madeAt] = await h2.contract.accusationOf(g2, 1);
    await setNextTime(Number(madeAt) + 600);
    await wait(h2.contract.cancelAccusation(g2, 1));
    await checkGame(h2, g2, MODE.Competition, start2, [await h2.contract.accusationResultHandle(g2, 1)]);
  });

  it("an abandoned table publishes nothing, ever", async function () {
    const h = await deployHarness(players.deployer);
    const start = await ethers.provider.getBlockNumber();
    const { tableId, keys } = await createTable(h, players.detectives[0], MODE.Mole, 1500);
    await join(h, tableId, 1, keys[0], players.detectives[1]);
    await join(h, tableId, 2, keys[1], players.detectives[2]);
    await wait(h.contract.drawCase(tableId));
    await wait(h.contract.connect(players.detectives[1]).abandonTable(tableId));
    await mineToFinal();
    await expect(h.contract.reveal(tableId)).to.be.reverted;
    const acl = await aclAddress(h.address);
    const all = await history(acl, h.address, start, await ethers.provider.getBlockNumber());
    expect(all.published).to.deep.equal([]);
    expect(all.playerGrants).to.deep.equal([]);
  });

  it("every event of the DetectivesGame ABI carries public fields only; errors carry no data", async function () {
    const h = await deployHarness(players.deployer);
    const allowed = new Set([
      "gameId",
      "tableId",
      "detectives",
      "mode",
      "step",
      "complete",
      "seats",
      "seat",
      "outcome",
      "creator",
      "timerSeconds",
      "accusations",
      "player",
      "inviteVersion",
      "roundId",
      "submissions",
      "result",
      "accusationId",
      "correct",
    ]);
    h.contract.interface.forEachEvent((event) => {
      if (event.name === "PublicDecryptionVerified" || event.name.startsWith("EIP712")) return;
      for (const input of event.inputs) {
        expect(allowed.has(input.name), `event ${event.name}.${input.name}`).to.equal(true);
        expect(input.type.startsWith("bytes32"), `event ${event.name}.${input.name} is a handle`).to.equal(false);
      }
    });
    // Library errors that carry data but cannot be reached after deployment, and would only carry what the
    // caller supplied: SenderNotAllowedToUseHandle (FHE.fromExternal without a proof; our calls revert
    // EmptyInputProof first, tested in mole.test.ts and competition.test.ts) and StringTooLong (OZ
    // ShortStrings in the EIP712 constructor; our name and version are short).
    const unreachableLibraryErrors = new Set(["SenderNotAllowedToUseHandle", "StringTooLong"]);
    h.contract.interface.forEachError((error) => {
      if (unreachableLibraryErrors.has(error.name)) return;
      expect(error.inputs, `error ${error.name}`).to.have.length(0);
    });
  });
});
