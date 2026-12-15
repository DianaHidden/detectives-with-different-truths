import { render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import * as E from "@/chain/stub/engine";
import { StubStore } from "@/chain/stub/store";
import type { GameView } from "@/chain/types";
import { AccessLogView } from "@/components/AccessLog";
import { ResultsScreen } from "@/components/ResultsScreen";
import { Mode, Outcome } from "@/game/constants";
import { outcomeTitle } from "@/game/texts";
import { useGame } from "@/hooks/useGame";

import { ALICE, BOB, CAROL, DAVE, makeTable, renderWith, stubServices } from "../helpers/services";

const CASE = {
  suspect: 1,
  tool: 2,
  room: 3,
  falseSlot: 5,
  perms: [
    [0, 1, 2],
    [2, 0, 1],
    [1, 2, 0],
  ] as never,
  moleSeat: 2,
};

let store: StubStore;
beforeEach(() => {
  store = new StubStore();
});

async function dealt(mode: Mode, accusations: 1 | 2 = 2) {
  const { id } = await makeTable(store, mode, { join: 2, accusations });
  store.mutate((w) => E.drawCase(w, store.ctx(ALICE), Number(id), CASE));
  await stubServices(store, "Alice").adapter.sealClues(id);
  return id;
}

function LiveResults({ id }: { id: bigint }) {
  const { game } = useGame(id, 30);
  return game ? <ResultsScreen game={game} /> : null;
}

describe("outcome texts (spec 003 req. 21)", () => {
  it("names every outcome", () => {
    expect(outcomeTitle(Outcome.HonestWin, Mode.Mole, null)).toMatch(/honest detectives win/i);
    expect(outcomeTitle(Outcome.MoleWin, Mode.Mole, null)).toMatch(/mole wins/i);
    expect(outcomeTitle(Outcome.CompetitionWin, Mode.Competition, "Bob")).toBe("Bob wins");
    expect(outcomeTitle(Outcome.TechnicalDraw, Mode.Mole, null)).toMatch(/technical draw/i);
    expect(outcomeTitle(Outcome.NoWinner, Mode.Competition, null)).toMatch(/no winner/i);
    expect(outcomeTitle(Outcome.Abandoned, Mode.Mole, null)).toMatch(/abandoned/i);
    expect(outcomeTitle(Outcome.None, Mode.Mole, null)).toMatch(/leak/i);
  });
});

describe("results screen (spec 003 req. 21-24)", () => {
  it("abandoned tables are never revealed", async () => {
    const { id } = await makeTable(store, Mode.Mole, { join: 1 });
    const bob = stubServices(store, "Bob");
    await bob.adapter.abandonTable(id);
    renderWith(bob, <ResultsScreen game={(await bob.adapter.getGame(id))!} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/abandoned/i);
    expect(screen.getAllByText(/nothing will be revealed/i).length).toBeGreaterThan(0);
    expect(screen.queryByText(/blocks/i)).toBeNull();
  });

  it("shows the winner at once, counts down the reveal, reveals by itself, then shows the case and the false clue", async () => {
    const id = await dealt(Mode.Mole, 1);
    const [a, b, c] = [stubServices(store, "Alice"), stubServices(store, "Bob"), stubServices(store, "Carol")];
    await a.adapter.openRound(id);
    await a.adapter.submit(id, 1, { suspect: 0, tool: 0, room: 0 });
    await b.adapter.submit(id, 1, { suspect: 0, tool: 0, room: 0 });
    await c.adapter.submit(id, 1, "pass");
    await a.adapter.proveRound(id, 1); // result 2 with N = 1: the mole wins
    renderWith(b, <LiveResults id={id} />);
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent(/the mole wins/i);
    expect(screen.getByText(/96 blocks/i)).toBeInTheDocument();
    expect(screen.getByText(/about 19 minutes/i)).toBeInTheDocument();
    b.dev!.skipBlocks(96);
    const reveal = await screen.findByRole("region", { name: /the case/i }, { timeout: 6000 });
    expect(reveal).toHaveTextContent(/Doctor with the rope in the cellar/);
    expect(reveal).toHaveTextContent(/clue 2 of Max was false/i);
    expect(reveal).toHaveTextContent(/the mole was Kai/i);
    expect(reveal).toHaveTextContent(/Rose with the lock picks in the library/); // the applied result-2 triple
    // Bob held the false clue (slot 5): his cards now say which one it was
    expect(await screen.findByText(/this was the false clue/i)).toBeInTheDocument();
  }, 20_000);

  it("after a Mole leak, settles the winner automatically once revealed", async () => {
    const id = await dealt(Mode.Mole);
    const a = stubServices(store, "Alice");
    a.dev!.leakCard(id, 2, CAROL); // the mole leaks
    await a.adapter.reportLeak(id, 2);
    renderWith(a, <LiveResults id={id} />);
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent(/leak/i);
    a.dev!.skipBlocks(96);
    await waitFor(() => expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/honest detectives win/i), {
      timeout: 8000,
    });
  });
});

describe("access log (spec 003 req. 24)", () => {
  it("names the game contract's own grants", () => {
    const contract = "0xb81d21AAF6169C43880a8f4c2B5fCdd60f3cEB0d" as const;
    render(
      <AccessLogView
        events={[
          {
            kind: "Allowed",
            block: 1n,
            tx: "0x01",
            account: contract,
            delegator: null,
            delegate: null,
            handleLabel: "clue 1 of seat 1",
            atTable: true,
            seat: null,
          },
        ]}
        seats={[ALICE, BOB, CAROL]}
        contract={contract}
      />,
    );
    expect(screen.getByText("The game contract may decrypt clue 1 of seat 1")).toBeInTheDocument();
  });

  it("lists grants and delegations, revoked ones included, and marks outside addresses", async () => {
    const id = await dealt(Mode.Competition);
    const a = stubServices(store, "Alice");
    a.dev!.delegate(ALICE, DAVE);
    await a.adapter.revokeDelegation(DAVE);
    const log = await a.adapter.accessLog(id);
    render(<AccessLogView events={log} seats={[ALICE, BOB, CAROL]} />);
    const table = screen.getByRole("table");
    expect(within(table).getAllByText(/clue \d of seat \d/i)).toHaveLength(12);
    expect(within(table).getByText(/delegated decryption/i)).toBeInTheDocument();
    expect(within(table).getByText(/revoked a delegation/i)).toBeInTheDocument();
    expect(within(table).getAllByText(/outside the table/i).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/not penalised by the contract/i)).toBeInTheDocument();
  });

  it("loads the log on the results screen", async () => {
    const id = await dealt(Mode.Competition);
    const a = stubServices(store, "Alice");
    a.dev!.skipSeconds(900);
    await a.adapter.finalize(id);
    renderWith(a, <ResultsScreen game={(await a.adapter.getGame(id)) as GameView} />);
    expect(await screen.findByRole("table")).toBeInTheDocument();
  });
});
