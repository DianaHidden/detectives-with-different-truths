// T017 part 2 (spec 001, US2), passes once the reveal exists (T024/T025): after the game has Ended,
// all 12 clues equal the reference generator for the revealed case and false slot. The role
// permutations are never revealed: they are recovered by trying all 216 and must be unique.
// Nothing here is decrypted before Ended (constitution principle I).
import { FhevmType } from "@fhevm/hardhat-plugin";
import { expect } from "chai";
import { fhevm } from "hardhat";

import { MODE, type Players, decryptOwn, getPlayers, startGame } from "./helpers/game";
import { PERMUTATIONS, type Permutation, type Value, generate } from "./helpers/reference";

async function publicValue(handle: string): Promise<number> {
  return Number(await fhevm.publicDecryptEuint(FhevmType.euint8, handle));
}

describe("CaseAndClues: clues equal the reference generator after the reveal (T017, passes at T025)", function () {
  this.timeout(900_000);
  let players: Players;

  before(async function () {
    players = await getPlayers();
  });

  for (const [name, mode] of [
    ["Competition", MODE.Competition],
    ["Mole", MODE.Mole],
  ] as const) {
    it(`${name}: 12 masks = generate(case, permutations, falseSlot) for exactly one permutation triple`, async function () {
      for (let game = 0; game < 6; game++) {
        const g = await startGame(players, mode);
        await g.contract.endGameForTest(g.gameId);
        await g.contract.reveal(g.gameId);

        const [hs, ht, hr] = await g.contract.caseHandles(g.gameId);
        const theCase = {
          suspect: (await publicValue(hs)) as Value,
          tool: (await publicValue(ht)) as Value,
          room: (await publicValue(hr)) as Value,
        };
        const falseSlot = await publicValue(await g.contract.falseSlotHandle(g.gameId));
        expect(falseSlot).to.be.lessThan(12);

        // After Ended each detective still decrypts only their own clues.
        const masks: number[] = [];
        for (let slot = 0; slot < 12; slot++) {
          const owner = players.detectives[Math.floor(slot / 4)];
          if (owner === undefined) throw new Error("owner");
          masks.push(await decryptOwn(await g.contract.clueHandle(g.gameId, slot), g.address, owner));
        }

        const matches: (readonly [Permutation, Permutation, Permutation])[] = [];
        for (const p0 of PERMUTATIONS)
          for (const p1 of PERMUTATIONS)
            for (const p2 of PERMUTATIONS) {
              const clues = generate({ case: theCase, permutations: [p0, p1, p2], falseSlot });
              if (clues.every((c, i) => c.mask === masks[i])) matches.push([p0, p1, p2]);
            }
        expect(matches, `game ${game}: one permutation triple reproduces the masks`).to.have.length(1);
      }
    });
  }
});
