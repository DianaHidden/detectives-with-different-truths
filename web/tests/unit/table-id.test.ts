// The new table's id comes from the mined TableCreated event, never from the simulation
//.
import { encodeAbiParameters, encodeEventTopics, type Address, type TransactionReceipt } from "viem";

type Log = TransactionReceipt["logs"][number];
import { describe, expect, it } from "vitest";

import { detectivesGameAbi } from "@/chain/abi";
import { ContractError } from "@/chain/errors";
import { tableIdFromReceipt } from "@/chain/sepolia/adapter";

const GAME = "0xb81d21AAF6169C43880a8f4c2B5fCdd60f3cEB0d" as Address;
const OTHER = "0x00000000000000000000000000000000000000c0" as Address;
const ME = "0x00000000000000000000000000000000000000a1" as Address;
const SOMEONE = "0x00000000000000000000000000000000000000b2" as Address;

function created(address: Address, tableId: bigint, creator: Address): Log {
  return {
    address,
    topics: encodeEventTopics({
      abi: detectivesGameAbi,
      eventName: "TableCreated",
      args: { tableId, creator },
    }) as Log["topics"],
    data: encodeAbiParameters([{ type: "uint8" }, { type: "uint32" }, { type: "uint8" }], [0, 900, 2]),
  } as Log;
}

describe("tableIdFromReceipt", () => {
  it("reads the id the contract assigned to my table", () => {
    const receipt = { blockNumber: 1n, logs: [created(OTHER, 99n, ME), created(GAME, 8n, ME)] };
    expect(tableIdFromReceipt(receipt, GAME, ME)).toBe(8n);
  });

  it("refuses a receipt without exactly one table of mine", () => {
    expect(() => tableIdFromReceipt({ blockNumber: 1n, logs: [created(GAME, 8n, SOMEONE)] }, GAME, ME)).toThrow(
      ContractError,
    );
    expect(() => tableIdFromReceipt({ blockNumber: 1n, logs: [] }, GAME, ME)).toThrow(ContractError);
  });
});
