import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import * as E from "@/chain/stub/engine";
import { StubStore } from "@/chain/stub/store";
import type { Seat } from "@/chain/types";
import { AccusationPanel } from "@/components/AccusationPanel";
import { ChatPanel } from "@/components/ChatPanel";
import { GameScreen } from "@/components/GameScreen";
import { LeakNotice } from "@/components/LeakNotice";
import { RoleCard } from "@/components/RoleCard";
import { Theory } from "@/components/Theory";
import { RoundPanel } from "@/components/RoundPanel";
import { Timer } from "@/components/Timer";
import { TriplePicker, type PartialTriple } from "@/components/TriplePicker";
import { Mode, Outcome } from "@/game/constants";
import { useGame } from "@/hooks/useGame";

import { ALICE, BOB, CAROL, makeTable, renderWith, stubServices } from "../helpers/services";

const CASE = {
  suspect: 1,
  tool: 2,
  room: 3,
  falseSlot: 5,
  perms: [
    [0, 1, 2],
    [2, 0, 1],
    [1, 2, 0],
  ] as const,
  moleSeat: 2,
};
const CODE = { suspect: 1, tool: 2, room: 3 } as const;

let store: StubStore;
beforeEach(() => {
  store = new StubStore();
});

async function dealt(mode: Mode, opts: { accusations?: 1 | 2 } = {}) {
  const { id } = await makeTable(store, mode, { join: 2, accusations: opts.accusations });
  store.mutate((w) => E.drawCase(w, store.ctx(ALICE), Number(id), { ...CASE, perms: [...CASE.perms] as never }));
  await stubServices(store, "Alice").adapter.sealClues(id);
  return id;
}

function LiveRound({ id, seat }: { id: bigint; seat: Seat | null }) {
  const { game } = useGame(id, 30);
  return game ? <RoundPanel game={game} mySeat={seat} now={game.now} /> : null;
}

function LiveAccuse({ id, seat }: { id: bigint; seat: Seat | null }) {
  const { game } = useGame(id, 30);
  return game ? <AccusationPanel game={game} mySeat={seat} now={game.now} /> : null;
}

describe("cards (spec 003 req. 15)", () => {
  it("shows a loading state, then my four clues and my role card, decrypted for me only", async () => {
    const id = await dealt(Mode.Mole);
    const bob = stubServices(store, "Bob");
    const game = (await bob.adapter.getGame(id))!;
    renderWith(bob, <GameScreen game={game} />);
    expect(screen.getByText(/decrypting your clues/i)).toBeInTheDocument();
    const cards = await screen.findAllByRole("article");
    expect(cards).toHaveLength(4);
    for (const c of cards) expect(c).toHaveTextContent(/The (suspect|tool|room) is .+ or .+\./);
    // sealed at first: unseal one, mark it, and the mark is private to this device
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Unseal clue 1" }));
    const doubt = within(cards[0]!).getByRole("button", { name: "I doubt it" });
    await user.click(doubt);
    expect(doubt).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Unseal all" }));
    expect(screen.queryByRole("button", { name: "Unseal all" })).toBeNull();
    expect(screen.getByRole("region", { name: /your role/i })).toHaveTextContent(/honest/i);
  });

  it("role card: the mole sees the case, an honest detective does not", () => {
    const { unmount } = render(<RoleCard card={255} />);
    expect(screen.getByText("You are an honest detective.")).toBeInTheDocument();
    unmount();
    render(<RoleCard card={1 * 16 + 2 * 4 + 3} />);
    expect(screen.getByText(/You are the mole\. The case: Doctor with the rope in the cellar\./)).toBeInTheDocument();
  });

  it("the timer says when time is up", () => {
    const { rerender } = render(<Timer left={75} label="t" />);
    expect(screen.getByRole("timer")).toHaveTextContent("1:15");
    rerender(<Timer left={0} label="t" />);
    expect(screen.getByRole("timer")).toHaveTextContent("Time is up");
  });
});

describe("picker", () => {
  it("is keyboard operable: tab into a group, arrows choose", async () => {
    const user = userEvent.setup();
    let value: PartialTriple = {};
    const onChange = vi.fn((v: PartialTriple) => {
      value = v;
    });
    const { rerender } = render(<TriplePicker name="t" value={value} onChange={onChange} />);
    await user.tab();
    await user.keyboard("{ArrowRight}");
    rerender(<TriplePicker name="t" value={value} onChange={onChange} />);
    expect(onChange).toHaveBeenCalled();
    expect(value.suspect).toBeDefined();
    expect(screen.getAllByRole("group").map((g) => g.textContent?.slice(0, 9))).toEqual(
      ["Who", "With what", "Where"].map((l) => expect.stringContaining(l.slice(0, 3))),
    );
  });
});

describe("Mole round panel (spec 003 req. 16)", () => {
  it("opens a round, submits a triple, shows who submitted and the result", async () => {
    const user = userEvent.setup();
    const id = await dealt(Mode.Mole);
    const alice = stubServices(store, "Alice");
    renderWith(alice, <LiveRound id={id} seat={0} />);
    await user.click(await screen.findByRole("button", { name: /open a round/i }));
    expect(await screen.findByText(/round 1 is open/i)).toBeInTheDocument();
    // the theory is built in a dialog and sent only after a separate review step
    await user.click(screen.getByRole("button", { name: "Build theory" }));
    expect(screen.getByRole("button", { name: "Review" })).toBeDisabled();
    await user.click(screen.getByRole("radio", { name: /doctor/i }));
    await user.click(screen.getByRole("radio", { name: /rope/i }));
    await user.click(screen.getByRole("radio", { name: /cellar/i }));
    await user.click(screen.getByRole("button", { name: "Save draft" }));
    expect((await alice.adapter.getGame(id))!.rounds[0]!.submittedMask).toBe(0); // a draft sends nothing
    expect(screen.getByRole("button", { name: /suspect: doctor/i })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Review theory" }));
    expect(screen.getByRole("heading", { name: "Submit this theory?" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Go back" }));
    await user.click(screen.getByRole("button", { name: "Review" }));
    await user.click(screen.getByRole("button", { name: "Submit theory" }));
    expect(await screen.findByText(/your choice is sealed/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/1 of 3 submitted/i)).toBeInTheDocument();
    await stubServices(store, "Bob").adapter.submit(id, 1, CODE);
    await stubServices(store, "Carol").adapter.submit(id, 1, "pass");
    expect(await screen.findByText(/getting its result/i)).toBeInTheDocument();
    await stubServices(store, "Carol").adapter.proveRound(id, 1);
    await waitFor(async () => expect((await alice.adapter.getGame(id))!.outcome).toBe(Outcome.HonestWin));
  });

  it("lists results 0 and 2 and annulled rounds in words, and refuses to open after the last opening", async () => {
    const id = await dealt(Mode.Mole, { accusations: 2 });
    const [a, b, c] = [stubServices(store, "Alice"), stubServices(store, "Bob"), stubServices(store, "Carol")];
    // round 1: no agreement
    await a.adapter.openRound(id);
    await a.adapter.submit(id, 1, { suspect: 0, tool: 0, room: 0 });
    await b.adapter.submit(id, 1, { suspect: 1, tool: 1, room: 1 });
    await c.adapter.submit(id, 1, "pass");
    await a.adapter.proveRound(id, 1);
    // round 2: agreed and wrong
    await a.adapter.openRound(id);
    await a.adapter.submit(id, 2, { suspect: 0, tool: 0, room: 0 });
    await b.adapter.submit(id, 2, { suspect: 0, tool: 0, room: 0 });
    await c.adapter.submit(id, 2, "pass");
    await a.adapter.proveRound(id, 2);
    // round 3: annulled after the grace
    await a.adapter.openRound(id);
    await a.adapter.submit(id, 3, "pass");
    await b.adapter.submit(id, 3, "pass");
    a.dev!.skipSeconds(120);
    await a.adapter.closeRound(id, 3);
    a.dev!.skipSeconds(180);
    await a.adapter.annulRound(id, 3);
    renderWith(a, <LiveRound id={id} seat={0} />);
    const list = await screen.findByRole("list");
    expect(within(list).getByText(/round 1: no two detectives agreed/i)).toBeInTheDocument();
    expect(within(list).getByText(/round 2: .*wrong answer\. one accusation used/i)).toBeInTheDocument();
    expect(within(list).getByText(/round 3: annulled/i)).toBeInTheDocument();
    expect(screen.getByText(/wrong agreed answers left: 1/i)).toBeInTheDocument();
  });

  it("a spectator cannot open or submit", async () => {
    const id = await dealt(Mode.Mole);
    renderWith(stubServices(store, "Dave (outsider)"), <LiveRound id={id} seat={null} />);
    expect(await screen.findByRole("button", { name: /open a round/i })).toBeDisabled();
    // nor submit once a player opened one: a spectator gets no theory panel at all
    await stubServices(store, "Alice").adapter.openRound(id);
    expect(await screen.findByText(/round 1 is open/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /build theory|pass/i })).toBeNull();
  });
});

describe("Competition accusation panel (spec 003 req. 17)", () => {
  it("accuses, shows the pending check and the result; an eliminated player cannot accuse", async () => {
    const user = userEvent.setup();
    const id = await dealt(Mode.Competition);
    const alice = stubServices(store, "Alice");
    renderWith(alice, <LiveAccuse id={id} seat={0} />);
    await user.click(await screen.findByRole("button", { name: "Choose a tool" }));
    await user.click(screen.getByRole("radio", { name: /rose/i }));
    await user.click(screen.getByRole("radio", { name: /ladder/i }));
    await user.click(screen.getByRole("radio", { name: /library/i }));
    await user.click(screen.getByRole("button", { name: "Review" }));
    expect(screen.getByRole("heading", { name: "Make an accusation?" })).toBeInTheDocument();
    expect((await alice.adapter.getGame(id))!.accusations).toHaveLength(0); // nothing is sent before the confirmation
    await user.click(screen.getByRole("button", { name: /^accuse$/i }));
    expect(await screen.findByText(/lea accused\. checking it/i)).toBeInTheDocument();
    await stubServices(store, "Bob").adapter.resolveAccusation(id, 1);
    expect(await screen.findByText(/lea: incorrect, out of the game/i)).toBeInTheDocument();
    expect(screen.getByText(/you are out of this game/i)).toBeInTheDocument();
    // no way to start another accusation: the theory panel is gone, not only its last button
    expect(screen.queryByRole("button", { name: /build theory|review accusation|choose a suspect/i })).toBeNull();
  });
});

describe("Your theory (the design prototypes)", () => {
  it("passes only after its own confirmation, and keeps the draft for the next round", async () => {
    const user = userEvent.setup();
    const id = await dealt(Mode.Mole);
    const alice = stubServices(store, "Alice");
    renderWith(alice, <LiveRound id={id} seat={0} />);
    // a draft can be started before any round is open, but not sent
    await user.click(await screen.findByRole("button", { name: "Choose a suspect" }));
    await user.click(screen.getByRole("radio", { name: /theo/i }));
    expect(screen.getByRole("button", { name: "Review" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Save draft" }));
    expect(screen.queryByRole("button", { name: "Pass" })).toBeNull();
    await user.click(screen.getByRole("button", { name: /open a round/i }));
    await user.click(await screen.findByRole("button", { name: "Pass" }));
    expect(screen.getByRole("heading", { name: "Pass this round?" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Go back" }));
    expect((await alice.adapter.getGame(id))!.rounds[0]!.submittedMask).toBe(0);
    await user.click(screen.getByRole("button", { name: "Pass" }));
    await user.click(screen.getByRole("button", { name: "Confirm pass" }));
    expect(await screen.findByText(/your choice is sealed/i)).toBeInTheDocument();
  });

  it("drops a review or a pass opened for one round when another round is open instead (Codex, high)", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const onPass = vi.fn();
    const props = {
      kind: "round" as const,
      draft: { suspect: 0, tool: 1, room: 2 } as const,
      onDraft: () => {},
      ready: true,
      busy: false,
      onSubmit,
      onPass,
    };
    const { rerender } = render(<Theory {...props} target="1" />);
    await user.click(screen.getByRole("button", { name: "Review theory" }));
    expect(screen.getByText(/^Round 1\./)).toBeInTheDocument();
    rerender(<Theory {...props} target="2" />);
    expect(screen.queryByRole("button", { name: "Submit theory" })).toBeNull(); // back in the editor, draft kept
    expect(screen.getByRole("radio", { name: /rose/i })).toBeChecked();
    await user.click(screen.getByRole("button", { name: "Save draft" }));
    await user.click(screen.getByRole("button", { name: "Pass" }));
    rerender(<Theory {...props} target="3" />);
    expect(screen.queryByRole("button", { name: "Confirm pass" })).toBeNull();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(onPass).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Review theory" }));
    await user.click(screen.getByRole("button", { name: "Submit theory" }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("reminds me what my own clues say beside each group", () => {
    render(<TriplePicker name="t" value={{}} onChange={() => {}} hints={["Rose or Al", "", "Library or Cellar"]} />);
    expect(screen.getByRole("group", { name: /who.*rose or al/i })).toBeInTheDocument();
  });
});

describe("table chat on the desk", () => {
  it("puts a narrator line that arrives later after what was said meanwhile, and counts it as news", async () => {
    const id = await dealt(Mode.Mole);
    const alice = stubServices(store, "Alice");
    const onTotal = vi.fn();
    const intro = { id: "n:intro", at: 1_000, text: "The case is sealed." };
    const control: { set: (lines: { id: string; at: number; text: string }[]) => void } = { set: () => {} };
    const narrate = (lines: { id: string; at: number; text: string }[]) => control.set(lines);
    function Host() {
      const [lines, setLines] = useState([intro]);
      useEffect(() => {
        control.set = setLines;
      }, []);
      return <ChatPanel tableId={id} narration={lines} onTotal={onTotal} />;
    }
    renderWith(alice, <Host />);
    await screen.findByRole("textbox", { name: /message/i });
    const bob = stubServices(store, "Bob");
    const room = await bob.chat.join(id, bob.auth.getSession().address!);
    await room.send("still thinking");
    await screen.findByText("still thinking");
    // the result's chain time is older than the message, but it is seen only now
    const wait = { id: "n:round:1:wait", at: 2_000, text: "Round 1 is being checked." };
    act(() => narrate([intro, wait]));
    await waitFor(() => {
      const texts = screen.getAllByRole("listitem").map((li) => li.textContent ?? "");
      expect(texts.findIndex((t) => t.includes("being checked"))).toBeGreaterThan(
        texts.findIndex((t) => t.includes("still thinking")),
      );
    });
    // a line that replaces another is news too
    const before = onTotal.mock.calls.at(-1)![0] as number;
    const end = { id: "n:round:1:end", at: 2_000, text: "Round 1 ends without agreement." };
    act(() => narrate([intro, end]));
    await waitFor(() => expect(onTotal.mock.calls.at(-1)![0]).toBe(before + 1));
  });
});

describe("leaks (spec 003 req. 19)", () => {
  it("offers to report a detected leak and reports it", async () => {
    const user = userEvent.setup();
    const id = await dealt(Mode.Competition);
    const alice = stubServices(store, "Alice");
    alice.dev!.leakCard(id, 2, CAROL);
    const game = (await alice.adapter.getGame(id))!;
    renderWith(alice, <LeakNotice game={game} />);
    await user.click(screen.getByRole("button", { name: /report kai/i }));
    await waitFor(async () => expect((await alice.adapter.getGame(id))!.eliminated).toBe(4));
    void BOB;
  });
});

describe("Detective Desk (the design prototypes)", () => {
  it("opens the chat from its bubble with the narrator's intro, closes it again and counts what arrives meanwhile", async () => {
    const user = userEvent.setup();
    const id = await dealt(Mode.Mole);
    const bob = stubServices(store, "Bob");
    renderWith(bob, <GameScreen game={(await bob.adapter.getGame(id))!} />);
    // the narrator's intro is the first news at the table: the bubble already counts it
    const bubble = await screen.findByRole("button", { name: /^Table chat, \d+ unread$/ });
    await user.click(bubble);
    expect(await screen.findByText(/mole/i, { selector: "li" })).toHaveTextContent(/minutes/);
    expect(screen.getByRole("button", { name: "Fold chat" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Fold chat" }));
    expect(screen.getByRole("button", { name: "Table chat" })).toHaveFocus();
    const alice = stubServices(store, "Alice");
    const room = await alice.chat.join(id, alice.auth.getSession().address!);
    await room.send("anyone there?");
    expect(await screen.findByRole("button", { name: "Table chat, 1 unread" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Table chat, 1 unread" }));
    expect(screen.getByText("anyone there?")).toBeVisible();
    expect(screen.getByRole("button", { name: "Table chat" })).toBeInTheDocument();
  });

  it("opens the theory from the case folder and closes it with Escape", async () => {
    const user = userEvent.setup();
    const id = await dealt(Mode.Mole);
    const bob = stubServices(store, "Bob");
    renderWith(bob, <GameScreen game={(await bob.adapter.getGame(id))!} />);
    const folder = screen.getByRole("button", { name: /^Your theory\./ });
    await user.click(folder);
    expect(screen.getByRole("button", { name: "Close your theory" })).toHaveFocus();
    expect(screen.getByRole("heading", { name: "Accusation rounds" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(folder).toHaveFocus();
  });
});
