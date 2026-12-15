// Read-only preflight before any Sepolia transaction: prints the chain id, the deployer's public
// address and its balance. Sends nothing. Exits non-zero unless the network is Sepolia (11155111) or
// an explicit local node (localhost, 31337); any other name or chain id is refused.
//   npx hardhat run scripts/check-network.ts --network sepolia
import { ethers, network } from "hardhat";

import { assertAllowedNetwork } from "./lib/network";
import { ScriptError, reportError } from "./lib/redact";

async function main(): Promise<void> {
  const chainId = await assertAllowedNetwork();
  const [deployer] = await ethers.getSigners();
  if (deployer === undefined) throw new ScriptError("No deployer: set DEPLOYER_PRIVATE_KEY in .env");
  const balance = await ethers.provider.getBalance(deployer.address);
  const fee = await ethers.provider.getFeeData();
  console.log(
    JSON.stringify(
      {
        network: network.name,
        chainId,
        deployer: deployer.address,
        balanceEth: ethers.formatEther(balance),
        gasPriceGwei: fee.gasPrice === null ? null : ethers.formatUnits(fee.gasPrice, "gwei"),
        maxFeeGwei: fee.maxFeePerGas === null ? null : ethers.formatUnits(fee.maxFeePerGas, "gwei"),
      },
      null,
      2,
    ),
  );
}

main().catch((error: unknown) => {
  reportError(error);
  process.exitCode = 1;
});
