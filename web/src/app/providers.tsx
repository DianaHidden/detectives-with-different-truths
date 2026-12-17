"use client";

// Creates the adapter, login, chat and drip once in the browser (research R2). The stub modules are imported only
// behind the inlined NEXT_PUBLIC_ADAPTER check, so a production (Sepolia) build never contains them.
import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";

import type { AuthProvider, Session } from "@/auth/types";
import { Header } from "@/components/Header";
import { DialogsProvider } from "@/components/site/dialogs";
import type { DevControls } from "@/chain/stub/dev";
import type { GameAdapter } from "@/chain/types";
import type { ChatTransport } from "@/chat/types";
import type { DripStatusStore } from "@/drip/status";
import type { DripClient } from "@/drip/types";

export interface Services {
  kind: "stub" | "sepolia";
  adapter: GameAdapter;
  auth: AuthProvider;
  chat: ChatTransport;
  drip: DripClient;
  dev: DevControls | null; // stub only
  chooseAccount: ((name: string) => void) | null; // stub only
  dripStatus?: DripStatusStore; // live site only
}

const ServicesContext = createContext<Services | null>(null);

async function createServices(): Promise<Services | null> {
  if (process.env.NEXT_PUBLIC_ADAPTER === "stub") {
    const [{ StubStore }, { StubAdapter, stubEncryptor }, { devControls }, { StubAuth }, { StubChat }, { stubDrip }] =
      await Promise.all([
        import("@/chain/stub/store"),
        import("@/chain/stub/adapter"),
        import("@/chain/stub/dev"),
        import("@/auth/stub"),
        import("@/chat/stub"),
        import("@/drip/stub"),
      ]);
    const store = new StubStore();
    const auth = new StubAuth();
    const adapter = new StubAdapter({
      store,
      sender: () => auth.getSession().address ?? null,
      encryptor: stubEncryptor(store),
      // Development only: "?latency=20000" makes every simulated transaction as slow as a busy Sepolia, to see the
      // waiting states (the deal, rounds, accusations) as players will.
      latencyMs:
        Number(typeof window === "undefined" ? 0 : new URLSearchParams(window.location.search).get("latency")) ||
        undefined,
    });
    const chat = new StubChat(async (tableId, who) => {
      const g = await adapter.getGame(tableId);
      return g !== null && g.table.seats.some((s) => s !== null && s.toLowerCase() === who.toLowerCase());
    });
    return {
      kind: "stub",
      adapter,
      auth,
      chat,
      drip: stubDrip,
      dev: devControls(store),
      chooseAccount: (name) => auth.choose(name),
    };
  }
  return null; // the live site is rendered by SepoliaRoot (src/app/sepolia-services.tsx)
}

export function Providers({ children }: { children: ReactNode }) {
  const stub = process.env.NEXT_PUBLIC_ADAPTER === "stub";
  const [services, setServices] = useState<Services | null | undefined>(undefined);
  const [Live, setLive] = useState<null | ((p: { children: ReactNode }) => ReactNode)>(null);
  useEffect(() => {
    let live = true;
    if (stub) createServices().then((s) => live && setServices(s));
    else import("./sepolia-services").then((m) => live && setLive(() => m.default));
    return () => {
      live = false;
    };
  }, [stub]);
  if (!stub) return Live === null ? <div className="boot" aria-busy="true" /> : <Live>{children}</Live>;
  if (services === undefined) return <div className="boot" aria-busy="true" />;
  if (services === null) return <NotConfigured />;
  return (
    <ServicesContext.Provider value={services}>
      <DialogsProvider>
        <Header />
        {children}
      </DialogsProvider>
    </ServicesContext.Provider>
  );
}

function NotConfigured() {
  return (
    <main className="page narrow">
      <h1>Almost ready</h1>
      <p>
        The live game on Sepolia needs its login and chat keys, which are not set up yet. Developers can run the site
        with the stub: <code>npm run dev:stub</code>.
      </p>
    </main>
  );
}

/** Supplies ready-made services (component tests). */
export function ServicesProvider({ value, children }: { value: Services; children: ReactNode }) {
  return <ServicesContext.Provider value={value}>{children}</ServicesContext.Provider>;
}

export function useServices(): Services {
  const s = useContext(ServicesContext);
  if (s === null) throw new Error("useServices outside Providers");
  return s;
}

const ANON: Session = { status: "loading" };

export function useSession(): Session {
  const { auth } = useServices();
  return useSyncExternalStore(
    (fn) => auth.subscribe(fn),
    () => auth.getSession(),
    () => ANON,
  );
}
