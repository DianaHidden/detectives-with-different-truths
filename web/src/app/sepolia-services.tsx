"use client";

// The live site (NEXT_PUBLIC_ADAPTER unset): Privy login, the Sepolia adapter, Supabase chat and the gas drip.
// Loaded only when the stub is not selected.
import { PrivyProvider, useCreateWallet, useLoginWithEmail, usePrivy, useWallets } from "@privy-io/react-auth";
import { createClient } from "@supabase/supabase-js";
import { useEffect, useState, type ReactNode } from "react";
import { createPublicClient, custom, http, type Address, type EIP1193Provider } from "viem";
import { sepolia } from "viem/chains";

import { PrivyAuth } from "@/auth/privy";
import { deployment } from "@/chain/deployment";
import { SepoliaAdapter } from "@/chain/sepolia/adapter";
import { createFhe, type Fhe, type RelayerInstance } from "@/chain/sepolia/fhe";
import { httpSeatSource } from "@/chain/sepolia/seat-source";
import { SupabaseChat } from "@/chat/supabase";
import { Header } from "@/components/Header";
import { DialogsProvider } from "@/components/site/dialogs";
import { httpDrip } from "@/drip/http";
import { DripStatusStore } from "@/drip/status";

import { ServicesProvider, useServices, useSession, type Services } from "./providers";

function createSepoliaServices(): Services & { auth: PrivyAuth } {
  const auth = new PrivyAuth();
  const rpcUrl = process.env.NEXT_PUBLIC_SEPOLIA_RPC_URL;
  // Reads go to the public browser RPC; until it is configured, through the logged-in wallet's provider.
  const transport = rpcUrl
    ? http(rpcUrl, { batch: { batchSize: 50, wait: 20 } })
    : custom({
        async request(args: { method: string; params?: unknown }) {
          const p = await auth.provider();
          if (p === null) throw new Error("Log in to read the chain.");
          return p.request(args as never);
        },
      });
  // Reads of one view go out as one multicall (free RPC plans limit requests per second).
  const publicClient = createPublicClient({ chain: sepolia, transport, batch: { multicall: { wait: 20 } } });
  let fhe: Promise<Fhe> | null = null;
  const getFhe = () =>
    (fhe ??= (async () => {
      const { initSDK, createInstance, SepoliaConfig } = await import("@zama-fhe/relayer-sdk/web");
      await initSDK();
      const network = rpcUrl ?? ((await auth.provider()) as EIP1193Provider | null);
      if (network === null) throw new Error("Log in first.");
      const instance = (await createInstance({ ...SepoliaConfig, network })) as unknown as RelayerInstance;
      return createFhe(instance, deployment.address as Address, window.sessionStorage);
    })());
  const adapter = new SepoliaAdapter({
    publicClient: publicClient as never,
    wallet: () => auth.walletClient(),
    fhe: getFhe,
    seatSource: httpSeatSource,
  });
  // A chat client per login, in this tab's memory only (no storage): see SupabaseChat.
  const makeChatClient = () =>
    createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "", {
      auth: { persistSession: false, autoRefreshToken: true, detectSessionInUrl: false },
    });
  // Chat sessions of earlier versions were kept in localStorage: remove them once.
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k?.startsWith("sb-") && k.endsWith("-auth-token")) localStorage.removeItem(k);
    }
  } catch {
    /* storage unavailable */
  }
  const chat = new SupabaseChat(
    makeChatClient,
    async () => {
      const w = await auth.walletClient();
      const account = w?.account;
      return w === null || account === undefined
        ? null
        : { address: account.address, signMessage: (message: string) => w.signMessage({ account, message }) };
    },
    async (tableId) => {
      await fetch("/api/seats", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tableId: tableId.toString() }),
      });
    },
    deployment.address as Address,
  );
  // Logout or another wallet: nothing of the previous player stays usable in this tab, neither the Zama
  // permit nor the chat session. Permits of other
  // wallets are purged from storage on every login, also before the decryption SDK is loaded.
  const purgePermits = (keep?: string) => {
    try {
      for (let i = sessionStorage.length - 1; i >= 0; i--) {
        const k = sessionStorage.key(i);
        if (k?.startsWith("detectives.permit.") && (keep === undefined || !k.endsWith(`.${keep}`)))
          sessionStorage.removeItem(k);
        // my notes on my cards (unsealed, trust / doubt) belong to one wallet too
        if (k?.startsWith("detectives.cards.") && (keep === undefined || !k.endsWith(`:${keep}`)))
          sessionStorage.removeItem(k);
      }
    } catch {
      /* storage unavailable */
    }
  };
  let lastAddress: string | undefined;
  auth.subscribe(() => {
    const s = auth.getSession();
    if (s.status === "anonymous") {
      purgePermits();
      void fhe?.then((f) => f.forget()).catch(() => undefined);
      void chat.signOut().catch(() => undefined); // also a session left over from before a reload
      lastAddress = undefined;
      return;
    }
    const now = s.status === "ready" ? s.address?.toLowerCase() : undefined;
    if (now === undefined || now === lastAddress) return;
    purgePermits(now);
    void chat.keepOnly(now as Address).catch(() => undefined); // also the first login after a reload
    if (lastAddress !== undefined) {
      void fhe?.then((f) => f.forget()).catch(() => undefined);
      void chat.signOut().catch(() => undefined);
    }
    lastAddress = now;
  });
  return {
    kind: "sepolia",
    adapter,
    auth,
    chat,
    drip: httpDrip(() => auth.accessToken()),
    dev: null,
    chooseAccount: null,
    dripStatus: new DripStatusStore(),
  };
}

/** Feeds Privy's React state into the PrivyAuth store. */
function PrivyBridge({ auth }: { auth: PrivyAuth }) {
  const { ready, authenticated, login, logout, getAccessToken, user } = usePrivy();
  const { wallets, ready: walletsReady } = useWallets();
  const { createWallet } = useCreateWallet();
  const { sendCode, loginWithCode } = useLoginWithEmail();
  useEffect(() => {
    auth.update({
      ready,
      authenticated,
      wallets,
      login: (options) => login(options),
      logout,
      getAccessToken,
      email: user?.email?.address,
      signedInWithWallet: user !== null && user.email === undefined && user.wallet?.walletClientType !== "privy",
      createWallet,
      walletsReady,
      sendEmailCode: (email) => sendCode({ email }),
      loginWithEmailCode: (code) => loginWithCode({ code }),
    });
  }, [
    auth,
    ready,
    authenticated,
    wallets,
    login,
    logout,
    getAccessToken,
    user,
    createWallet,
    walletsReady,
    sendCode,
    loginWithCode,
  ]);
  return null;
}

/** Asks for test ETH once per wallet and browser session after login (spec 003 req. 9). */
function DripOnLogin() {
  const { drip, dripStatus } = useServices();
  const session = useSession();
  useEffect(() => {
    const a = session.address;
    if (session.status !== "ready" || a === undefined) return;
    // Only good outcomes are remembered (v2: values from an earlier version are ignored); the server never drips
    // twice, so asking again is harmless.
    const key = `detectives.drip.v2.${a.toLowerCase()}`;
    // The cache is optional: storage that refuses never breaks the page or the drip.
    const done = (() => {
      try {
        return sessionStorage.getItem(key);
      } catch {
        return null;
      }
    })();
    if (done === "sent" || done === "already" || done === "not-needed") {
      dripStatus?.set(done);
      return;
    }
    let live = true;
    (async () => {
      dripStatus?.set("asking");
      // Privy links a new embedded wallet a moment after login, so a refusal is retried a few times.
      for (let attempt = 0; attempt < 6 && live; attempt++) {
        const result = await drip.request(a).catch(() => null);
        if (!live) return; // a late answer for an earlier wallet changes nothing on screen
        if (result === null) {
          await new Promise((r) => setTimeout(r, 3000));
          continue;
        }
        if (result.status === "sent" || result.status === "already" || result.status === "not-needed") {
          try {
            sessionStorage.setItem(key, result.status);
          } catch {
            /* not cached: asking again later is harmless */
          }
        }
        dripStatus?.set(result.status);
        return;
      }
      if (live) dripStatus?.set("error");
    })();
    return () => {
      live = false;
    };
  }, [drip, dripStatus, session.status, session.address]);
  return null;
}

export default function SepoliaRoot({ children }: { children: ReactNode }) {
  const [services] = useState(createSepoliaServices);
  return (
    <PrivyProvider
      appId={process.env.NEXT_PUBLIC_PRIVY_APP_ID ?? ""}
      config={{
        loginMethods: ["email", "wallet"],
        // Game transactions and signatures go through without a confirmation window (owner decision 2026-12-14;
        // Sepolia test ETH only). Takes effect once wallet UIs are no longer enforced in the Privy dashboard.
        // Every user gets the Game Wallet, also those who log in with a personal wallet (owner decision 2026-12-15).
        embeddedWallets: { ethereum: { createOnLogin: "all-users" }, showWalletUIs: false },
        defaultChain: sepolia,
        supportedChains: [sepolia],
      }}
    >
      <PrivyBridge auth={services.auth} />
      <ServicesProvider value={services}>
        <DripOnLogin />
        <DialogsProvider>
          <Header />
          {children}
        </DialogsProvider>
      </ServicesProvider>
    </PrivyProvider>
  );
}
