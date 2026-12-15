// Server only: the real drip dependencies — Sepolia through the private SEPOLIA_RPC_URL, the drip wallet from
// DRIP_WALLET_PRIVATE_KEY and the drips table through the Supabase secret key. Never imported by client code.
import { createClient } from "@supabase/supabase-js";
import { createPublicClient, createWalletClient, http, keccak256, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";

import { LEASE_SECONDS, type DripDeps } from "./drip";

export function realDripDeps(): DripDeps {
  const rpc = process.env.SEPOLIA_RPC_URL;
  const key = process.env.DRIP_WALLET_PRIVATE_KEY as Hex | undefined;
  const sbUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const sbKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!rpc || !key || !sbUrl || !sbKey) throw new Error("drip is not configured");
  const account = privateKeyToAccount(key);
  const pub = createPublicClient({ chain: sepolia, transport: http(rpc) });
  const wallet = createWalletClient({ account, chain: sepolia, transport: http(rpc) });
  const db = createClient(sbUrl, sbKey, { auth: { persistSession: false } });
  const rpcCall = async <T>(fn: string, args: Record<string, unknown>): Promise<T> => {
    const { data, error } = await db.rpc(fn, args);
    if (error) throw new Error(`drips: ${error.message}`);
    return data as T;
  };
  return {
    chainId: () => pub.getChainId(),
    balance: (a: Address) => pub.getBalance({ address: a }),
    dripWallet: account.address,
    reserve: (a, amount, cap) =>
      rpcCall("drip_reserve", { p_address: a, p_amount_wei: amount.toString(), p_daily_cap_wei: cap.toString() }),
    record: (a, tx) => rpcCall("drip_record", { p_address: a, p_tx_hash: tx }),
    release: (a, tx) => rpcCall("drip_release", { p_address: a, p_tx_hash: tx ?? null }),
    lease: (holder) => rpcCall<boolean>("drip_lease_acquire", { p_holder: holder, p_seconds: LEASE_SECONDS }),
    unlease: (holder) => rpcCall("drip_lease_release", { p_holder: holder }),
    async sign(to, amount) {
      const nonce = await pub.getTransactionCount({ address: account.address, blockTag: "pending" });
      const request = await wallet.prepareTransactionRequest({ to, value: amount, nonce });
      const raw = await wallet.signTransaction(request);
      return { hash: keccak256(raw), raw };
    },
    async broadcast(raw) {
      await wallet.sendRawTransaction({ serializedTransaction: raw });
    },
    async confirm(hash, to, amount) {
      const receipt = await pub.waitForTransactionReceipt({ hash, timeout: 90_000 });
      if (receipt.status !== "success" || receipt.transactionHash.toLowerCase() !== hash.toLowerCase()) return false;
      const t = await pub.getTransaction({ hash });
      return (
        t.from.toLowerCase() === account.address.toLowerCase() &&
        t.to?.toLowerCase() === to.toLowerCase() &&
        t.value === amount
      );
    },
  };
}
