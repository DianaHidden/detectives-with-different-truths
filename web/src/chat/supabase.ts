// Table chat over Supabase Realtime (spec 003 req. 20; research R10). The player signs in to Supabase with their
// wallet (Sign in with Web3, SIWE); row-level security lets only the table's seated players read and write.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Address, Hex } from "viem";
import { createSiweMessage } from "viem/siwe";

import { SEPOLIA_CHAIN_ID } from "@/game/constants";

import { chatRoom } from "./room";

import {
  ChatRefused,
  ChatSignInFailed,
  MAX_MESSAGE_LENGTH,
  validateMessage,
  type ChatMessage,
  type ChatRoom,
  type ChatTransport,
} from "./types";

export interface MessageSigner {
  /** The wallet that signs: the chat signs in only with the wallet it was asked for. */
  address: Address;
  signMessage(message: string): Promise<Hex>;
}

interface Row {
  id: number;
  table_id: string | number;
  sender: string;
  body: string;
  created_at: string;
}

const toMessage = (r: Row): ChatMessage => ({
  id: String(r.id),
  tableId: BigInt(r.table_id),
  sender: r.sender as Address,
  body: r.body,
  createdAt: Date.parse(r.created_at),
});

/**
 * Takes a client out of use for good: closes its channels, ends its in-memory session and stops its token refresh
 * and listeners. Safe to call again, for a sign-in that landed after it.
 */
function retire(client: SupabaseClient): void {
  // All at once: stopping the auth timers and listeners never waits for the network.
  void client.removeAllChannels().catch(() => undefined);
  void client.auth.signOut({ scope: "local" }).catch(() => undefined);
  void client.auth.dispose().catch(() => undefined);
}

/** One chat session: its own Supabase client, held in this tab's memory only, for one wallet. */
interface Session {
  client: SupabaseClient;
  address: string;
}

/**
 * Chat sessions live in this tab's memory, one Supabase client per login: nothing
 * is stored between reloads or shared between tabs, so no session of an earlier player can come back, and a late
 * answer for an earlier login lands in a client that is no longer used. After a reload the player signs in to the
 * chat again (silently for embedded wallets).
 */
export class SupabaseChat implements ChatTransport {
  readonly kind = "supabase" as const;
  private current: Session | null = null;

  constructor(
    private readonly makeClient: () => SupabaseClient,
    private readonly signer: () => Promise<MessageSigner | null>,
    private readonly syncSeats: (tableId: bigint) => Promise<void>,
    private readonly contract: Address,
  ) {}

  private sessionFor(me: Address): Session {
    const address = me.toLowerCase();
    if (this.current?.address === address) return this.current;
    this.drop();
    this.current = { client: this.makeClient(), address };
    return this.current;
  }

  private drop(): void {
    const old = this.current;
    this.current = null;
    if (old !== null) retire(old.client);
  }

  private live(s: Session): void {
    if (this.current !== s) throw new ChatSignInFailed(); // logged out or another wallet meanwhile
  }

  /** Signs this wallet's session in with SIWE unless it already is. */
  private async ensureSession(s: Session, me: Address): Promise<void> {
    const { data } = await s.client.auth.getSession();
    if (data.session !== null) return; // a session of this client is always this wallet's
    this.live(s);
    const signer = await this.signer();
    this.live(s);
    if (signer === null) throw new ChatRefused();
    if (signer.address.toLowerCase() !== s.address) throw new ChatSignInFailed(); // never ask another wallet
    const message = createSiweMessage({
      domain: window.location.host,
      address: me,
      statement: "Sign in to the Detectives table chat. This costs nothing and sends no transaction.",
      uri: `${window.location.origin}/`, // Supabase matches it against the Redirect URLs, which need the slash
      version: "1",
      chainId: SEPOLIA_CHAIN_ID,
      nonce: crypto.randomUUID().replace(/-/g, "").slice(0, 16),
      issuedAt: new Date(),
    });
    const signature = await signer.signMessage(message);
    this.live(s);
    const { error } = await s.client.auth.signInWithWeb3({ chain: "ethereum", message, signature });
    if (error) throw new ChatSignInFailed();
    if (this.current !== s) {
      retire(s.client); // the sign-in landed after a logout: end it in that dropped client too
      throw new ChatSignInFailed();
    }
  }

  /** Ends the chat session of any wallet but `me`. */
  async keepOnly(me: Address): Promise<void> {
    if (this.current !== null && this.current.address !== me.toLowerCase()) this.drop();
  }

  async signOut(): Promise<void> {
    this.drop();
  }

  async join(tableId: bigint, me: Address): Promise<ChatRoom> {
    const s = this.sessionFor(me);
    await this.ensureSession(s, me);
    await this.syncSeats(tableId).catch(() => undefined);
    const room = chatRoom(this.contract, tableId);
    const seated = await s.client.rpc("is_seated_in", { p_room: room });
    if (seated.error || seated.data !== true) throw new ChatRefused();
    this.live(s);
    const listeners = new Set<(m: ChatMessage) => void>();
    const channel = s.client
      .channel(`chat-${tableId.toString()}-${crypto.randomUUID()}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages", filter: `room=eq.${room}` },
        (e) => {
          if (this.current === s) listeners.forEach((fn) => fn(toMessage(e.new as Row)));
        },
      )
      .subscribe();
    return {
      history: async () => {
        if (this.current !== s) return [];
        const { data } = await s.client.from("messages").select("*").eq("room", room).order("id").limit(500);
        return this.current === s ? ((data ?? []) as Row[]).map(toMessage) : [];
      },
      send: async (body) => {
        const problem = validateMessage(body);
        if (problem !== null) throw new Error(problem);
        if (this.current !== s) throw new Error("Your message was not sent.");
        const { error } = await s.client.from("messages").insert({
          room,
          table_id: tableId.toString(),
          sender: me.toLowerCase(),
          body: body.trim().slice(0, MAX_MESSAGE_LENGTH),
        });
        if (error) throw new Error("Your message was not sent.");
      },
      onMessage: (cb) => {
        listeners.add(cb);
        return () => listeners.delete(cb);
      },
      leave: () => void s.client.removeChannel(channel),
    };
  }
}
