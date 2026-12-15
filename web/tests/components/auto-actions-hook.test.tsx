// One automatic attempt at a time, and none for a wallet that is no longer logged in
//.
import { act, render } from "@testing-library/react";
import type { Address } from "viem";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ServicesProvider } from "@/app/providers";
import type { GameAdapter, GameView } from "@/chain/types";
import { StubStore } from "@/chain/stub/store";
import { useAutoActions } from "@/hooks/useAutoActions";
import { Mode } from "@/game/constants";

import { makeTable, stubServices } from "../helpers/services";

function Auto({ game, me, now }: { game: GameView; me: Address | undefined; now: number }) {
  useAutoActions(game, me, now, 0, 0);
  return null;
}

let store: StubStore;
beforeEach(() => {
  store = new StubStore();
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => vi.useRealTimers());

async function deadlineGame() {
  const { id } = await makeTable(store, Mode.Competition, { join: 2, deal: true });
  const services = stubServices(store, "Alice");
  const game = (await services.adapter.getGame(id))!;
  return { services, game, now: game.deadline + 1 }; // "finalize" is due
}

describe("automatic actions", () => {
  it("does not start a second attempt while the first is still running", async () => {
    const { services, game, now } = await deadlineGame();
    let release: () => void = () => undefined;
    const finalize = vi.fn(() => new Promise<void>((r) => (release = r)));
    const adapter = { ...services.adapter, getGame: async () => ({ ...game, now }), finalize };
    const me = game.table.seats[0]!;
    const view = render(
      <ServicesProvider value={{ ...services, adapter: adapter as GameAdapter }}>
        <Auto game={game} me={me} now={now} />
      </ServicesProvider>,
    );
    await act(async () => void (await vi.advanceTimersByTimeAsync(100)));
    expect(finalize).toHaveBeenCalledTimes(1);
    expect(finalize).toHaveBeenCalledWith(game.table.tableId, me); // the wallet it was scheduled for
    for (let t = 1; t <= 12; t++) {
      view.rerender(
        <ServicesProvider value={{ ...services, adapter: adapter as GameAdapter }}>
          <Auto game={game} me={me} now={now + t} />
        </ServicesProvider>,
      );
      await act(async () => void (await vi.advanceTimersByTimeAsync(1000)));
    }
    expect(finalize).toHaveBeenCalledTimes(1);
    release();
  });

  it("drops a scheduled attempt when the wallet changes", async () => {
    const { services, game, now } = await deadlineGame();
    const finalize = vi.fn(async () => undefined);
    const adapter = { ...services.adapter, getGame: async () => ({ ...game, now }), finalize };
    const wrap = (me: Address | undefined, fallback: number) => (
      <ServicesProvider value={{ ...services, adapter: adapter as GameAdapter }}>
        <AutoFallback game={game} me={me} now={now} fallback={fallback} />
      </ServicesProvider>
    );
    const bob = game.table.seats[1]!; // not the creator: waits for the fallback
    const view = render(wrap(bob, 5000));
    view.rerender(wrap(undefined, 5000)); // logged out before the fallback fired
    await act(async () => void (await vi.advanceTimersByTimeAsync(10_000)));
    expect(finalize).not.toHaveBeenCalled();
  });
});

function AutoFallback({
  game,
  me,
  now,
  fallback,
}: {
  game: GameView;
  me: Address | undefined;
  now: number;
  fallback: number;
}) {
  useAutoActions(game, me, now, 0, fallback);
  return null;
}
