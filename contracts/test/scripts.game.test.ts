// Review 001-codex-contract, finding 4: the smoke script must act on its own game even when another
// creator overtakes the staticCall prediction of the next game id.
import { expect } from "chai";
import * as fs from "fs";
import * as path from "path";

import { gameIdFromReceipt } from "../scripts/lib/game";
import { MODE, deployHarness, getPlayers } from "./helpers/game";

describe("scripts: game id from the own GameCreated event (review finding 4)", function () {
  it("finds its own game when another creator overtakes the predicted id, and rejects foreign receipts", async function () {
    const players = await getPlayers();
    const { contract, address } = await deployHarness(players.deployer);
    const mine = players.detectives.map((d) => d.address) as [string, string, string];
    const theirs = [players.outsider.address, mine[1], mine[2]] as [string, string, string];

    const predicted = await contract.createGame.staticCall(mine, MODE.Mole);
    // Someone else creates a game first.
    const foreign = await (await contract.connect(players.outsider).createGame(theirs, MODE.Competition)).wait();
    const own = await (await contract.createGame(mine, MODE.Mole)).wait();
    if (foreign === null || own === null) throw new Error("no receipt");

    const id = gameIdFromReceipt(contract.interface, own, {
      contractAddress: address,
      detectives: mine,
      mode: MODE.Mole,
    });
    expect(id).to.equal(predicted + 1n); // the prediction would have pointed at the foreign game
    expect(await contract.detectivesOf(id)).to.deep.equal(mine);

    expect(() =>
      gameIdFromReceipt(contract.interface, foreign, { contractAddress: address, detectives: mine, mode: MODE.Mole }),
    ).to.throw(/other detectives/);
    expect(() =>
      gameIdFromReceipt(contract.interface, own, {
        contractAddress: address,
        detectives: mine,
        mode: MODE.Competition,
      }),
    ).to.throw(/another mode/);
    const other = await deployHarness(players.deployer);
    expect(() =>
      gameIdFromReceipt(contract.interface, own, { contractAddress: other.address, detectives: mine, mode: MODE.Mole }),
    ).to.throw(/found 0/);
  });

  it("no script predicts a game id with staticCall; each reads its own GameCreated", function () {
    const dir = path.resolve(__dirname, "..", "scripts");
    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".ts"))) {
      const source = fs.readFileSync(path.join(dir, file), "utf8");
      expect(/createGame[\s\S]{0,40}staticCall/.test(source), `${file} predicts the game id`).to.equal(false);
      if (source.includes("createGame(")) expect(source, file).to.include("gameIdFromReceipt(");
    }
  });
});
