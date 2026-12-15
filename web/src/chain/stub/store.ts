// Shared state of the development stub: the world and a simulated clock in localStorage, so every tab of one browser
// sees the same tables (research R3). Changes are announced through `storage` events and a BroadcastChannel.
import { SEPOLIA_BLOCK_SECONDS } from "@/game/constants";

import { emptyWorld, type Ctx, type World } from "./engine";

const WORLD_KEY = "detectives.stub.world.v1";
const CLOCK_KEY = "detectives.stub.clock.v1";
const CHANNEL = "detectives-stub";

export interface StubClock {
  genesisMs: number;
  blockSeconds: number;
  skippedSeconds: number;
  skippedBlocks: number;
}

type Listener = () => void;

export class StubStore {
  private listeners = new Set<Listener>();
  private channel: BroadcastChannel | null = null;

  constructor(private readonly storage: Storage = window.localStorage) {
    if (typeof BroadcastChannel !== "undefined") {
      this.channel = new BroadcastChannel(CHANNEL);
      this.channel.onmessage = () => this.emit();
    }
    if (typeof window !== "undefined") {
      window.addEventListener("storage", (e) => {
        if (e.key === WORLD_KEY || e.key === CLOCK_KEY) this.emit();
      });
    }
  }

  world(): World {
    const raw = this.storage.getItem(WORLD_KEY);
    return raw === null ? emptyWorld() : (JSON.parse(raw) as World);
  }

  clock(): StubClock {
    const raw = this.storage.getItem(CLOCK_KEY);
    if (raw !== null) return JSON.parse(raw) as StubClock;
    const fresh = { genesisMs: Date.now(), blockSeconds: SEPOLIA_BLOCK_SECONDS, skippedSeconds: 0, skippedBlocks: 0 };
    this.storage.setItem(CLOCK_KEY, JSON.stringify(fresh));
    return fresh;
  }

  /** Chain time and block now. */
  tick(): { now: number; block: number } {
    const c = this.clock();
    const ms = Date.now();
    return {
      now: Math.floor(ms / 1000) + c.skippedSeconds,
      block: 1000 + Math.floor((ms - c.genesisMs) / (c.blockSeconds * 1000)) + c.skippedBlocks,
    };
  }

  ctx(sender: Ctx["sender"]): Ctx {
    return { sender, ...this.tick() };
  }

  /** Synchronous read-modify-write of the world; the result of `fn` is returned. */
  mutate<T>(fn: (w: World) => T): T {
    const w = this.world();
    const result = fn(w);
    this.storage.setItem(WORLD_KEY, JSON.stringify(w));
    this.announce();
    return result;
  }

  setClock(patch: Partial<StubClock>): void {
    this.storage.setItem(CLOCK_KEY, JSON.stringify({ ...this.clock(), ...patch }));
    this.announce();
  }

  reset(): void {
    this.storage.removeItem(WORLD_KEY);
    this.storage.removeItem(CLOCK_KEY);
    this.announce();
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private announce(): void {
    this.channel?.postMessage("changed");
    this.emit();
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }
}
