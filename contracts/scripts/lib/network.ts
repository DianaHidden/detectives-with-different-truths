// The one network guard for every script (review 001-codex-contract, finding 2). A script may run only
// on Sepolia (chain id 11155111) or on an explicit local Hardhat node (`--network localhost`, chain id
// 31337). The chain id is read from the RPC before any signer is used, so a misconfigured RPC never
// reaches a transaction. Constitution principle II: never anything outside Sepolia.
import { ethers, network } from "hardhat";

import { ScriptError } from "./redact";

export const ALLOWED_NETWORKS: Readonly<Record<string, number>> = { sepolia: 11155111, localhost: 31337 };

/** Throws unless (name, chainId) is an allowed pair. Pure, for tests. */
export function checkNetwork(name: string, chainId: number): void {
  const expected = ALLOWED_NETWORKS[name];
  if (expected === undefined) {
    throw new ScriptError(`Refusing network "${name}": only sepolia (11155111) or localhost (31337)`);
  }
  if (chainId !== expected) {
    throw new ScriptError(`Refusing network "${name}": chain id ${chainId}, expected ${expected}`);
  }
}

/** Reads the chain id from the RPC and checks it. Call first, before getSigners or initializeCLIApi. */
export async function assertAllowedNetwork(): Promise<number> {
  if (ALLOWED_NETWORKS[network.name] === undefined) checkNetwork(network.name, -1);
  const chainId = Number((await ethers.provider.getNetwork()).chainId);
  checkNetwork(network.name, chainId);
  return chainId;
}
