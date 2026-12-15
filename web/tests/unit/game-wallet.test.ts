// Every game action is played by the Game Wallet; a personal wallet only logs in (owner decision 2026-12-15).
import { describe, expect, it, vi } from "vitest";

import { GAME_WALLET_WAIT_MS, PrivyAuth, type PrivyWalletLike } from "@/auth/privy";

const wallet = (address: string, walletClientType: string): PrivyWalletLike => ({
  address,
  walletClientType,
  switchChain: async () => undefined,
  getEthereumProvider: async () => ({ request: async () => null }),
});
const base = {
  ready: true,
  authenticated: true,
  walletsReady: true,
  login: () => undefined,
  logout: async () => undefined,
  getAccessToken: async () => null,
};
const OWN = "0x00000000000000000000000000000000000000a1";
const GAME = "0x00000000000000000000000000000000000000b2";

describe("Game Wallet only", () => {
  it("plays from the Game Wallet even when a personal wallet logged in and comes first", () => {
    const auth = new PrivyAuth();
    auth.update({ ...base, signedInWithWallet: true, wallets: [wallet(OWN, "metamask"), wallet(GAME, "privy")] });
    expect(auth.getSession()).toMatchObject({ status: "ready", address: GAME, signedInWith: "wallet" });
    expect(auth.activeWallet()?.address).toBe(GAME);
  });

  it("never plays from a personal wallet: without a Game Wallet the session waits, then offers to try again", () => {
    vi.useFakeTimers();
    try {
      const auth = new PrivyAuth();
      const createWallet = vi.fn(async () => undefined);
      auth.update({ ...base, signedInWithWallet: true, wallets: [wallet(OWN, "metamask")], createWallet });
      expect(auth.getSession()).toMatchObject({ status: "loading", gameWallet: "creating" });
      expect(auth.activeWallet()).toBeNull();
      vi.advanceTimersByTime(GAME_WALLET_WAIT_MS + 1);
      expect(auth.getSession()).toMatchObject({ status: "loading", gameWallet: "missing" });
      void auth.retryGameWallet();
      expect(createWallet).toHaveBeenCalledTimes(1);
      expect(auth.getSession().gameWallet).toBe("creating");
    } finally {
      vi.useRealTimers();
    }
  });

  it("asks for the Game Wallet at once after an email login, once, and leaves a wallet login to Privy", () => {
    const createWallet = vi.fn(async () => undefined);
    const email = new PrivyAuth();
    email.update({ ...base, wallets: [], createWallet });
    email.update({ ...base, wallets: [], createWallet }); // a re-render while still waiting
    email.update({ ...base, walletsReady: false, wallets: [], createWallet }); // Privy's wallet list flickers
    email.update({ ...base, wallets: [], createWallet });
    expect(createWallet).toHaveBeenCalledTimes(1);
    expect(email.getSession()).toMatchObject({ status: "loading", gameWallet: "creating" });
    email.update({ ...base, wallets: [wallet(GAME, "privy")], createWallet });
    expect(email.getSession()).toMatchObject({ status: "ready", address: GAME });

    const failing = vi.fn(async () => Promise.reject(new Error("already has a wallet")));
    const second = new PrivyAuth();
    expect(() => second.update({ ...base, wallets: [], createWallet: failing })).not.toThrow();

    // a personal-wallet login whose profile also has an email: Privy's dialog creates the wallet, we do not
    const linked = vi.fn(async () => undefined);
    const both = new PrivyAuth();
    both.update({ ...base, authenticated: false, wallets: [], createWallet: linked });
    void both.loginWithWallet();
    both.update({ ...base, wallets: [wallet(OWN, "metamask")], createWallet: linked });
    expect(linked).not.toHaveBeenCalled();

    const viaWallet = vi.fn(async () => undefined);
    const personal = new PrivyAuth();
    personal.update({ ...base, signedInWithWallet: true, wallets: [wallet(OWN, "metamask")], createWallet: viaWallet });
    expect(viaWallet).not.toHaveBeenCalled();
  });

  it("ignores a wallet that is connected in the browser but not linked to this user", () => {
    const auth = new PrivyAuth();
    auth.update({ ...base, wallets: [{ ...wallet(GAME, "privy"), linked: false }] });
    expect(auth.activeWallet()).toBeNull();
  });

  it("logs in with an email code through Privy's headless flow", async () => {
    const auth = new PrivyAuth();
    const sendEmailCode = vi.fn(async () => undefined);
    const loginWithEmailCode = vi.fn(async () => undefined);
    auth.update({ ...base, authenticated: false, wallets: [], sendEmailCode, loginWithEmailCode });
    await auth.email.sendCode("lea@example.org");
    await auth.email.verify("123456");
    expect(sendEmailCode).toHaveBeenCalledWith("lea@example.org");
    expect(loginWithEmailCode).toHaveBeenCalledWith("123456");
  });

  it("ends a retry whose createWallet never returns as missing again (review 006)", async () => {
    vi.useFakeTimers();
    try {
      const auth = new PrivyAuth();
      auth.update({ ...base, wallets: [], createWallet: () => new Promise(() => undefined) });
      vi.advanceTimersByTime(GAME_WALLET_WAIT_MS + 1);
      const retry = auth.retryGameWallet().catch((e: unknown) => e);
      expect(auth.getSession().gameWallet).toBe("creating");
      await vi.advanceTimersByTimeAsync(GAME_WALLET_WAIT_MS + 1);
      expect(await retry).toBeInstanceOf(Error);
      expect(auth.getSession().gameWallet).toBe("missing");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("one Game Wallet request per login, also across a reload", () => {
  it("does not ask again after a reload of an unfinished email login, and asks again after a logout", () => {
    const createWallet = vi.fn(async () => undefined);
    const first = new PrivyAuth();
    first.update({ ...base, wallets: [], createWallet });
    expect(createWallet).toHaveBeenCalledTimes(1);
    // the page reloads: a new object, Privy not ready yet, then the same session without a wallet
    const reloaded = new PrivyAuth();
    reloaded.update({ ...base, ready: false, authenticated: false, wallets: [], createWallet });
    reloaded.update({ ...base, wallets: [], createWallet });
    expect(createWallet).toHaveBeenCalledTimes(1);
    reloaded.update({ ...base, authenticated: false, wallets: [], createWallet }); // a logout
    reloaded.update({ ...base, wallets: [], createWallet }); // the next login
    expect(createWallet).toHaveBeenCalledTimes(2);
  });
});
