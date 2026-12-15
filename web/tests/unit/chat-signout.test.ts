// Chat sessions live in the tab's memory, one Supabase client per login: a late answer for an earlier login can
// never bring its session back, and another wallet is never asked to sign.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Address, Hex } from "viem";
import { describe, expect, it, vi } from "vitest";

import { SupabaseChat, type MessageSigner } from "@/chat/supabase";

const A = "0x00000000000000000000000000000000000000a1" as Address;
const B = "0x00000000000000000000000000000000000000b2" as Address;
const GAME = "0xb81d21AAF6169C43880a8f4c2B5fCdd60f3cEB0d" as Address;

function clients() {
  const made: {
    session: unknown;
    signIn: ReturnType<typeof vi.fn>;
    dispose: ReturnType<typeof vi.fn>;
    reads: number;
  }[] = [];
  const make = () => {
    const state = { session: null as unknown, signIn: vi.fn(), dispose: vi.fn(async () => undefined), reads: 0 };
    state.signIn.mockImplementation(async () => {
      state.session = { user: {} };
      return { error: null };
    });
    made.push(state);
    const channel = { on: () => channel, subscribe: () => channel };
    return {
      auth: {
        getSession: async () => ({ data: { session: state.session } }),
        signInWithWeb3: state.signIn,
        signOut: async () => {
          state.session = null;
          return { error: null };
        },
        dispose: state.dispose,
      },
      from: () => {
        state.reads++;
        const q = { select: () => q, eq: () => q, order: () => q, limit: async () => ({ data: [] }) };
        return q;
      },
      rpc: async () => ({ data: true, error: null }),
      channel: () => channel,
      removeChannel: async () => "ok",
      removeAllChannels: async () => [],
    } as unknown as SupabaseClient;
  };
  return { made, make };
}

const signerFor = (address: Address, sign = async () => "0xsig" as Hex): MessageSigner => ({
  address,
  signMessage: sign,
});

describe("chat sessions per login", () => {
  it("drops a sign-in whose signature arrives after the logout", async () => {
    const { made, make } = clients();
    let release: (s: Hex) => void = () => undefined;
    const signer = signerFor(A, () => new Promise<Hex>((r) => (release = r)));
    const chat = new SupabaseChat(
      make,
      async () => signer,
      async () => undefined,
      GAME,
    );
    const joining = chat.join(1n, A);
    await vi.waitFor(() => expect(made).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 0));
    await chat.signOut();
    release("0xsig");
    await expect(joining).rejects.toThrow();
    expect(made[0]!.signIn).not.toHaveBeenCalled();
  });

  it("keeps a late sign-in in the dropped client: the next login starts clean", async () => {
    const { made, make } = clients();
    const holder: { chat?: SupabaseChat } = {};
    const chat = (holder.chat = new SupabaseChat(
      make,
      async () => signerFor(A),
      async () => undefined,
      GAME,
    ));
    const first = chat.join(1n, A);
    await vi.waitFor(() => expect(made).toHaveLength(1));
    made[0]!.signIn.mockImplementation(async () => {
      void holder.chat!.signOut(); // logout during the sign-in request
      made[0]!.session = { user: {} }; // the sign-in still lands, in the old client
      return { error: null };
    });
    await expect(first).rejects.toThrow();
    const second = new SupabaseChat(
      make,
      async () => signerFor(B),
      async () => undefined,
      GAME,
    );
    await second.join(1n, B);
    expect(made[1]!.signIn).toHaveBeenCalledTimes(1); // B signed in for itself; nothing of A was reused
  });

  it("never asks another wallet to sign", async () => {
    const { made, make } = clients();
    const sign = vi.fn(async () => "0xsig" as Hex);
    const chat = new SupabaseChat(
      make,
      async () => signerFor(B, sign),
      async () => undefined,
      GAME,
    );
    await expect(chat.join(1n, A)).rejects.toThrow();
    expect(sign).not.toHaveBeenCalled();
    expect(made[0]!.signIn).not.toHaveBeenCalled();
  });

  it("starts a new client for another wallet and drops the old one", async () => {
    const { made, make } = clients();
    let who = A;
    const chat = new SupabaseChat(
      make,
      async () => signerFor(who),
      async () => undefined,
      GAME,
    );
    await chat.join(1n, A);
    await chat.join(1n, A);
    expect(made).toHaveLength(1); // same wallet, same session
    await chat.keepOnly(B);
    who = B;
    await chat.join(1n, B);
    expect(made).toHaveLength(2);
  });

  it("retires a dropped client: its room reads nothing and its auth is disposed (round 6)", async () => {
    const { made, make } = clients();
    const chat = new SupabaseChat(
      make,
      async () => signerFor(A),
      async () => undefined,
      GAME,
    );
    const room = await chat.join(1n, A);
    await chat.signOut();
    expect(await room.history()).toEqual([]);
    expect(made[0]!.reads).toBe(0);
    await vi.waitFor(() => expect(made[0]!.dispose).toHaveBeenCalled());
    expect(made[0]!.session).toBeNull();
  });
});
