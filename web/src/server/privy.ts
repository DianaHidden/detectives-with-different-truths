// Server only: verifies a Privy access token and reads the user's linked wallets (spec 003 req. 9, 20).
import { createRemoteJWKSet, jwtVerify } from "jose";
import { getAddress, isAddress, type Address } from "viem";

const appId = () => process.env.NEXT_PUBLIC_PRIVY_APP_ID ?? "";
let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;

/** Returns the Privy user id (DID) of a valid access token for this app, or null. */
export async function verifyPrivyToken(token: string): Promise<string | null> {
  if (appId() === "" || token === "") return null;
  jwks ??= createRemoteJWKSet(new URL(`https://auth.privy.io/api/v1/apps/${appId()}/jwks.json`));
  try {
    const { payload } = await jwtVerify(token, jwks, { issuer: "privy.io", audience: appId() });
    return typeof payload.sub === "string" ? payload.sub : null;
  } catch {
    return null;
  }
}

interface PrivyLinkedAccount {
  type: string;
  address?: string;
  chain_type?: string;
  wallet_client_type?: string;
}

/** The Ethereum wallets linked to a Privy user (embedded and external). */
export async function linkedWallets(did: string): Promise<Address[]> {
  const secret = process.env.PRIVY_APP_SECRET ?? "";
  const res = await fetch(`https://auth.privy.io/api/v1/users/${encodeURIComponent(did)}`, {
    headers: {
      "privy-app-id": appId(),
      Authorization: `Basic ${Buffer.from(`${appId()}:${secret}`).toString("base64")}`,
    },
    cache: "no-store",
  });
  if (!res.ok) return [];
  const user = (await res.json()) as { linked_accounts?: PrivyLinkedAccount[] };
  lastLinked = (user.linked_accounts ?? []).map(
    (a) => `${a.type}/${a.chain_type ?? "-"}/${a.wallet_client_type ?? "-"}`,
  );
  return (user.linked_accounts ?? [])
    .filter(
      (a) => a.type === "wallet" && (a.chain_type ?? "ethereum") === "ethereum" && a.address && isAddress(a.address),
    )
    .map((a) => getAddress(a.address!));
}

let lastLinked: string[] = [];
/** Types of the last user's linked accounts (no addresses), for diagnosing a refused drip. */
export function lastLinkedTypes(): string[] {
  return lastLinked;
}

export function bearer(req: Request): string {
  const h = req.headers.get("authorization") ?? "";
  return h.startsWith("Bearer ") ? h.slice(7) : "";
}
