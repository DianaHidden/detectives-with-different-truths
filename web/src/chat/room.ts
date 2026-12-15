// A chat room is one table of one contract deployment on Sepolia (supabase/migrations/0006_chat_room.sql).
import type { Address } from "viem";

import { SEPOLIA_CHAIN_ID } from "@/game/constants";

export function chatRoom(contract: Address, tableId: bigint): string {
  return `${SEPOLIA_CHAIN_ID}:${contract.toLowerCase()}:${tableId.toString()}`;
}
