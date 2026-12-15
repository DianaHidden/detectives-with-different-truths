import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import type { Address } from "viem";

import { DialogsProvider } from "@/components/site/dialogs";
import { ServicesProvider, type Services } from "@/app/providers";
import { DEV_ACCOUNTS, StubAuth } from "@/auth/stub";
import { StubAdapter, stubEncryptor } from "@/chain/stub/adapter";
import { devControls } from "@/chain/stub/dev";
import { StubStore } from "@/chain/stub/store";
import { StubChat } from "@/chat/stub";
import { stubDrip } from "@/drip/stub";
import { Mode } from "@/game/constants";
import { newInviteKey } from "@/game/invite";

export const [ALICE, BOB, CAROL, DAVE] = DEV_ACCOUNTS.map((a) => a.address) as [Address, Address, Address, Address];

/** Stub services acting as `who` (shared store, so several "players" can act in one test). */
export function stubServices(store: StubStore, who: string | null): Services {
  const auth = new StubAuth(new MemoryStorage());
  if (who !== null) auth.choose(who);
  const adapter = new StubAdapter({
    store,
    sender: () => auth.getSession().address ?? null,
    encryptor: stubEncryptor(store),
    latencyMs: 0,
  });
  const chat = new StubChat(async (t, a) => {
    const g = await adapter.getGame(t);
    return g !== null && g.table.seats.some((s) => s !== null && s.toLowerCase() === a.toLowerCase());
  });
  return {
    kind: "stub",
    adapter,
    auth,
    chat,
    drip: stubDrip,
    dev: devControls(store),
    chooseAccount: (n) => auth.choose(n),
  };
}

export function renderWith(services: Services, ui: ReactElement) {
  return render(
    <ServicesProvider value={services}>
      <DialogsProvider>{ui}</DialogsProvider>
    </ServicesProvider>,
  );
}

export class MemoryStorage implements Storage {
  private m = new Map<string, string>();
  get length() {
    return this.m.size;
  }
  clear() {
    this.m.clear();
  }
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
}

/** A table created by Alice with both invite keys; optionally Bob and Carol seated and the game dealt. */
export async function makeTable(
  store: StubStore,
  mode: Mode,
  opts: { join?: 0 | 1 | 2; deal?: boolean; accusations?: 1 | 2 } = {},
) {
  const k1 = newInviteKey();
  const k2 = newInviteKey();
  const alice = stubServices(store, "Alice");
  const id = await alice.adapter.createTable({
    mode,
    timerSeconds: mode === Mode.Mole ? 1500 : 900,
    accusations: opts.accusations ?? 2,
    signer1: k1.signer,
    signer2: k2.signer,
  });
  const join = opts.join ?? 0;
  if (join >= 1) await stubServices(store, "Bob").adapter.joinTable(id, 1, k1.key);
  if (join >= 2) await stubServices(store, "Carol").adapter.joinTable(id, 2, k2.key);
  if (opts.deal) {
    await alice.adapter.drawCase(id);
    await alice.adapter.sealClues(id);
  }
  return { id, k1, k2 };
}
