// Login and the player's wallet (contracts/game-adapter.md, AuthProvider).
import type { Address } from "viem";

export interface Session {
  status: "loading" | "anonymous" | "ready";
  /** The Game Wallet: every seat, card, chat message and move belongs to it (owner decision 2026-12-15). */
  address?: Address;
  displayName?: string;
  /** How the player logged in: an email or a personal wallet. Neither ever plays. */
  signedInWith?: "email" | "wallet";
  /** While logged in without a usable Game Wallet: "creating" at first, "missing" when it did not come in time. */
  gameWallet?: "creating" | "missing";
}

export interface EmailLogin {
  /** Sends a one-time code to the address. */
  sendCode(email: string): Promise<void>;
  /** Logs in with the code from that email. */
  verify(code: string): Promise<void>;
}

export interface AuthProvider {
  readonly kind: "stub" | "privy";
  /** Current session; implementations notify subscribers on change. */
  getSession(): Session;
  subscribe(onChange: () => void): () => void;
  /** Generic login (the stub picks a development account). */
  login(): Promise<void>;
  logout(): Promise<void>;
  /** Privy access token for the site's server routes; null in the stub. */
  accessToken(): Promise<string | null>;
  /** Email login without Privy's own screens. */
  email?: EmailLogin;
  /** Log in with a personal wallet (sign-in only: the game still plays from the Game Wallet). */
  loginWithWallet?(): Promise<void>;
  /** Asks again for the Game Wallet when it did not come. */
  retryGameWallet?(): Promise<void>;
}
