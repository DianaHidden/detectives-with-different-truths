// Review 002-codex-contract (medium): the exported ABI is the compiler artifact's ABI, with a
// stateMutability on every function and the constructor, so typed clients (viem, spec 003) accept it.
import { expect } from "chai";
import * as fs from "fs";
import { artifacts } from "hardhat";
import * as path from "path";

const EXPORTED = path.resolve(__dirname, "..", "..", "deployments", "DetectivesGame.abi.json");
const MUTABILITY = new Set(["pure", "view", "nonpayable", "payable"]);

describe("DetectivesGame: exported ABI", function () {
  it("equals the compiler artifact and every function and the constructor carry a valid stateMutability", async function () {
    const { abi } = await artifacts.readArtifact("DetectivesGame");
    const exported = JSON.parse(fs.readFileSync(EXPORTED, "utf8")) as { type: string; stateMutability?: string }[];
    expect(exported).to.deep.equal(abi);
    for (const entry of exported) {
      if (entry.type === "function" || entry.type === "constructor") {
        expect(MUTABILITY.has(String(entry.stateMutability)), JSON.stringify(entry).slice(0, 80)).to.equal(true);
      }
    }
  });
});
