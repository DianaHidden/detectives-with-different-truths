// What happened to this session's gas drip, so screens can explain it (spec 003 req. 9).
import type { DripStatus } from "./types";

export type DripState = "idle" | "asking" | DripStatus | "error";

export class DripStatusStore {
  private state: DripState = "idle";
  private listeners = new Set<() => void>();
  get(): DripState {
    return this.state;
  }
  set(s: DripState): void {
    this.state = s;
    this.listeners.forEach((fn) => fn());
  }
  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}

export function dripMessage(s: DripState): string | null {
  switch (s) {
    case "asking":
      return "Getting you a little free test ETH for network fees…";
    case "sent":
      return "Free test ETH arrived in your wallet.";
    case "empty":
      return "The free test ETH tap is empty right now, so your wallet cannot pay network fees. Please tell the table creator.";
    case "cap":
      return "Today's free test ETH is used up. Please try again tomorrow or tell the table creator.";
    case "error":
      return "Could not get free test ETH. Reload the page to try again.";
    default:
      return null;
  }
}
