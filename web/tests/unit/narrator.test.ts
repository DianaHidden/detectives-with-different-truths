// The narrator speaks only from public game state and reads the same for every player.
import type { Address } from "viem";
import { describe, expect, it } from "vitest";

import type { GameView } from "@/chain/types";
import { AccState, GameState, Mode, Outcome, RoundState } from "@/game/constants";
import { narrate } from "@/game/narrator";

const A = "0x000000000000000000000000000000000000000a" as Address;
const base = (p: Partial<GameView>, mode = Mode.Mole): GameView =>
  ({
    table: {
      tableId: 7n,
      creator: A,
      mode,
      timerSeconds: 1500,
      maxAccusations: 2,
      seats: [A, A, A],
      inviteVersion: [0, 0, 0],
    },
    state: GameState.Active,
    outcome: Outcome.None,
    winnerSeat: null,
    activeAt: 1000,
    deadline: 2500,
    now: 1100,
    rounds: [],
    accusations: [],
    ...p,
  }) as GameView;

describe("narrator", () => {
  it("is silent before the game and opens with the intro", () => {
    expect(narrate(base({ activeAt: 0 }))).toEqual([]);
    const [intro] = narrate(base({}));
    expect(intro!.text).toMatch(/mole/i);
    expect(intro!.at).toBe(1_000_000);
  });

  it("reports rounds by number and result, never who submitted or passed", () => {
    const lines = narrate(
      base({
        rounds: [
          {
            roundId: 1,
            state: RoundState.Resolved,
            openedAt: 1100,
            closesAt: 1200,
            graceEndsAt: 1380,
            submittedMask: 0b011,
            result: 2,
          },
          {
            roundId: 2,
            state: RoundState.Open,
            openedAt: 1300,
            closesAt: 1420,
            graceEndsAt: null,
            submittedMask: 0b100,
            result: null,
          },
        ],
      }),
    ).map((l) => l.text);
    expect(lines.some((t) => /Round 1/.test(t) && /wrong/.test(t))).toBe(true);
    expect(lines.some((t) => /Round 2/.test(t))).toBe(true);
    expect(lines.join(" ")).not.toMatch(/Lea|Max|Kai|passed|submitted/);
  });

  it("names the accuser (public) and the public result in Competition, in time order", () => {
    const lines = narrate(
      base(
        { accusations: [{ accusationId: 1, seat: 1, madeAt: 1200, state: AccState.Resolved, correct: false }] },
        Mode.Competition,
      ),
    );
    expect(lines.map((l) => l.at)).toEqual([...lines.map((l) => l.at)].sort((x, y) => x - y));
    expect(lines.at(-1)!.text).toMatch(/Max/);
    expect(lines.at(-1)!.text).toMatch(/wrong|leaves/i);
  });

  it("gives every player the same words for the same table", () => {
    expect(narrate(base({}))).toEqual(narrate(base({})));
  });
});
