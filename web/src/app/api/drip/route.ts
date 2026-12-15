// POST /api/drip { address }: a small amount of Sepolia ETH, once per address, for the logged-in user's own wallet
// (spec 003 req. 9). Privy token required; the address must be one of the user's linked wallets.
import { getAddress, isAddress } from "viem";

import { dripConfig, runDrip, WrongChain } from "@/server/drip";
import { realDripDeps } from "@/server/drip-deps";
import { bearer, lastLinkedTypes, linkedWallets, verifyPrivyToken } from "@/server/privy";

export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<Response> {
  const did = await verifyPrivyToken(bearer(req));
  if (did === null) return Response.json({ error: "Log in first." }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { address?: unknown } | null;
  const raw = typeof body?.address === "string" ? body.address : "";
  if (!isAddress(raw)) return Response.json({ error: "Bad address." }, { status: 400 });
  const address = getAddress(raw);
  const mine = await linkedWallets(did);
  if (!mine.includes(address)) {
    console.warn(`drip refused: address not among ${mine.length} linked wallets (${lastLinkedTypes().join(", ")})`);
    return Response.json({ error: "Not your wallet." }, { status: 403 });
  }
  try {
    return Response.json(await runDrip(realDripDeps(), dripConfig(process.env), address));
  } catch (e) {
    if (e instanceof WrongChain) return Response.json({ error: "Wrong network." }, { status: 503 });
    console.error("drip failed");
    return Response.json({ error: "The drip is not available right now." }, { status: 503 });
  }
}
