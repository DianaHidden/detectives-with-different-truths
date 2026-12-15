// Development drip: development accounts never need test ETH.
import type { DripClient } from "./types";

export const stubDrip: DripClient = {
  kind: "stub",
  async request() {
    return { status: "not-needed" };
  },
};
