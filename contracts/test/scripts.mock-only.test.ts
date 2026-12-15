// Review 001-codex-contract, finding 5: no npm script runs the test suite on a live network, every test
// is behind the mock-only root hook, and the probe is deployed only by its own spike script.
import { expect } from "chai";
import * as fs from "fs";
import * as path from "path";

import { assertMockOnly } from "../scripts/lib/mock-only";

const ROOT = path.resolve(__dirname, "..");

describe("tests: mock mode only (review finding 5)", function () {
  it("the root guard refuses a live network and is installed in hardhat.config.ts", function () {
    const config = fs.readFileSync(path.join(ROOT, "hardhat.config.ts"), "utf8");
    expect(config).to.match(/rootHooks:[\s\S]*assertMockOnly\(/);
    expect(() => assertMockOnly(true, "hardhat")).to.not.throw();
    expect(() => assertMockOnly(false, "sepolia")).to.throw(/only in the FHEVM mock/);
    expect(() => assertMockOnly(false, "localhost")).to.throw(/only in the FHEVM mock/);
    expect(() => assertMockOnly(true, "localhost")).to.throw(/only in the FHEVM mock/);
  });

  it("no npm script runs hardhat test or hardhat deploy against a network", function () {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")) as {
      scripts: Record<string, string>;
    };
    for (const [name, command] of Object.entries(pkg.scripts)) {
      expect(/hardhat (test|deploy)\b.*--network/.test(command), `npm script ${name}`).to.equal(false);
    }
  });

  it("only the spike script deploys PublicDecryptProbe", function () {
    const scripts = fs.readdirSync(path.join(ROOT, "scripts")).filter((f) => f.endsWith(".ts"));
    const deployers = scripts.filter((f) =>
      fs.readFileSync(path.join(ROOT, "scripts", f), "utf8").includes('getContractFactory("PublicDecryptProbe"'),
    );
    expect(deployers).to.deep.equal(["sepolia-public-decrypt.ts"]);
    const deploy = fs.readFileSync(path.join(ROOT, "scripts", "deploy.ts"), "utf8");
    expect(deploy.includes("PublicDecryptProbe")).to.equal(false);
    // Spec 002: deploy.ts deploys the production game contract and never a test harness.
    expect(deploy).to.include('getContractFactory("DetectivesGame"');
    expect(/Harness/.test(deploy)).to.equal(false);
  });
});
