// The wallet handed to the adapter is still the active one after the provider was fetched
//.
import { describe, expect, it } from "vitest";

import { PrivyAuth, type PrivyWalletLike } from "@/auth/privy";

const wallet = (address: string, onProvider?: () => void): PrivyWalletLike => ({
  address,
  walletClientType: "privy",
  switchChain: async () => undefined,
  getEthereumProvider: async () => {
    onProvider?.();
    return { request: async () => null };
  },
});

describe("PrivyAuth.walletClient", () => {
  it("hands out nothing when the active wallet changed while the provider was fetched", async () => {
    const auth = new PrivyAuth();
    const base = {
      ready: true,
      authenticated: true,
      login: () => undefined,
      logout: async () => undefined,
      getAccessToken: async () => null,
    };
    const b = wallet("0x00000000000000000000000000000000000000b2");
    const a = wallet("0x00000000000000000000000000000000000000a1", () => auth.update({ ...base, wallets: [b] }));
    auth.update({ ...base, wallets: [a] });
    expect(await auth.walletClient()).toBeNull();
    expect((await auth.walletClient())?.account?.address.toLowerCase()).toBe(b.address);
  });
});

describe("PrivyAuth guarded provider", () => {
  it("refuses to sign or send once another wallet is active, however late the request comes (round 4)", async () => {
    const auth = new PrivyAuth();
    const sent: string[] = [];
    const base = {
      ready: true,
      authenticated: true,
      login: () => undefined,
      logout: async () => undefined,
      getAccessToken: async () => null,
    };
    const a: PrivyWalletLike = {
      address: "0x00000000000000000000000000000000000000a1",
      walletClientType: "privy",
      switchChain: async () => undefined,
      getEthereumProvider: async () => ({
        request: async ({ method }: { method: string }) => {
          sent.push(method);
          return method === "eth_chainId" ? "0xaa36a7" : "0x01";
        },
      }),
    };
    auth.update({ ...base, wallets: [a] });
    const client = (await auth.walletClient())!;
    expect(await client.request({ method: "eth_chainId" })).toBe("0xaa36a7");
    auth.update({ ...base, wallets: [wallet("0x00000000000000000000000000000000000000b2")] });
    await expect(
      client.request({ method: "eth_sendTransaction", params: [{ from: a.address as `0x${string}` }] } as never),
    ).rejects.toThrow(/WalletChanged/);
    expect(sent).not.toContain("eth_sendTransaction");
  });
});

describe("PrivyAuth generations (round 5)", () => {
  it("stops a wallet handed out before a logout, even after logging in again with the same wallet", async () => {
    const auth = new PrivyAuth();
    const base = {
      ready: true,
      login: () => undefined,
      logout: async () => undefined,
      getAccessToken: async () => null,
    };
    const sent: string[] = [];
    const a: PrivyWalletLike = {
      address: "0x00000000000000000000000000000000000000a1",
      walletClientType: "privy",
      switchChain: async () => undefined,
      getEthereumProvider: async () => ({
        request: async ({ method }: { method: string }) => {
          sent.push(method);
          return "0x01";
        },
      }),
    };
    auth.update({ ...base, authenticated: true, wallets: [a] });
    const old = (await auth.walletClient())!;
    auth.update({ ...base, authenticated: false, wallets: [] });
    auth.update({ ...base, authenticated: true, wallets: [a] });
    for (const method of ["eth_sendTransaction", "wallet_sendTransaction"])
      await expect(old.request({ method, params: [{}] } as never)).rejects.toThrow(/WalletChanged/);
    expect(sent).toEqual([]);
  });
});
