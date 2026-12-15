// Shared fixtures for spec 002 contract tests (mock mode).
// Principle I (constitution 1.5.0): on the production contract no test learns the case, the mole seat or
// another player's card before the game is Ended; made-up cases exist only on the harness
// (drawCaseForTest). Invite keys are in-memory throwaway wallets.
import { FhevmType } from "@fhevm/hardhat-plugin";
import type { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import type { ContractTransactionReceipt, ContractTransactionResponse, HDNodeWallet, Wallet } from "ethers";
import { ethers, fhevm, network } from "hardhat";

import type { DetectivesGame, DetectivesGameHarness } from "../../types";
import { MODE, type Players, STATE, getPlayers } from "./game";

export { MODE, STATE, getPlayers, type Players };

export const OUTCOME = {
  None: 0,
  HonestWin: 1,
  MoleWin: 2,
  TechnicalDraw: 3,
  NoWinner: 4,
  CompetitionWin: 5,
  Abandoned: 6,
} as const;
export const ROUND = { None: 0, Open: 1, Waiting: 2, Resolved: 3, Annulled: 4 } as const;
export const ACC = { None: 0, Pending: 1, Resolved: 2, Cancelled: 3 } as const;
export const TIMER = { Competition: 900, Mole: 1500 } as const;
export const FINALITY_BLOCKS = 96;

export type Game = DetectivesGame | DetectivesGameHarness;

export interface Deployed<T extends Game> {
  readonly contract: T;
  readonly address: string;
}

export async function deployGame(deployer: HardhatEthersSigner): Promise<Deployed<DetectivesGame>> {
  const contract = (await (
    await ethers.getContractFactory("DetectivesGame", deployer)
  ).deploy()) as unknown as DetectivesGame;
  await contract.waitForDeployment();
  const address = await contract.getAddress();
  await fhevm.assertCoprocessorInitialized(contract, "DetectivesGame");
  return { contract, address };
}

export async function deployHarness(deployer: HardhatEthersSigner): Promise<Deployed<DetectivesGameHarness>> {
  const contract = (await (
    await ethers.getContractFactory("DetectivesGameHarness", deployer)
  ).deploy()) as unknown as DetectivesGameHarness;
  await contract.waitForDeployment();
  const address = await contract.getAddress();
  await fhevm.assertCoprocessorInitialized(contract, "DetectivesGameHarness");
  return { contract, address };
}

export async function wait(tx: Promise<ContractTransactionResponse>): Promise<ContractTransactionReceipt> {
  const receipt = await (await tx).wait();
  if (receipt === null) throw new Error("no receipt");
  return receipt;
}

/** Two fresh in-memory invite keys, one per free seat. */
export function inviteKeys(): [HDNodeWallet, HDNodeWallet] {
  return [ethers.Wallet.createRandom(), ethers.Wallet.createRandom()];
}

/** EIP-712 Join signature of a seat's invite key for `player`. */
export async function signJoin(
  key: HDNodeWallet | Wallet,
  contractAddress: string,
  tableId: bigint,
  seat: number,
  inviteVersion: number,
  player: string,
): Promise<string> {
  const chainId = (await ethers.provider.getNetwork()).chainId;
  return key.signTypedData(
    { name: "DetectivesGame", version: "1", chainId, verifyingContract: contractAddress },
    {
      Join: [
        { name: "tableId", type: "uint256" },
        { name: "seat", type: "uint8" },
        { name: "inviteVersion", type: "uint32" },
        { name: "player", type: "address" },
      ],
    },
    { tableId, seat, inviteVersion, player },
  );
}

/** Creates a table and returns its id (from TableCreated) and the two invite keys. */
export async function createTable(
  game: Deployed<Game>,
  creator: HardhatEthersSigner,
  mode: number,
  timerSeconds: number,
  accusations = 2,
): Promise<{ tableId: bigint; keys: [HDNodeWallet, HDNodeWallet] }> {
  const keys = inviteKeys();
  const receipt = await wait(
    game.contract.connect(creator).createTable(mode, timerSeconds, accusations, keys[0].address, keys[1].address),
  );
  let tableId: bigint | undefined;
  for (const log of receipt.logs) {
    const parsed = game.contract.interface.parseLog({ topics: [...log.topics], data: log.data });
    if (parsed?.name === "TableCreated") tableId = BigInt(parsed.args.tableId as bigint);
  }
  if (tableId === undefined) throw new Error("no TableCreated");
  return { tableId, keys };
}

export async function join(
  game: Deployed<Game>,
  tableId: bigint,
  seat: 1 | 2,
  key: HDNodeWallet | Wallet,
  player: HardhatEthersSigner,
  inviteVersion = 0,
): Promise<ContractTransactionReceipt> {
  const sig = await signJoin(key, game.address, tableId, seat, inviteVersion, player.address);
  return wait(game.contract.connect(player).joinTable(tableId, seat, sig));
}

export interface StartOptions {
  readonly timer?: number;
  readonly accusations?: number;
  /** Harness only: a made-up case chosen by the test (constitution 1.5.0). */
  readonly madeUpCase?: { suspect: number; tool: number; room: number; moleSeat: number };
}

/** Creates a table, seats the three detectives, draws (or sets, on the harness) the case and seals it. */
export async function startTable(
  game: Deployed<Game>,
  players: Players,
  mode: number,
  options: StartOptions = {},
): Promise<{ gameId: bigint; keys: [HDNodeWallet, HDNodeWallet] }> {
  const [d0, d1, d2] = players.detectives;
  const timer = options.timer ?? (mode === MODE.Mole ? TIMER.Mole : TIMER.Competition);
  const { tableId, keys } = await createTable(game, d0, mode, timer, options.accusations ?? 2);
  await join(game, tableId, 1, keys[0], d1);
  await join(game, tableId, 2, keys[1], d2);
  if (options.madeUpCase !== undefined) {
    const c = options.madeUpCase;
    await wait(
      (game.contract as DetectivesGameHarness).drawCaseForTest(tableId, c.suspect, c.tool, c.room, c.moleSeat),
    );
  } else {
    await wait(game.contract.drawCase(tableId));
  }
  await wait(game.contract.sealClues(tableId, 0));
  return { gameId: tableId, keys };
}

/** Case code 0..63 of a (suspect, tool, room) triple. */
export function caseCode(suspect: number, tool: number, room: number): number {
  return suspect * 16 + tool * 4 + room;
}

/** An encrypted euint8 input for `contractAddress`, bound to `user`. */
export async function encrypt8(
  contractAddress: string,
  user: HardhatEthersSigner,
  value: number,
): Promise<{ handle: string; proof: string }> {
  const input = await fhevm.createEncryptedInput(contractAddress, user.address).add8(value).encrypt();
  const first = input.handles[0];
  if (first === undefined) throw new Error("no handle");
  return { handle: ethers.hexlify(first), proof: ethers.hexlify(input.inputProof) };
}

/** Public decryption of one handle through the relayer API, with its proof. */
export async function publicProof(handle: string): Promise<{ clear: bigint; abi: string; proof: string }> {
  const result = await fhevm.publicDecrypt([handle]);
  const clear = result.clearValues[handle as `0x${string}`];
  const value = typeof clear === "boolean" ? (clear ? 1n : 0n) : BigInt(clear as bigint);
  return { clear: value, abi: result.abiEncodedClearValues, proof: result.decryptionProof };
}

/** Public decryption of an ebool handle. */
export async function publicBool(handle: string): Promise<boolean> {
  return fhevm.publicDecryptEbool(handle);
}

/** Public decryption of an euint8 handle. */
export async function publicUint8(handle: string): Promise<number> {
  return Number(await fhevm.publicDecryptEuint(FhevmType.euint8, handle));
}

/** Mines blocks until `reveal` is allowed (96 blocks after the ending). */
export async function mineToFinal(): Promise<void> {
  await network.provider.send("hardhat_mine", [ethers.toQuantity(FINALITY_BLOCKS)]);
}

/** Next block's timestamp, for time-bound steps. */
export async function setNextTime(timestamp: number): Promise<void> {
  await network.provider.send("evm_setNextBlockTimestamp", [timestamp]);
}

export async function latestTime(): Promise<number> {
  return (await ethers.provider.getBlock("latest"))?.timestamp ?? 0;
}

const ACL_VIEW = new ethers.Interface(["function isAllowedForDecryption(bytes32 handle) view returns (bool)"]);

export async function isPublic(acl: string, handle: string): Promise<boolean> {
  const view = new ethers.Contract(acl, ACL_VIEW, ethers.provider);
  return Boolean(await view.getFunction("isAllowedForDecryption")(handle));
}
