import type { Address } from "viem";
import { describe, expect, it, vi } from "vitest";

import { DEV_ACCOUNTS, StubAuth } from "@/auth/stub";
import { StubChat } from "@/chat/stub";
import { ChatRefused } from "@/chat/types";
import { stubDrip } from "@/drip/stub";

const [alice, bob, , dave] = DEV_ACCOUNTS;

describe("stub auth", () => {
  it("starts anonymous, chooses an account per tab, notifies, logs out", async () => {
    const auth = new StubAuth();
    expect(auth.getSession().status).toBe("anonymous");
    const fn = vi.fn();
    auth.subscribe(fn);
    auth.choose("Bob");
    expect(auth.getSession()).toEqual({
      status: "ready",
      address: bob.address,
      displayName: "Bob",
      signedInWith: "email",
    });
    expect(fn).toHaveBeenCalled();
    await auth.logout();
    expect(auth.getSession().status).toBe("anonymous");
    await auth.login();
    expect(auth.getSession().address).toBe(alice.address);
    expect(await auth.accessToken()).toBeNull();
  });
});

describe("stub chat", () => {
  const seated = async (_t: bigint, who: Address) => who !== dave.address;

  it("refuses a non-seated user", async () => {
    await expect(new StubChat(seated).join(1n, dave.address)).rejects.toBeInstanceOf(ChatRefused);
  });

  it("delivers and keeps plain-text messages with a length limit", async () => {
    const room = await new StubChat(seated).join(1n, alice.address);
    const got = vi.fn();
    room.onMessage(got);
    await room.send("  hello  ");
    await expect(room.send("")).rejects.toThrow();
    await expect(room.send("x".repeat(501))).rejects.toThrow();
    expect(got).toHaveBeenCalledTimes(1);
    const history = await room.history();
    expect(history.map((m) => [m.sender, m.body])).toEqual([[alice.address, "hello"]]);
    room.leave();
  });
});

describe("stub drip", () => {
  it("never sends", async () => {
    expect(await stubDrip.request(alice.address)).toEqual({ status: "not-needed" });
  });
});

describe("development accounts", () => {
  it("are valid, distinct addresses", async () => {
    const { isAddress } = await import("viem");
    for (const a of DEV_ACCOUNTS) expect(isAddress(a.address, { strict: false }), a.name).toBe(true);
    expect(new Set(DEV_ACCOUNTS.map((a) => a.address.toLowerCase())).size).toBe(4);
  });
});

describe("development account names", () => {
  it("match the stub accounts", async () => {
    const { DEV_ACCOUNT_NAMES } = await import("@/game/dev-accounts");
    expect([...DEV_ACCOUNT_NAMES]).toEqual(DEV_ACCOUNTS.map((a) => a.name));
  });
});
