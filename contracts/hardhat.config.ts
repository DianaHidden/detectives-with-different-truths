// Based on zama-ai/fhevm-hardhat-template (commit ec84e1a, BSD-3-Clause-Clear, see
// LICENSE-fhevm-hardhat-template). Changes: only the `hardhat` (FHEVM mock) and `sepolia` networks;
// secrets come only from the repository's `.env` (never printed); template examples removed.
import "@fhevm/hardhat-plugin";
import "@nomicfoundation/hardhat-chai-matchers";
import "@nomicfoundation/hardhat-ethers";
import "@nomicfoundation/hardhat-verify";
import "@typechain/hardhat";
import "hardhat-deploy";
import "hardhat-gas-reporter";
import "solidity-coverage";

import * as dotenv from "dotenv";
import type { HardhatUserConfig } from "hardhat/config";
import * as path from "path";

import { assertMockOnly } from "./scripts/lib/mock-only";
import { installRedaction, keySecrets, urlSecrets } from "./scripts/lib/redact";

dotenv.config({ path: path.resolve(__dirname, "..", ".env"), quiet: true });

// Throwaway Sepolia key only. Empty when not set: Sepolia tasks then fail fast.
const deployerKey = process.env.DEPLOYER_PRIVATE_KEY ?? "";
const sepoliaAccounts = deployerKey === "" ? [] : [deployerKey];
const sepoliaUrl = process.env.SEPOLIA_RPC_URL ?? "";
const etherscanKey = process.env.ETHERSCAN_API_KEY ?? "";

// Review 001-codex-contract, finding 3: the RPC URL (it carries an API token) and the keys never reach
// stdout or stderr, whatever prints them (Hardhat, plugin debug output with --verbose, a script error).
installRedaction([...urlSecrets(sepoliaUrl), ...keySecrets(deployerKey), ...keySecrets(etherscanKey)]);
if (sepoliaUrl !== "") {
  let valid = false;
  try {
    const protocol = new URL(sepoliaUrl).protocol;
    valid = protocol === "https:" || protocol === "http:";
  } catch {
    valid = false;
  }
  // The value is never part of the message.
  if (!valid) throw new Error("SEPOLIA_RPC_URL is not a valid http(s) URL");
}

const config: HardhatUserConfig = {
  defaultNetwork: "hardhat",
  namedAccounts: {
    deployer: 0,
  },
  etherscan: {
    apiKey: etherscanKey, // one Etherscan API V2 key for every chain, Sepolia included
  },
  sourcify: { enabled: false },
  gasReporter: {
    currency: "USD",
    enabled: process.env.REPORT_GAS ? true : false,
    excludeContracts: [],
  },
  networks: {
    hardhat: {
      // Public Hardhat test mnemonic for the local FHEVM mock; not a secret, holds nothing.
      accounts: {
        mnemonic: "test test test test test test test test test test test junk",
      },
      chainId: 31337,
      // Spec 002 round catalogue: "same block" steps need equal timestamps (research R7).
      allowBlocksWithSameTimestamp: true,
      // The never-deployed test harness may exceed 24,576 bytes; test/size.test.ts checks that the
      // production contract does not.
      allowUnlimitedContractSize: true,
    },
    sepolia: {
      accounts: sepoliaAccounts,
      chainId: 11155111,
      url: sepoliaUrl,
    },
  },
  mocha: {
    rootHooks: {
      // Review finding 5: every test run refuses a live network before any test or hook deploys anything.
      async beforeAll(): Promise<void> {
        const hre = await import("hardhat");
        assertMockOnly(hre.fhevm.isMock, hre.network.name);
      },
    },
  },
  paths: {
    artifacts: "./artifacts",
    cache: "./cache",
    sources: "./contracts",
    tests: "./test",
  },
  solidity: {
    version: "0.8.27",
    settings: {
      metadata: {
        // Not including the metadata hash
        // https://github.com/paulrberg/hardhat-template/issues/31
        bytecodeHash: "none",
      },
      optimizer: {
        enabled: true,
        // 200 (was 800): keeps DetectivesGame below the 24,576-byte limit (spec 002 research R4).
        runs: 200,
      },
      evmVersion: "cancun",
    },
  },
  typechain: {
    outDir: "types",
    target: "ethers-v6",
  },
};

export default config;
