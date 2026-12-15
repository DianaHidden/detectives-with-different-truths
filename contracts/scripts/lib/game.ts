// Review 001-codex-contract, finding 4: a script takes its game id from the GameCreated event of its own
// transaction (not from a staticCall prediction, which another creator can overtake) and checks that the
// event names this contract, these detectives and this mode before it pays for anything else.
import type { ContractTransactionReceipt, Interface } from "ethers";

import { ScriptError } from "./redact";

export interface GameCreatedCheck {
  readonly contractAddress: string;
  readonly detectives: readonly [string, string, string];
  readonly mode: number;
}

export function gameIdFromReceipt(
  iface: Interface,
  receipt: ContractTransactionReceipt,
  want: GameCreatedCheck,
): bigint {
  const found: bigint[] = [];
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== want.contractAddress.toLowerCase()) continue;
    const parsed = iface.parseLog({ topics: [...log.topics], data: log.data });
    if (parsed?.name !== "GameCreated") continue;
    const detectives = (parsed.args.detectives as string[]).map((a) => a.toLowerCase());
    const same = detectives.every((a, i) => a === want.detectives[i]?.toLowerCase());
    if (!same) throw new ScriptError("GameCreated names other detectives");
    if (Number(parsed.args.mode) !== want.mode) throw new ScriptError("GameCreated names another mode");
    found.push(BigInt(parsed.args.gameId as bigint));
  }
  if (found.length !== 1 || found[0] === undefined)
    throw new ScriptError(`expected one GameCreated, found ${found.length}`);
  return found[0];
}
