// Browser client of POST /api/drip (spec 003 req. 9).
import type { Address } from "viem";

import type { DripClient, DripStatus } from "./types";

export function httpDrip(accessToken: () => Promise<string | null>): DripClient {
  return {
    kind: "http",
    async request(address: Address) {
      const token = await accessToken();
      const res = await fetch("/api/drip", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token ?? ""}` },
        body: JSON.stringify({ address }),
      });
      if (!res.ok) throw new Error(`drip: ${res.status}`);
      return (await res.json()) as { status: DripStatus; tx?: `0x${string}` };
    },
  };
}
