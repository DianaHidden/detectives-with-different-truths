// Development controls for the stub (research R3): faster durations, skipping time and blocks, and actions a real
// player would do outside the site (delegating, leaking a card) so their screens can be seen.
import type { Address } from "viem";

import type { Seat } from "@/chain/types";
import { GRACE_SECONDS, ROUND_WINDOW_SECONDS, SEPOLIA_BLOCK_SECONDS } from "@/game/constants";

import * as E from "./engine";
import type { StubStore } from "./store";

export interface DevControls {
  fast(on: boolean): void;
  isFast(): boolean;
  skipSeconds(s: number): void;
  skipBlocks(n: number): void;
  delegate(from: Address, to: Address): void;
  leakCard(tableId: bigint, seat: Seat, by: Address): void;
  reset(): void;
}

export function devControls(store: StubStore): DevControls {
  return {
    fast(on) {
      store.mutate((w) => {
        w.durations = on ? { window: 30, grace: 30 } : { window: ROUND_WINDOW_SECONDS, grace: GRACE_SECONDS };
      });
      store.setClock({
        blockSeconds: on ? 0.25 : SEPOLIA_BLOCK_SECONDS,
        genesisMs: Date.now(),
        skippedBlocks: store.tick().block - 1000,
      });
    },
    isFast() {
      return store.world().durations.window < ROUND_WINDOW_SECONDS;
    },
    skipSeconds(s) {
      store.setClock({ skippedSeconds: store.clock().skippedSeconds + s });
    },
    skipBlocks(n) {
      store.setClock({ skippedBlocks: store.clock().skippedBlocks + n });
    },
    delegate(from, to) {
      store.mutate((w) => E.delegate(w, store.ctx(from), to));
    },
    leakCard(tableId, seat, by) {
      store.mutate((w) => E.leakCard(w, store.ctx(by), Number(tableId), seat));
    },
    reset() {
      store.reset();
    },
  };
}
