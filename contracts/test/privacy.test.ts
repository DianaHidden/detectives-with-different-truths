// T018 (spec 001, US2): only a clue's owner decrypts it; ACL sets are exactly the expected ones; no
// secret in any event or revert reason. Nothing secret is decrypted here (principle I).
import { expect } from "chai";
import { ethers } from "hardhat";

import { MODE, type Players, type StartedGame, aclAddress, decryptOwn, getPlayers, startGame } from "./helpers/game";

const ACL_VIEW = ["function isAllowed(bytes32 handle, address account) view returns (bool)"];

describe("CaseAndClues: privacy and ACL (T018)", function () {
  this.timeout(600_000);
  let players: Players;
  const games: { name: string; game: StartedGame }[] = [];

  before(async function () {
    players = await getPlayers();
    games.push({ name: "Competition", game: await startGame(players, MODE.Competition) });
    games.push({ name: "Mole", game: await startGame(players, MODE.Mole) });
  });

  it("the owner decrypts each own clue; another detective, a non-player and the deployer cannot", async function () {
    for (const { game: g } of games) {
      for (let slot = 0; slot < 12; slot++) {
        const ownerSeat = Math.floor(slot / 4);
        const owner = players.detectives[ownerSeat];
        const other = players.detectives[(ownerSeat + 1) % 3];
        if (owner === undefined || other === undefined) throw new Error("seats");
        const handle = await g.contract.clueHandle(g.gameId, slot);
        await decryptOwn(handle, g.address, owner); // must not throw
        for (const stranger of [other, players.outsider, players.deployer]) {
          let failed = false;
          try {
            await decryptOwn(handle, g.address, stranger);
          } catch {
            failed = true;
          }
          expect(failed, `slot ${slot} must not be decryptable by ${stranger.address}`).to.equal(true);
        }
      }
    }
  });

  it("isAllowed: clue i only for the contract and detectives[i / 4]; case and false slot only for the contract", async function () {
    for (const { game: g } of games) {
      const acl = new ethers.Contract(await aclAddress(g.address), ACL_VIEW, players.deployer);
      const isAllowed = async (handle: string, who: string): Promise<boolean> =>
        Boolean(await acl.getFunction("isAllowed")(handle, who));
      const everyone = [
        ...players.detectives.map((d) => d.address),
        players.outsider.address,
        players.deployer.address,
      ];

      for (let slot = 0; slot < 12; slot++) {
        const handle = await g.contract.clueHandle(g.gameId, slot);
        expect(await isAllowed(handle, g.address), `contract on slot ${slot}`).to.equal(true);
        const owner = players.detectives[Math.floor(slot / 4)]?.address;
        for (const who of everyone) {
          expect(await isAllowed(handle, who), `slot ${slot} for ${who}`).to.equal(who === owner);
        }
      }
      const [hs, ht, hr] = await g.contract.caseHandles(g.gameId);
      for (const handle of [hs, ht, hr, await g.contract.falseSlotHandle(g.gameId)]) {
        expect(await isAllowed(handle, g.address)).to.equal(true);
        for (const who of everyone) expect(await isAllowed(handle, who), `secret for ${who}`).to.equal(false);
      }
    }
  });

  it("ACL events: every grant to a non-contract account is for that account's own clue or role card", async function () {
    for (const { name, game: g } of games) {
      const own = new Map<string, Set<string>>(); // handle -> its only allowed player
      for (let slot = 0; slot < 12; slot++) {
        const owner = players.detectives[Math.floor(slot / 4)]?.address.toLowerCase() ?? "";
        own.set((await g.contract.clueHandle(g.gameId, slot)).toLowerCase(), new Set([owner]));
      }
      if (name === "Mole") {
        for (let seat = 0; seat < 3; seat++) {
          const owner = players.detectives[seat]?.address.toLowerCase() ?? "";
          const handle = (await g.contract.roleCardHandle(g.gameId, seat)).toLowerCase();
          if (handle !== ethers.ZeroHash) own.set(handle, new Set([owner]));
        }
      }
      expect(g.grants.length, `${name}: grants were recorded`).to.be.greaterThan(0);
      for (const grant of g.grants) {
        const account = grant.account.toLowerCase();
        if (account === g.address.toLowerCase()) continue;
        const allowed = own.get(grant.handle.toLowerCase());
        expect(allowed?.has(account), `${name}: grant of ${grant.handle} to ${account}`).to.equal(true);
      }
      // Each clue is granted to its owner (and only to it, checked above).
      for (const [handle, owners] of own) {
        const toPlayers = g.grants.filter(
          (x) => x.handle.toLowerCase() === handle && x.account.toLowerCase() !== g.address.toLowerCase(),
        );
        expect(new Set(toPlayers.map((x) => x.account.toLowerCase()))).to.deep.equal(owners);
      }
    }
  });

  it("events and errors carry public data only", async function () {
    const { contract } = games[0]?.game ?? { contract: undefined };
    if (contract === undefined) throw new Error("game");
    // seats/seat/outcome: the leak penalty (research R8) is public by design: which seats leaked is public
    // ACL state, and the outcome is the end of the game.
    const allowedEventInputs = new Set([
      "gameId",
      "detectives",
      "mode",
      "step",
      "complete",
      "seats",
      "seat",
      "outcome",
    ]);
    contract.interface.forEachEvent((event) => {
      // Emitted by FHE.checkSignatures, only in settleLeak, after reveal: it carries the mole seat's
      // handle and clear value, which reveal has already made public.
      if (event.name === "PublicDecryptionVerified") return;
      for (const input of event.inputs) {
        expect(allowedEventInputs.has(input.name), `event ${event.name}.${input.name}`).to.equal(true);
        expect(input.type.startsWith("bytes32"), `event ${event.name}.${input.name} is not a handle`).to.equal(false);
      }
    });
    contract.interface.forEachError((error) => {
      expect(error.inputs, `error ${error.name} has no arguments`).to.have.length(0);
    });
  });
});
