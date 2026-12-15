// Development chat (contracts/game-adapter.md): one BroadcastChannel and a localStorage history per table.
// Like the real transport, it refuses anyone who is not seated.
import type { Address } from "viem";

import {
  ChatRefused,
  MAX_MESSAGE_LENGTH,
  validateMessage,
  type ChatMessage,
  type ChatRoom,
  type ChatTransport,
} from "./types";

type Stored = Omit<ChatMessage, "tableId"> & { tableId: string };

export class StubChat implements ChatTransport {
  readonly kind = "stub" as const;

  constructor(
    private readonly isSeated: (tableId: bigint, who: Address) => Promise<boolean>,
    private readonly storage: Storage = window.localStorage,
  ) {}

  async signOut(): Promise<void> {}

  async keepOnly(): Promise<void> {}

  async join(tableId: bigint, me: Address): Promise<ChatRoom> {
    if (!(await this.isSeated(tableId, me))) throw new ChatRefused();
    const key = `detectives.stub.chat.${tableId.toString()}`;
    const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(key) : null;
    const listeners = new Set<(m: ChatMessage) => void>();
    const read = (): ChatMessage[] =>
      (JSON.parse(this.storage.getItem(key) ?? "[]") as Stored[]).map((m) => ({ ...m, tableId: BigInt(m.tableId) }));
    if (channel !== null)
      channel.onmessage = (e: MessageEvent<Stored>) =>
        listeners.forEach((fn) => fn({ ...e.data, tableId: BigInt(e.data.tableId) }));
    return {
      history: async () => read(),
      send: async (body) => {
        const problem = validateMessage(body);
        if (problem !== null) throw new Error(problem);
        const m: Stored = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          tableId: tableId.toString(),
          sender: me,
          body: body.trim().slice(0, MAX_MESSAGE_LENGTH),
          createdAt: Date.now(),
        };
        const all = (JSON.parse(this.storage.getItem(key) ?? "[]") as Stored[]).concat(m);
        this.storage.setItem(key, JSON.stringify(all));
        channel?.postMessage(m);
        listeners.forEach((fn) => fn({ ...m, tableId }));
      },
      onMessage: (cb) => {
        listeners.add(cb);
        return () => listeners.delete(cb);
      },
      leave: () => channel?.close(),
    };
  }
}
