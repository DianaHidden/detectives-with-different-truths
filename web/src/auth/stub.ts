// Development login (contracts/game-adapter.md): each tab picks one of four fixed development accounts.
// No keys, no network; the stub adapter sends as the chosen account.
import { DEV_ACCOUNTS } from "@/game/dev-accounts";

import type { AuthProvider, Session } from "./types";

export { DEV_ACCOUNTS };

const KEY = "detectives.stub.account";

export class StubAuth implements AuthProvider {
  readonly kind = "stub" as const;
  private listeners = new Set<() => void>();
  private cached: Session | null = null;

  constructor(private readonly storage: Storage = window.sessionStorage) {}

  getSession(): Session {
    if (this.cached !== null) return this.cached;
    const name = this.storage.getItem(KEY);
    const account = DEV_ACCOUNTS.find((a) => a.name === name);
    this.cached =
      account === undefined
        ? { status: "anonymous" }
        : { status: "ready", address: account.address, displayName: account.name, signedInWith: "email" };
    return this.cached;
  }

  subscribe(onChange: () => void): () => void {
    this.listeners.add(onChange);
    return () => this.listeners.delete(onChange);
  }

  /** Development only: act as one of the fixed accounts in this tab. */
  choose(name: string): void {
    if (!DEV_ACCOUNTS.some((a) => a.name === name)) throw new Error("unknown development account");
    this.storage.setItem(KEY, name);
    this.changed();
  }

  async login(): Promise<void> {
    if (this.getSession().status !== "ready") this.choose(DEV_ACCOUNTS[0].name);
  }

  async logout(): Promise<void> {
    this.storage.removeItem(KEY);
    this.changed();
  }

  async accessToken(): Promise<string | null> {
    return null;
  }

  private changed(): void {
    this.cached = null;
    for (const fn of this.listeners) fn();
  }
}
