// Spec 002 / T030-T031: one full game per mode on a deployed DetectivesGame, with three throwaway
// in-memory players (funded by the deployer with small amounts, swept back at the end).
// Principle I: nothing is decrypted during play except the public results. Only after the game has ended
// and the reveal (96 blocks after the ending) does every player decrypt their own clues and role card,
// so the script can check them against the revealed case (the full check deferred from spec 001).
// Prints public data only: gas, HCU, timings, outcomes and check results; never a key.
//   npm run sepolia:game    (= hardhat run scripts/sepolia-game.ts --network sepolia)
import { FhevmType } from "@fhevm/hardhat-plugin";
import type { ContractTransactionReceipt, ContractTransactionResponse, HDNodeWallet } from "ethers";
import * as fs from "fs";
import { ethers, fhevm, network } from "hardhat";
import * as path from "path";

import type { DetectivesGame } from "../types";
import { assertAllowedNetwork } from "./lib/network";
import { type Deal, dealMismatches } from "./lib/deal";
import { ScriptError, reportError } from "./lib/redact";

const MODE = { Competition: 0, Mole: 1 } as const;
const OUTCOME_NAMES = ["None", "HonestWin", "MoleWin", "TechnicalDraw", "NoWinner", "CompetitionWin", "Abandoned"];
const FINALITY = 96;
const FUND_GAS = 60_000_000n; // gas a player may need in both games, with margin

interface Row {
  readonly call: string;
  readonly gas: bigint;
  readonly hcu: number;
  readonly depth: number;
  readonly seconds: number;
}

function contractAddress(): string {
  const fromEnv = process.env.CONTRACT_ADDRESS ?? "";
  if (fromEnv !== "") return fromEnv;
  const file = path.resolve(__dirname, "..", "..", "deployments", `${network.name}.json`);
  return (JSON.parse(fs.readFileSync(file, "utf8")) as { address: string }).address;
}

function randomCode(): number {
  return Number(ethers.toBigInt(ethers.randomBytes(1)) % 64n);
}

async function main(): Promise<void> {
  await assertAllowedNetwork();
  await fhevm.initializeCLIApi();
  const [deployer] = await ethers.getSigners();
  if (deployer === undefined) throw new ScriptError("No deployer: set DEPLOYER_PRIVATE_KEY in .env");
  const address = contractAddress();
  if ((await ethers.provider.getCode(address)) === "0x") throw new ScriptError("No contract at the configured address");
  const game = (await ethers.getContractAt("DetectivesGame", address, deployer)) as unknown as DetectivesGame;
  const startBalance = await ethers.provider.getBalance(deployer.address);
  const rows: Row[] = [];
  const timings: string[] = [];

  const send = async (
    call: string,
    sent: Promise<ContractTransactionResponse>,
  ): Promise<ContractTransactionReceipt> => {
    const t0 = Date.now();
    const receipt = await (await sent).wait();
    if (receipt === null) throw new ScriptError("no receipt");
    const hcu = fhevm.computeTransactionHCU(receipt);
    rows.push({
      call,
      gas: receipt.gasUsed,
      hcu: hcu.globalHCU,
      depth: hcu.maxHCUDepth,
      seconds: (Date.now() - t0) / 1000,
    });
    return receipt;
  };

  // Three throwaway players, funded for both games.
  const fee = await ethers.provider.getFeeData();
  const price = fee.maxFeePerGas ?? fee.gasPrice ?? 1_000_000_000n;
  const fund = price * FUND_GAS;
  const players: HDNodeWallet[] = [0, 1, 2].map(() => ethers.Wallet.createRandom().connect(ethers.provider));
  for (const p of players) await (await deployer.sendTransaction({ to: p.address, value: fund })).wait();

  const results: string[] = [];
  let mismatches = 0;
  try {
    const encrypt = async (
      who: HDNodeWallet,
      value: number,
    ): Promise<{ handle: string; proof: string; seconds: number }> => {
      const t0 = Date.now();
      const input = await fhevm.createEncryptedInput(address, who.address).add8(value).encrypt();
      const handle = input.handles[0];
      if (handle === undefined) throw new ScriptError("no input handle");
      return {
        handle: ethers.hexlify(handle),
        proof: ethers.hexlify(input.inputProof),
        seconds: (Date.now() - t0) / 1000,
      };
    };

    /** createTable by player 0, joins by players 1 and 2 with per-seat invite keys, draw and seal. */
    const setUp = async (mode: number, timer: number, accusations: number): Promise<bigint> => {
      const keys = [ethers.Wallet.createRandom(), ethers.Wallet.createRandom()];
      const [p0, p1, p2] = players as [HDNodeWallet, HDNodeWallet, HDNodeWallet];
      const created = await send(
        "createTable",
        game.connect(p0).createTable(mode, timer, accusations, keys[0]!.address, keys[1]!.address),
      );
      const id = gameIdFromReceiptTable(game, created);
      const chainId = (await ethers.provider.getNetwork()).chainId;
      for (const [seat, key, who] of [
        [1, keys[0]!, p1],
        [2, keys[1]!, p2],
      ] as const) {
        const sig = await key.signTypedData(
          { name: "DetectivesGame", version: "1", chainId, verifyingContract: address },
          {
            Join: [
              { name: "tableId", type: "uint256" },
              { name: "seat", type: "uint8" },
              { name: "inviteVersion", type: "uint32" },
              { name: "player", type: "address" },
            ],
          },
          { tableId: id, seat, inviteVersion: 0, player: who.address },
        );
        await send(`joinTable(${seat})`, game.connect(who).joinTable(id, seat, sig));
      }
      await send("drawCase", game.drawCase(id));
      await send("sealClues", game.sealClues(id, 0));
      return id;
    };

    // ---------------------------------------------------------------------------------- Mole game
    const mole = await setUp(MODE.Mole, 1200, 1);
    const roundStart = Date.now();
    await send("openRound", game.connect(players[0]!).openRound(mole));
    const code = randomCode(); // all three agree on one code: result 1 or 2, so N = 1 ends the game
    for (const [i, who] of players.entries()) {
      const enc = await encrypt(who, code);
      timings.push(`submission encryption (seat ${i}): ${enc.seconds.toFixed(1)} s`);
      await send(`submit(${i})`, game.connect(who).submit(mole, 1, enc.handle, enc.proof));
    }
    const t0 = Date.now();
    const proof = await fhevm.publicDecrypt([await game.roundResultHandle(mole, 1)]);
    timings.push(`relayer public decryption of a round result: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    await send("proveRound", game.proveRound(mole, 1, proof.abiEncodedClearValues, proof.decryptionProof));
    timings.push(
      `full round (open, 3 submissions, relayer, proof): ${((Date.now() - roundStart) / 1000).toFixed(1)} s`,
    );

    // ---------------------------------------------------------------------------------- Competition game
    const comp = await setUp(MODE.Competition, 600, 0);
    for (const [i, who] of players.entries()) {
      if (Number(await game.stateOf(comp)) !== 3) break;
      const enc = await encrypt(who, randomCode());
      const accused = await send(`accuse(${i})`, game.connect(who).accuse(comp, enc.handle, enc.proof));
      // The id comes from this transaction's own event (RPC providers limit eth_getLogs ranges).
      const id = accusationIdFromReceipt(game, accused);
      const r = await fhevm.publicDecrypt([await game.accusationResultHandle(comp, id)]);
      await send(
        `resolveAccusation(${i})`,
        game.resolveAccusation(comp, id, r.abiEncodedClearValues, r.decryptionProof),
      );
    }
    if (Number(await game.stateOf(comp)) === 3) {
      const [, deadline] = await game.timingOf(comp);
      while ((await ethers.provider.getBlock("latest"))!.timestamp < Number(deadline)) await waitChain(15_000, 600);
      await send("finalize", game.finalize(comp));
    }

    // ---------------------------------------------------------------------------------- Finality, reveal, checks
    const ended = Date.now();
    for (const id of [mole, comp]) {
      const at = Number(await game.revealableAt(id));
      while ((await ethers.provider.getBlockNumber()) + 1 < at) await waitChain(30_000, 0);
    }
    timings.push(
      `finality wait (${FINALITY} blocks after the later ending): ${((Date.now() - ended) / 60_000).toFixed(1)} min`,
    );
    for (const [label, id, mode] of [
      ["Mole", mole, MODE.Mole],
      ["Competition", comp, MODE.Competition],
    ] as const) {
      await send(`reveal(${label})`, game.reveal(id));
      const found = await verify(game, address, id, mode, players);
      mismatches += found.length;
      const outcome = OUTCOME_NAMES[Number(await game.outcomeOf(id))];
      results.push(
        `${label} game ${id}: outcome ${outcome}; ` +
          (found.length === 0
            ? "all 12 clues and the role cards match the revealed case"
            : `${found.length} MISMATCH(ES): ${found.join("; ")}`),
      );
    }
  } finally {
    // Sweep the players' leftovers back to the deployer, whatever happened above.
    for (const p of players) {
      const bal = await ethers.provider.getBalance(p.address);
      const cost = price * 21_000n;
      if (bal > cost) {
        await (
          await p.sendTransaction({
            to: deployer.address,
            value: bal - cost,
            gasLimit: 21_000n,
            maxFeePerGas: price,
            maxPriorityFeePerGas: fee.maxPriorityFeePerGas ?? 0n,
          })
        ).wait();
      }
    }
  }
  const endBalance = await ethers.provider.getBalance(deployer.address);

  console.log(`\nDetectivesGame ${address} (${network.name})`);
  console.log("| call | gas | HCU (global) | HCU (depth) | wait |");
  console.log("|---|---|---|---|---|");
  for (const r of rows) console.log(`| ${r.call} | ${r.gas} | ${r.hcu} | ${r.depth} | ${r.seconds.toFixed(1)} s |`);
  for (const t of timings) console.log(`- ${t}`);
  for (const r of results) console.log(`- ${r}`);
  if (mismatches > 0) {
    console.error(`${mismatches} mismatch(es) against the revealed case`);
    process.exitCode = 1;
  }
  console.log(
    `- spent: ${ethers.formatEther(startBalance - endBalance)} ETH; balance ${ethers.formatEther(endBalance)} ETH`,
  );
}

function accusationIdFromReceipt(game: DetectivesGame, receipt: ContractTransactionReceipt): number {
  for (const log of receipt.logs) {
    const parsed = game.interface.parseLog({ topics: [...log.topics], data: log.data });
    if (parsed?.name === "Accused") return Number(parsed.args.accusationId as bigint);
  }
  throw new ScriptError("no Accused event (the accuser may have been eliminated by a leak)");
}

function gameIdFromReceiptTable(game: DetectivesGame, receipt: ContractTransactionReceipt): bigint {
  for (const log of receipt.logs) {
    const parsed = game.interface.parseLog({ topics: [...log.topics], data: log.data });
    if (parsed?.name === "TableCreated") return BigInt(parsed.args.tableId as bigint);
  }
  throw new ScriptError("no TableCreated");
}

/**
 * Waits for the chain: on Sepolia it sleeps while blocks arrive; on a local dry-run node (localhost),
 * where blocks only come with transactions, it advances time and mines instead.
 */
async function waitChain(ms: number, seconds: number): Promise<void> {
  if (network.name === "localhost") {
    if (seconds > 0) await ethers.provider.send("evm_increaseTime", [seconds]);
    await ethers.provider.send("hardhat_mine", [ethers.toQuantity(FINALITY)]);
    return;
  }
  await new Promise((resolve) => setTimeout(resolve, ms));
}

/** After the reveal: every player decrypts their own clues and role card; returns every mismatch. */
async function verify(
  game: DetectivesGame,
  address: string,
  id: bigint,
  mode: number,
  players: HDNodeWallet[],
): Promise<string[]> {
  const [hs, ht, hr] = await game.caseHandles(id);
  const caseValues: [number, number, number] = [0, 0, 0];
  for (const [k, h] of [hs, ht, hr].entries()) {
    caseValues[k] = Number(await fhevm.publicDecryptEuint(FhevmType.euint8, h));
  }
  const falseSlot = Number(await fhevm.publicDecryptEuint(FhevmType.euint8, await game.falseSlotHandle(id)));
  const categories: number[] = [];
  const clues: number[] = [];
  for (let slot = 0; slot < 12; slot++) {
    const owner = players[Math.floor(slot / 4)];
    if (owner === undefined) throw new ScriptError("player");
    categories.push(Number(await game.slotCategory(slot)));
    clues.push(Number(await fhevm.userDecryptEuint(FhevmType.euint8, await game.clueHandle(id, slot), address, owner)));
  }
  let mole: Deal["mole"];
  if (mode === MODE.Mole) {
    const seat = Number(await fhevm.publicDecryptEuint(FhevmType.euint8, await game.moleSeatHandle(id)));
    const cards: number[] = [];
    for (const [i, who] of players.entries()) {
      cards.push(
        Number(await fhevm.userDecryptEuint(FhevmType.euint8, await game.roleCardHandle(id, i), address, who)),
      );
    }
    mole = { seat, cards };
  }
  return dealMismatches({ caseValues, falseSlot, categories, clues, ...(mole === undefined ? {} : { mole }) });
}

main().catch((error: unknown) => {
  reportError(error);
  process.exitCode = 1;
});
