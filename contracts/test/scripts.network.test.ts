// Review 001-codex-contract, finding 2: every script refuses any network but Sepolia (11155111) and an
// explicit local node (localhost, 31337), checked on the RPC's chain id before any signer is used.
import { expect } from "chai";
import * as fs from "fs";
import * as path from "path";

import { assertAllowedNetwork, checkNetwork } from "../scripts/lib/network";

const SCRIPTS = path.resolve(__dirname, "..", "scripts");

describe("scripts: network guard (review finding 2)", function () {
  it("accepts only sepolia/11155111 and localhost/31337", function () {
    expect(() => checkNetwork("sepolia", 11155111)).to.not.throw();
    expect(() => checkNetwork("localhost", 31337)).to.not.throw();
    for (const [name, chainId] of [
      ["localhost", 1], // a local RPC that forwards to mainnet
      ["localhost", 11155111],
      ["sepolia", 1],
      ["sepolia", 31337],
      ["hardhat", 31337], // the in-process network is for tests, not scripts
      ["mainnet", 1],
      ["holesky", 17000],
    ] as const) {
      expect(() => checkNetwork(name, chainId), `${name}/${chainId}`).to.throw(/Refusing network/);
    }
  });

  it("rejects the in-process hardhat network before reading anything", async function () {
    let message = "";
    try {
      await assertAllowedNetwork();
    } catch (error: unknown) {
      message = error instanceof Error ? error.message : "";
    }
    expect(message).to.match(/Refusing network "hardhat"/);
  });

  it("every script calls the guard before any signer, deployment or FHEVM CLI setup", function () {
    const files = fs.readdirSync(SCRIPTS).filter((f) => f.endsWith(".ts"));
    expect(files.length).to.be.greaterThan(0);
    for (const file of files) {
      const source = fs.readFileSync(path.join(SCRIPTS, file), "utf8");
      const guard = source.indexOf("await assertAllowedNetwork()");
      expect(guard, `${file} calls assertAllowedNetwork`).to.be.greaterThan(-1);
      for (const risky of ["getSigners(", "initializeCLIApi(", "getContractFactory(", "getContractAt("]) {
        const at = source.indexOf(risky);
        if (at !== -1) expect(at, `${file}: ${risky} after the guard`).to.be.greaterThan(guard);
      }
    }
  });
});
