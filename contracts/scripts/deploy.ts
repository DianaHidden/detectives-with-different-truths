// Deploys DetectivesGame (spec 002; never a test harness). Sepolia testnet only (constitution II); a
// local Hardhat node is allowed for dry runs. On Sepolia writes the public address to
// ../deployments/sepolia.json (earlier records kept under `previous`) and the ABI to
// ../deployments/DetectivesGame.abi.json.
// Prints public data only; the deployer key comes from .env and is never printed.
//   npx hardhat run scripts/deploy.ts --network sepolia
//   npx hardhat run scripts/deploy.ts --network localhost   (dry run against `npx hardhat node`)
import * as fs from "fs";
import { artifacts, ethers, network } from "hardhat";
import * as path from "path";

import { assertAllowedNetwork } from "./lib/network";
import { ScriptError, reportError } from "./lib/redact";

async function main(): Promise<void> {
  const chainId = await assertAllowedNetwork();
  const [deployer] = await ethers.getSigners();
  if (deployer === undefined) throw new ScriptError("No deployer: set DEPLOYER_PRIVATE_KEY in .env");

  const factory = await ethers.getContractFactory("DetectivesGame", deployer);
  const contract = await factory.deploy();
  const receipt = await contract.deploymentTransaction()?.wait();
  const address = await contract.getAddress();

  const record = {
    network: network.name,
    chainId,
    contract: "DetectivesGame",
    address,
    deploymentTx: receipt?.hash ?? null,
    blockNumber: receipt?.blockNumber ?? null,
    deployedAt: new Date().toISOString(),
  };
  const dir = path.resolve(__dirname, "..", "..", "deployments");
  if (network.name === "sepolia") {
    const out = path.join(dir, "sepolia.json");
    const previous: unknown[] = [];
    if (fs.existsSync(out)) {
      const old = JSON.parse(fs.readFileSync(out, "utf8")) as { previous?: unknown[] } & Record<string, unknown>;
      const { previous: older, ...last } = old;
      previous.push(last, ...(older ?? []));
    }
    fs.writeFileSync(out, `${JSON.stringify({ ...record, abi: "DetectivesGame.abi.json", previous }, null, 2)}\n`);
    // The compiler artifact's ABI (stateMutability on every entry, as viem expects), not ethers' formatJson.
    const { abi } = await artifacts.readArtifact("DetectivesGame");
    fs.writeFileSync(path.join(dir, "DetectivesGame.abi.json"), `${JSON.stringify(abi, null, 2)}\n`);
  }
  console.log(JSON.stringify(record, null, 2));
}

main().catch((error: unknown) => {
  reportError(error);
  process.exitCode = 1;
});
