// Spike S2: latency and gas of the three-step public decryption on Sepolia, measured on the
// PublicDecryptProbe (a random byte that belongs to no game; the game contract stays untouched).
// Deploys a probe unless PROBE_ADDRESS is set, then runs RUNS rounds of
// draw (makePubliclyDecryptable) -> relayer public decrypt -> finalize (checkSignatures).
//   npx hardhat run scripts/sepolia-public-decrypt.ts --network sepolia
import { ethers, fhevm, network } from "hardhat";

import { assertAllowedNetwork } from "./lib/network";
import { ScriptError, reportError } from "./lib/redact";

const RUNS = Number(process.env.RUNS ?? "3");

async function main(): Promise<void> {
  await assertAllowedNetwork();
  await fhevm.initializeCLIApi();
  const [deployer] = await ethers.getSigners();
  if (deployer === undefined) throw new ScriptError("No deployer: set DEPLOYER_PRIVATE_KEY in .env");

  const fromEnv = process.env.PROBE_ADDRESS ?? "";
  const probe =
    fromEnv !== ""
      ? await ethers.getContractAt("PublicDecryptProbe", fromEnv, deployer)
      : await (await ethers.getContractFactory("PublicDecryptProbe", deployer)).deploy();
  await probe.waitForDeployment();
  const address = await probe.getAddress();
  console.log(`PublicDecryptProbe at ${address} (${network.name})`);
  console.log("| run | draw gas | draw wait | relayer public decrypt | finalize gas | finalize wait | verified |");
  console.log("|---|---|---|---|---|---|---|");

  for (let run = 1; run <= RUNS; run++) {
    let t = Date.now();
    const drawReceipt = await (await probe.draw()).wait();
    if (drawReceipt === null) throw new ScriptError("no receipt");
    const drawWait = (Date.now() - t) / 1000;

    const handle = await probe.handle();
    t = Date.now();
    const result = await fhevm.publicDecrypt([handle]);
    const decryptWait = (Date.now() - t) / 1000;

    t = Date.now();
    const finReceipt = await (await probe.finalize(result.abiEncodedClearValues, result.decryptionProof)).wait();
    if (finReceipt === null) throw new ScriptError("no receipt");
    const finWait = (Date.now() - t) / 1000;
    const verified = await probe.verified();
    console.log(
      `| ${run} | ${drawReceipt.gasUsed} | ${drawWait.toFixed(1)} s | ${decryptWait.toFixed(1)} s | ` +
        `${finReceipt.gasUsed} | ${finWait.toFixed(1)} s | ${verified} |`,
    );
  }
}

main().catch((error: unknown) => {
  reportError(error);
  process.exitCode = 1;
});
