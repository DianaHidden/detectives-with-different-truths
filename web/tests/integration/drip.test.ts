// Spike S4 and spec 003 req. 9 against the real Supabase project and Sepolia.
import { createClient } from "@supabase/supabase-js";
import { createPublicClient, createWalletClient, http, parseEther, type Address } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { describe, expect, it } from "vitest";

import { POST } from "@/app/api/drip/route";
import { dripConfig, runDrip } from "@/server/drip";
import { realDripDeps } from "@/server/drip-deps";

const fresh = () => privateKeyToAccount(generatePrivateKey());

describe("drips table and functions (Supabase)", () => {
  it("reserves once per address, gives back a failed reservation, and respects the cap", async () => {
    const d = realDripDeps();
    const a = fresh().address;
    expect(await d.reserve(a, 1n, parseEther("1000"))).toBe("reserved");
    expect(await d.reserve(a, 1n, parseEther("1000"))).toBe("already");
    await d.release(a);
    expect(await d.reserve(a, 1n, parseEther("1000"))).toBe("reserved");
    await d.release(a);
    expect(await d.reserve(fresh().address, 2n, 1n)).toBe("cap");
  });

  it("is closed to the public key: no rows, no functions", async () => {
    const pub = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      auth: { persistSession: false },
    });
    const { data } = await pub.from("drips").select("*").limit(1);
    expect(data ?? []).toEqual([]);
    const call = await pub.rpc("drip_reserve", {
      p_address: fresh().address,
      p_amount_wei: "1",
      p_daily_cap_wei: "100",
    });
    expect(call.error).not.toBeNull();
  });
});

describe("drip on Sepolia", () => {
  it("sends the configured amount once to a fresh wallet (and the test returns it)", async () => {
    const d = realDripDeps();
    expect(await d.chainId()).toBe(11155111);
    const cfg = dripConfig(process.env);
    const who = fresh();
    const first = await runDrip(d, cfg, who.address);
    expect(first.status).toBe("sent");
    expect(await d.balance(who.address)).toBe(cfg.amountWei);
    expect((await runDrip(d, cfg, who.address)).status).toBe("not-needed");

    // Return the test ETH to the drip wallet.
    const rpc = http(process.env.SEPOLIA_RPC_URL);
    const pub = createPublicClient({ chain: sepolia, transport: rpc });
    const wallet = createWalletClient({ account: who, chain: sepolia, transport: rpc });
    const fees = await pub.estimateFeesPerGas();
    const fee = 21_000n * fees.maxFeePerGas;
    const hash = await wallet.sendTransaction({
      to: d.dripWallet as Address,
      value: cfg.amountWei - fee,
      gas: 21_000n,
      maxFeePerGas: fees.maxFeePerGas,
      maxPriorityFeePerGas: fees.maxPriorityFeePerGas,
    });
    await pub.waitForTransactionReceipt({ hash });
  });
});

describe("POST /api/drip", () => {
  it("refuses a request without a valid Privy token", async () => {
    const body = JSON.stringify({ address: fresh().address });
    const none = await POST(new Request("http://localhost/api/drip", { method: "POST", body }));
    expect(none.status).toBe(401);
    const fake = await POST(
      new Request("http://localhost/api/drip", {
        method: "POST",
        body,
        headers: { authorization: "Bearer eyJhbGciOiJFUzI1NiJ9.e30.x" },
      }),
    );
    expect(fake.status).toBe(401);
  });
});
