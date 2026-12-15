// Browser client of /api/seats (the server's mirror of who sits where).
import type { Address, Hex } from "viem";

import type { SeatSource } from "./adapter";

export const httpSeatSource: SeatSource = {
  async get(tableId) {
    const res = await fetch(`/api/seats?table=${tableId.toString()}`, { cache: "no-store" });
    if (!res.ok) return null;
    const j = (await res.json()) as { seats: (string | null)[]; createdBlock: string | null };
    return {
      seats: [0, 1, 2].map((i) => (j.seats[i] ?? null) as Address | null) as [
        Address | null,
        Address | null,
        Address | null,
      ],
      createdBlock: j.createdBlock === null ? null : BigInt(j.createdBlock),
    };
  },
  async record(tableId: bigint, tx: Hex) {
    await fetch("/api/seats", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ tableId: tableId.toString(), tx }),
    });
  },
};
