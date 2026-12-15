// Shared adapter tests (contracts/game-adapter.md): every GameAdapter implementation must pass them.
// Spec 003 req. 5 and 18: a fresh encrypted input for every submission and accusation, also after a rejected call.
import type { Address } from "viem";
import { describe, expect, it, vi } from "vitest";

import { ContractError } from "@/chain/errors";
import { StubAdapter, stubEncryptor } from "@/chain/stub/adapter";
import { StubStore } from "@/chain/stub/store";
import type { Encryptor, GameAdapter } from "@/chain/types";
import { GameState, Mode, Outcome } from "@/game/constants";
import { newInviteKey } from "@/game/invite";

const A = "0x000000000000000000000000000000000000000a" as Address;
const B = "0x000000000000000000000000000000000000000b" as Address;
const C = "0x000000000000000000000000000000000000000c" as Address;

interface Harness {
  adapters: Record<"A" | "B" | "C", GameAdapter>;
  encrypt: ReturnType<typeof vi.fn>;
}

function stubHarness(): Harness {
  const store = new StubStore();
  const base = stubEncryptor(store);
  const encrypt = vi.fn((v: number, u: Address) => base.encrypt(v, u));
  const encryptor: Encryptor = { encrypt };
  const make = (who: Address) => new StubAdapter({ store, sender: () => who, encryptor, latencyMs: 0 });
  return { adapters: { A: make(A), B: make(B), C: make(C) }, encrypt };
}

async function seated(h: Harness, mode: Mode): Promise<bigint> {
  const k1 = newInviteKey();
  const k2 = newInviteKey();
  const id = await h.adapters.A.createTable({
    mode,
    timerSeconds: mode === Mode.Mole ? 1500 : 900,
    accusations: 2,
    signer1: k1.signer,
    signer2: k2.signer,
  });
  await h.adapters.B.joinTable(id, 1, k1.key);
  await h.adapters.C.joinTable(id, 2, k2.key);
  await h.adapters.B.drawCase(id);
  await h.adapters.C.sealClues(id);
  return id;
}

for (const [name, harness] of [["stub", stubHarness]] as const) {
  describe(`${name} adapter contract`, () => {
    it("seats three players through their invite keys and deals", async () => {
      const h = harness();
      const id = await seated(h, Mode.Mole);
      const v = await h.adapters.A.getGame(id);
      expect(v!.state).toBe(GameState.Active);
      expect(v!.table.seats).toEqual([A, B, C]);
      const mine = await h.adapters.B.decryptMyCards(id);
      expect(mine.clues).toHaveLength(4);
    });

    it("refuses a used invite key", async () => {
      const h = harness();
      const k1 = newInviteKey();
      const k2 = newInviteKey();
      const id = await h.adapters.A.createTable({
        mode: Mode.Competition,
        timerSeconds: 900,
        accusations: 2,
        signer1: k1.signer,
        signer2: k2.signer,
      });
      await h.adapters.B.joinTable(id, 1, k1.key);
      await expect(h.adapters.C.joinTable(id, 2, k1.key)).rejects.toEqual(new ContractError("BadInvite"));
    });

    it("encrypts afresh for every submission, also after a rejected one", async () => {
      const h = harness();
      const id = await seated(h, Mode.Mole);
      await h.adapters.A.openRound(id);
      await h.adapters.A.submit(id, 1, "pass");
      await expect(h.adapters.A.submit(id, 1, "pass")).rejects.toBeInstanceOf(ContractError);
      await h.adapters.A.submit(id, 1, "pass").catch(() => undefined);
      expect(h.encrypt).toHaveBeenCalledTimes(3);
      const handles = await Promise.all(h.encrypt.mock.results.map((r) => r.value as Promise<{ handle: string }>));
      expect(new Set(handles.map((x) => x.handle)).size).toBe(3);
      expect(h.encrypt.mock.calls.every(([value, user]) => value === 64 && user === A)).toBe(true);
    });

    it("encrypts afresh for every accusation and plays to a result", async () => {
      const h = harness();
      const id = await seated(h, Mode.Competition);
      await h.adapters.A.accuse(id, { suspect: 0, tool: 0, room: 0 });
      await expect(h.adapters.B.accuse(id, { suspect: 1, tool: 1, room: 1 })).rejects.toBeInstanceOf(ContractError);
      expect(h.encrypt).toHaveBeenCalledTimes(2);
      await h.adapters.C.resolveAccusation(id, 1);
      const v = await h.adapters.A.getGame(id);
      expect([Outcome.None, Outcome.CompetitionWin]).toContain(v!.outcome);
    });
  });
}
