// Every legal configuration: 64 cases x 6^3 permutations x 12 false slots, deterministic order.
import { ALL_CASES, PERMUTATIONS } from "./scheme.ts";
import type { Config } from "./types.ts";

export const CONFIG_COUNT = ALL_CASES.length * PERMUTATIONS.length ** 3 * 12;

export function* allConfigs(): Generator<Config> {
  for (const c of ALL_CASES) {
    for (const p0 of PERMUTATIONS) {
      for (const p1 of PERMUTATIONS) {
        for (const p2 of PERMUTATIONS) {
          for (let falseSlot = 0; falseSlot < 12; falseSlot++) {
            yield { case: c, permutations: [p0, p1, p2], falseSlot };
          }
        }
      }
    }
  }
}
