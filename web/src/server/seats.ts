// Server only: mirrors who sits where at a table from the chain into Supabase `seats` (spec 003 req. 20). Never
// trusts the caller: seats come from a confirmed receipt of the game contract or from contract views.
import { createClient } from "@supabase/supabase-js";
import { createPublicClient, http, type Address, type Hex } from "viem";
import { sepolia } from "viem/chains";

import { detectivesGameAbi } from "@/chain/abi";
import { deployment } from "@/chain/deployment";
import { seatsFromReceipt } from "@/chain/sepolia/adapter";
import { chatRoom } from "@/chat/room";
import { SEPOLIA_CHAIN_ID } from "@/game/constants";

function clients() {
  const rpc = process.env.SEPOLIA_RPC_URL;
  const sbUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const sbKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!rpc || !sbUrl || !sbKey) throw new Error("seats mirror is not configured");
  return {
    pub: createPublicClient({ chain: sepolia, transport: http(rpc) }),
    db: createClient(sbUrl, sbKey, { auth: { persistSession: false } }),
  };
}

const contract = deployment.address as Address;
type Row = { room: string; table_id: string; seat: number; address: string; created_block?: string };

export async function syncSeats(tableId: bigint, tx: Hex | null): Promise<void> {
  const { pub, db } = clients();
  if ((await pub.getChainId()) !== SEPOLIA_CHAIN_ID) throw new Error("not Sepolia");
  const room = chatRoom(contract, tableId);
  const rows: Row[] = [];
  if (tx !== null) {
    const receipt = await pub.getTransactionReceipt({ hash: tx });
    if (receipt.status === "success" && receipt.to?.toLowerCase() === contract.toLowerCase()) {
      for (const f of seatsFromReceipt(receipt, contract)) {
        if (f.tableId !== tableId) continue;
        rows.push({
          room,
          table_id: tableId.toString(),
          seat: f.seat,
          address: f.player.toLowerCase(),
          ...(f.created ? { created_block: f.block.toString() } : {}),
        });
      }
    }
  }
  const t = (await pub.readContract({
    address: contract,
    abi: detectivesGameAbi,
    functionName: "tableOf",
    args: [tableId],
  })) as readonly [Address, number, number, number, readonly Address[], readonly number[], number];
  if (t[6] === 7) {
    const d = (await pub.readContract({
      address: contract,
      abi: detectivesGameAbi,
      functionName: "detectivesOf",
      args: [tableId],
    })) as readonly Address[];
    d.forEach((address, seat) =>
      rows.push({ room, table_id: tableId.toString(), seat, address: address.toLowerCase() }),
    );
  } else if (t[6] & 1) {
    rows.push({ room, table_id: tableId.toString(), seat: 0, address: t[0].toLowerCase() });
  }
  for (const r of rows) {
    const { error } = await db.from("seats").upsert(r, { onConflict: "room,seat" });
    if (error) throw new Error(`seats: ${error.message}`);
  }
}

export async function readSeats(tableId: bigint): Promise<{ seats: (string | null)[]; createdBlock: string | null }> {
  const { db } = clients();
  const { data, error } = await db
    .from("seats")
    .select("seat, address, created_block")
    .eq("room", chatRoom(contract, tableId));
  if (error) throw new Error(`seats: ${error.message}`);
  const seats: (string | null)[] = [null, null, null];
  let createdBlock: string | null = null;
  for (const r of data ?? []) {
    seats[r.seat as number] = r.address as string;
    if (r.created_block != null) createdBlock = String(r.created_block);
  }
  return { seats, createdBlock };
}
