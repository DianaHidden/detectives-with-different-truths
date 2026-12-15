// Table chat (contracts/game-adapter.md, ChatTransport; data-model.md messages.body: 1..500 chars, plain text).
import type { Address } from "viem";

export const MAX_MESSAGE_LENGTH = 500;

export interface ChatMessage {
  id: string;
  tableId: bigint;
  sender: Address;
  body: string;
  createdAt: number; // ms
}

export interface ChatRoom {
  history(): Promise<ChatMessage[]>;
  send(body: string): Promise<void>;
  onMessage(cb: (m: ChatMessage) => void): () => void;
  leave(): void;
}

export interface ChatTransport {
  readonly kind: "stub" | "supabase";
  /** Rejects with ChatRefused for anyone who is not seated at the table. */
  join(tableId: bigint, me: Address): Promise<ChatRoom>;
  /** Ends this browser's chat session and closes its channels (logout or a change of wallet). */
  signOut(): Promise<void>;
  /** Ends a stored session of any other wallet. */
  keepOnly(me: Address): Promise<void>;
}

export class ChatRefused extends Error {
  constructor() {
    super("Only the three players at this table can read and write its chat.");
    this.name = "ChatRefused";
  }
}

/** Signing in to the chat did not work (as opposed to not being seated). */
export class ChatSignInFailed extends Error {
  constructor() {
    super("Could not sign you in to the table chat.");
    this.name = "ChatSignInFailed";
  }
}

export function validateMessage(body: string): string | null {
  const text = body.trim();
  if (text.length === 0) return "Write something first.";
  if (text.length > MAX_MESSAGE_LENGTH) return `Messages are at most ${MAX_MESSAGE_LENGTH} characters.`;
  return null;
}
