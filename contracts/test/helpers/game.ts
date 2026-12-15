// Shared fixtures for spec 001 contract tests (mock mode).
// Privacy rule for tests (constitution principle I): no test decrypts a case handle, the false slot,
// the mole seat, the case code, a permutation or another player's clue or role card before the game is
// Ended, and never through fhevm.debugger. During play a detective only decrypts their own handles.
import { FhevmType } from "@fhevm/hardhat-plugin";
import type { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { ethers, fhevm } from "hardhat";

import type { CaseAndCluesHarness } from "../../types";

export const MODE = { Competition: 0, Mole: 1 } as const;
export const STATE = { None: 0, Drawing: 1, CaseDrawn: 2, Active: 3, Ended: 4 } as const;
export const MAX_SEAL_STEPS = 12;

export interface Players {
  readonly deployer: HardhatEthersSigner;
  readonly detectives: readonly [HardhatEthersSigner, HardhatEthersSigner, HardhatEthersSigner];
  readonly outsider: HardhatEthersSigner;
}

export interface AclGrant {
  readonly account: string;
  readonly handle: string;
}

export interface StartedGame {
  readonly contract: CaseAndCluesHarness;
  readonly address: string;
  readonly gameId: bigint;
  readonly receipts: readonly import("ethers").TransactionReceipt[];
  readonly grants: readonly AclGrant[];
}

const ACL_EVENTS = new ethers.Interface([
  "event Allowed(address indexed caller, address indexed account, bytes32 handle)",
]);

export async function getPlayers(): Promise<Players> {
  const [deployer, d0, d1, d2, outsider] = await ethers.getSigners();
  if (deployer === undefined || d0 === undefined || d1 === undefined || d2 === undefined || outsider === undefined) {
    throw new Error("five signers expected");
  }
  return { deployer, detectives: [d0, d1, d2], outsider };
}

export async function deployHarness(
  deployer: HardhatEthersSigner,
): Promise<{ contract: CaseAndCluesHarness; address: string }> {
  const factory = await ethers.getContractFactory("CaseAndCluesHarness", deployer);
  const contract = (await factory.deploy()) as unknown as CaseAndCluesHarness;
  await contract.waitForDeployment();
  const address = await contract.getAddress();
  await fhevm.assertCoprocessorInitialized(contract, "CaseAndCluesHarness");
  return { contract, address };
}

export async function aclAddress(contractAddress: string): Promise<string> {
  return (await fhevm.getCoprocessorConfig(contractAddress)).ACLAddress;
}

/** ACL `Allowed` grants emitted in the given receipts by the ACL contract. */
export function aclGrants(receipts: readonly import("ethers").TransactionReceipt[], acl: string): AclGrant[] {
  const out: AclGrant[] = [];
  for (const receipt of receipts) {
    for (const log of receipt.logs) {
      if (log.address.toLowerCase() !== acl.toLowerCase()) continue;
      const parsed = ACL_EVENTS.parseLog({ topics: [...log.topics], data: log.data });
      if (parsed?.name !== "Allowed") continue;
      out.push({ account: String(parsed.args.account), handle: String(parsed.args.handle) });
    }
  }
  return out;
}

/** Creates a game and runs drawCase and every sealClues step until Active. */
export async function startGame(players: Players, mode: number): Promise<StartedGame> {
  const { contract, address } = await deployHarness(players.deployer);
  const addrs = players.detectives.map((d) => d.address) as [string, string, string];
  const receipts: import("ethers").TransactionReceipt[] = [];
  const push = async (tx: Promise<import("ethers").ContractTransactionResponse>): Promise<void> => {
    const receipt = await (await tx).wait();
    if (receipt === null) throw new Error("no receipt");
    receipts.push(receipt);
  };
  const gameId = await contract.createGame.staticCall(addrs, mode);
  await push(contract.createGame(addrs, mode));
  await push(contract.drawCase(gameId));
  for (let step = 0; step < MAX_SEAL_STEPS; step++) {
    if (Number(await contract.stateOf(gameId)) === STATE.Active) break;
    await push(contract.sealClues(gameId, step));
  }
  if (Number(await contract.stateOf(gameId)) !== STATE.Active) throw new Error("game did not reach Active");
  return { contract, address, gameId, receipts, grants: aclGrants(receipts, await aclAddress(address)) };
}

/** A detective decrypts one of their own euint8 handles. */
export async function decryptOwn(
  handle: string,
  contractAddress: string,
  signer: HardhatEthersSigner,
): Promise<number> {
  return Number(await fhevm.userDecryptEuint(FhevmType.euint8, handle, contractAddress, signer));
}
