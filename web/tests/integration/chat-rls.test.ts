// Spike S3 and spec 003 req. 20 against the real Supabase project: Sign in with Web3 sessions, row-level security on
// messages, and Realtime delivery only to seated players. An outsider (also logged in) can neither read nor write.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { createSiweMessage } from "viem/siwe";
import type { Address } from "viem";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { deployment } from "@/chain/deployment";
import { chatRoom } from "@/chat/room";

const url = () => process.env.NEXT_PUBLIC_SUPABASE_URL!;
const anonKey = () => process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const admin = () => createClient(url(), process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

interface Player {
  account: PrivateKeyAccount;
  db: SupabaseClient;
  userId: string;
}

async function signIn(account: PrivateKeyAccount): Promise<Player> {
  const db = createClient(url(), anonKey(), { auth: { persistSession: false, autoRefreshToken: false } });
  const message = createSiweMessage({
    domain: "localhost:3000",
    address: account.address,
    statement: "Sign in to the Detectives table chat.",
    uri: "http://localhost:3000/",
    version: "1",
    chainId: 11155111,
    nonce: Math.random().toString(36).slice(2, 12),
    issuedAt: new Date(),
  });
  const { data, error } = await db.auth.signInWithWeb3({
    chain: "ethereum",
    message,
    signature: await account.signMessage({ message }),
  });
  if (error) throw error;
  return { account, db, userId: data.user!.id };
}

const TABLE = 900_000_000 + Math.floor(Math.random() * 1_000_000);
const ROOM = chatRoom(deployment.address as Address, BigInt(TABLE));
const OTHER_ROOM = chatRoom("0x00000000000000000000000000000000000000c0", BigInt(TABLE)); // same id, other deployment
let a: Player, b: Player, x: Player;

beforeAll(async () => {
  [a, b, x] = await Promise.all([
    signIn(privateKeyToAccount(generatePrivateKey())),
    signIn(privateKeyToAccount(generatePrivateKey())),
    signIn(privateKeyToAccount(generatePrivateKey())),
  ]);
  const third = privateKeyToAccount(generatePrivateKey()).address;
  const { error } = await admin()
    .from("seats")
    .insert(
      [a.account.address, b.account.address, third].map((address, seat) => ({
        room: ROOM,
        table_id: TABLE,
        seat,
        address: address.toLowerCase(),
      })),
    );
  if (error) throw error;
});

afterAll(async () => {
  const db = admin();
  await db.from("messages").delete().eq("room", ROOM);
  await db.from("seats").delete().eq("room", ROOM);
  for (const p of [a, b, x]) if (p) await db.auth.admin.deleteUser(p.userId);
});

describe("chat row-level security (S3)", () => {
  it("a seated player writes as themself; reading works for seated players only", async () => {
    const me = a.account.address.toLowerCase();
    expect(
      (await a.db.from("messages").insert({ room: ROOM, table_id: TABLE, sender: me, body: "hello table" })).error,
    ).toBeNull();
    const seen = await b.db.from("messages").select("sender, body").eq("room", ROOM);
    expect(seen.data).toEqual([{ sender: me, body: "hello table" }]);
    const outsider = await x.db.from("messages").select("*").eq("room", ROOM);
    expect(outsider.data ?? []).toEqual([]);
    const anon = await createClient(url(), anonKey(), { auth: { persistSession: false } })
      .from("messages")
      .select("*")
      .eq("room", ROOM);
    expect(anon.data ?? []).toEqual([]);
  });

  it("refuses an outsider's message, a message in someone else's name, and an over-long message", async () => {
    expect(
      (
        await x.db
          .from("messages")
          .insert({ room: ROOM, table_id: TABLE, sender: x.account.address.toLowerCase(), body: "let me in" })
      ).error,
    ).not.toBeNull();
    expect(
      (
        await a.db
          .from("messages")
          .insert({ room: ROOM, table_id: TABLE, sender: b.account.address.toLowerCase(), body: "spoof" })
      ).error,
    ).not.toBeNull();
    expect(
      (
        await a.db
          .from("messages")
          .insert({ room: ROOM, table_id: TABLE, sender: a.account.address.toLowerCase(), body: "x".repeat(501) })
      ).error,
    ).not.toBeNull();
  });

  it("is one room per deployment: the same table id of another contract is closed", async () => {
    const write = await a.db
      .from("messages")
      .insert({ room: OTHER_ROOM, table_id: TABLE, sender: a.account.address.toLowerCase(), body: "wrong room" });
    expect(write.error).not.toBeNull();
    expect((await a.db.rpc("is_seated_in", { p_room: OTHER_ROOM })).data).toBe(false);
    expect((await a.db.rpc("is_seated_in", { p_room: ROOM })).data).toBe(true);
  });

  it("cannot read seats or edit messages", async () => {
    expect((await a.db.from("seats").select("*").eq("room", ROOM)).data ?? []).toEqual([]);
    const upd = await a.db.from("messages").update({ body: "edited" }).eq("room", ROOM).select();
    expect(upd.data ?? []).toEqual([]);
  });

  it("Realtime delivers a new message to a seated player and not to the outsider", async () => {
    const got = { b: [] as string[], x: [] as string[] };
    const subscribe = (p: Player, into: string[]) =>
      new Promise<() => void>((resolve, reject) => {
        void p.db.realtime.setAuth();
        const ch = p.db
          .channel(`t-${TABLE}-${Math.random()}`)
          .on(
            "postgres_changes",
            { event: "INSERT", schema: "public", table: "messages", filter: `room=eq.${ROOM}` },
            (e) => into.push(String((e.new as { body: string }).body)),
          )
          .subscribe((status) => {
            if (status === "SUBSCRIBED") resolve(() => void p.db.removeChannel(ch));
            if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") reject(new Error(status));
          });
      });
    const offB = await subscribe(b, got.b);
    const offX = await subscribe(x, got.x);
    await new Promise((r) => setTimeout(r, 1500));
    await a.db
      .from("messages")
      .insert({ room: ROOM, table_id: TABLE, sender: a.account.address.toLowerCase(), body: "realtime ping" });
    for (let i = 0; i < 40 && got.b.length === 0; i++) await new Promise((r) => setTimeout(r, 250));
    await new Promise((r) => setTimeout(r, 2000));
    offB();
    offX();
    expect(got.b).toEqual(["realtime ping"]);
    expect(got.x).toEqual([]);
  });
});
