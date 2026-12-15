// Login with Privy (spec 003 req. 7, 9b): an email or a personal wallet logs in; every game action is played by the
// Game Wallet, an ordinary Privy embedded wallet made for every user (owner decision 2026-12-15). A React bridge
// inside <PrivyProvider> (src/app/sepolia-services.tsx) feeds this store.
import { createWalletClient, custom, type Address, type EIP1193Provider, type WalletClient } from "viem";
import { sepolia } from "viem/chains";

import type { AuthProvider, EmailLogin, Session } from "./types";

export interface PrivyWalletLike {
  address: string;
  walletClientType: string;
  /** False for a wallet connected in this browser but not linked to the logged-in Privy user. */
  linked?: boolean;
  switchChain(chainId: number): Promise<void>;
  getEthereumProvider(): Promise<unknown>;
}

export interface PrivyState {
  ready: boolean;
  authenticated: boolean;
  wallets: readonly PrivyWalletLike[];
  login: (options?: { loginMethods?: ("email" | "wallet")[] }) => void;
  logout: () => Promise<void>;
  getAccessToken: () => Promise<string | null>;
  email?: string;
  /** True when the user logged in with a personal wallet rather than an email. */
  signedInWithWallet?: boolean;
  createWallet?: () => Promise<unknown>;
  walletsReady?: boolean;
  sendEmailCode?: (email: string) => Promise<void>;
  loginWithEmailCode?: (code: string) => Promise<void>;
}

/** How long a fresh login waits for Privy's Game Wallet before offering to try again. */
export const GAME_WALLET_WAIT_MS = 20_000;

const LOGIN_VIA_KEY = "detectives.loginVia";
const ASKED_KEY = "detectives.walletAsked";
/** Two flags about the login itself (how it went, whether the wallet was asked for), kept for the tab. */
function read(key: string): string | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage.getItem(key);
  } catch {
    return null;
  }
}
function store(key: string, value: string | null): void {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, value);
  } catch {
    /* storage unavailable: the profile is the fallback */
  }
}
function readLoginVia(): "email" | "wallet" | null {
  const v = read(LOGIN_VIA_KEY);
  return v === "email" || v === "wallet" ? v : null;
}

/** Requests that sign or send: refused once the wallet that was handed out is no longer the active one. */
const SIGNING = new Set([
  "eth_sendTransaction",
  "wallet_sendTransaction",
  "wallet_sendCalls",
  "eth_signTransaction",
  "eth_sign",
  "personal_sign",
  "eth_signTypedData",
  "eth_signTypedData_v4",
]);

export class PrivyAuth implements AuthProvider {
  readonly kind = "privy" as const;
  private state: PrivyState | null = null;
  private session: Session = { status: "loading" };
  private listeners = new Set<() => void>();
  /** Moves on at every login, logout or change of wallet: a wallet handed out earlier stops signing. */
  private generation = 0;

  /** When this login started waiting for its Game Wallet (null: not waiting). */
  private waitingSince: number | null = null;
  private waitTimer: ReturnType<typeof setTimeout> | null = null;
  private retrying = false;
  private askedOnLogin = read(ASKED_KEY) === "1";
  private loginVia: "email" | "wallet" | null = readLoginVia();
  private retryAttempt = 0;

  /** Called by the bridge on every Privy change. */
  update(state: PrivyState): void {
    this.state = state;
    this.recompute();
  }

  readonly email: EmailLogin = {
    sendCode: async (email) => {
      if (!this.state?.sendEmailCode) throw new Error("Email login is not ready yet.");
      await this.state.sendEmailCode(email);
    },
    verify: async (code) => {
      if (!this.state?.loginWithEmailCode) throw new Error("Email login is not ready yet.");
      await this.state.loginWithEmailCode(code);
      this.setLoginVia("email"); // the login that succeeded decides, not the last one tried
      this.recompute();
    },
  };

  async loginWithWallet(): Promise<void> {
    this.setLoginVia("wallet"); // Privy's own dialog creates the Game Wallet: never ask a second time
    this.state?.login({ loginMethods: ["wallet"] });
  }

  /** Asks Privy again for the Game Wallet (it is made on login; this covers a failed or slow creation). */
  async retryGameWallet(): Promise<void> {
    if (this.retrying) return;
    const attempt = ++this.retryAttempt;
    this.retrying = true;
    this.waitingSince = Date.now();
    this.recompute();
    try {
      // Each try is bounded: a createWallet that never returns ends as "missing" again.
      const timeout = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("The Game Wallet did not come in time.")), GAME_WALLET_WAIT_MS),
      );
      await Promise.race([this.state?.createWallet?.() ?? Promise.resolve(), timeout]);
    } finally {
      if (attempt === this.retryAttempt) {
        this.retrying = false;
        this.waitingSince = Date.now() - GAME_WALLET_WAIT_MS; // if still no wallet, "missing" at once
        this.recompute();
      }
    }
  }

  /** Kept for the tab, so a reload does not have to guess it from the profile. */
  private setLoginVia(via: "email" | "wallet" | null): void {
    this.loginVia = via;
    store(LOGIN_VIA_KEY, via);
  }

  private recompute(): void {
    const state = this.state;
    if (state === null) return;
    const w = this.activeWallet();
    let gameWallet: Session["gameWallet"];
    if (state.ready && state.authenticated && state.walletsReady !== false && w === null) {
      if (this.waitingSince === null) {
        this.waitingSince = Date.now();
        // An email login runs through Privy's headless flow, which does not create the embedded wallet by itself
        // (seen on production 2026-12-15: both test accounts waited the full 20 s, then "Try again" worked at once).
        // Ask for it once, right away. A wallet login goes through Privy's own dialog, which creates it.
        // The way this login really went decides; the profile is only a guess after a reload.
        const headless = this.loginVia === "email" || (this.loginVia === null && !state.signedInWithWallet);
        if (headless && !this.retrying && !this.askedOnLogin) {
          this.askedOnLogin = true; // once per login, also when Privy's wallet list flickers or the page reloads
          store(ASKED_KEY, "1");
          void state.createWallet?.().catch(() => undefined); // if it fails, the wait ends in "Try again"
        }
      }
      const late = Date.now() - this.waitingSince >= GAME_WALLET_WAIT_MS && !this.retrying;
      gameWallet = late ? "missing" : "creating";
      if (!late && this.waitTimer === null)
        this.waitTimer = setTimeout(() => {
          this.waitTimer = null;
          this.recompute();
        }, GAME_WALLET_WAIT_MS);
    } else {
      this.waitingSince = null;
      if (state.ready && !state.authenticated) {
        this.askedOnLogin = false;
        store(ASKED_KEY, null);
        if (this.session.status === "ready") this.setLoginVia(null); // a logout; a login in progress keeps its way
        this.retryAttempt++; // a logout ends an unfinished try
        this.retrying = false;
      }
    }
    const next: Session =
      !state.ready || state.walletsReady === false
        ? { status: "loading" }
        : !state.authenticated
          ? { status: "anonymous" }
          : w === null
            ? { status: "loading", gameWallet }
            : {
                status: "ready",
                address: w.address as Address,
                displayName: state.email,
                signedInWith: state.signedInWithWallet ? "wallet" : "email",
              };
    if (
      next.status !== this.session.status ||
      next.address !== this.session.address ||
      next.displayName !== this.session.displayName ||
      next.signedInWith !== this.session.signedInWith ||
      next.gameWallet !== this.session.gameWallet
    ) {
      this.session = next;
      this.generation++;
      this.listeners.forEach((fn) => fn());
    }
  }

  /** The Game Wallet: the user's Privy embedded wallet. A personal wallet never plays (owner decision 2026-12-15). */
  activeWallet(): PrivyWalletLike | null {
    return (this.state?.wallets ?? []).find((w) => w.linked !== false && w.walletClientType === "privy") ?? null;
  }

  async provider(): Promise<EIP1193Provider | null> {
    const w = this.activeWallet();
    return w === null ? null : ((await w.getEthereumProvider()) as EIP1193Provider);
  }

  async walletClient(): Promise<WalletClient | null> {
    const w = this.activeWallet();
    if (w === null || this.session.status !== "ready") return null;
    const generation = this.generation; // a logout and a new login of the same wallet still end this one
    await w.switchChain(sepolia.id);
    const provider = (await w.getEthereumProvider()) as EIP1193Provider;
    // Still the active wallet after the awaits? Otherwise hand out nothing.
    const still = () => {
      const now = this.activeWallet();
      return (
        generation === this.generation &&
        now !== null &&
        now.address.toLowerCase() === w.address.toLowerCase() &&
        this.session.status === "ready"
      );
    };
    if (!still()) return null;
    // And at every signing request too, however late viem sends it.
    const guarded: EIP1193Provider = {
      ...provider,
      request: (async (args: { method: string; params?: unknown }) => {
        if (SIGNING.has(args.method) && !still()) throw new Error("WalletChanged");
        return provider.request(args as never);
      }) as EIP1193Provider["request"],
    };
    return createWalletClient({ account: w.address as Address, chain: sepolia, transport: custom(guarded) });
  }

  getSession(): Session {
    return this.session;
  }
  subscribe(onChange: () => void): () => void {
    this.listeners.add(onChange);
    return () => this.listeners.delete(onChange);
  }
  async login(): Promise<void> {
    this.state?.login();
  }
  async logout(): Promise<void> {
    await this.state?.logout();
  }
  async accessToken(): Promise<string | null> {
    return (await this.state?.getAccessToken()) ?? null;
  }
}
