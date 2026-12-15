import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { StubStore } from "@/chain/stub/store";
import { JoinSeat } from "@/components/JoinSeat";
import { WaitingRoom } from "@/components/WaitingRoom";
import { GameState, Mode, Outcome } from "@/game/constants";
import { newInviteKey } from "@/game/invite";
import { forgetInvites } from "@/game/invite-memory";
import { useGame } from "@/hooks/useGame";

import { ALICE, BOB, CAROL, makeTable, renderWith, stubServices } from "../helpers/services";

function LiveWaitingRoom({ id }: { id: bigint }) {
  const { game } = useGame(id, 50);
  return game ? <WaitingRoom game={game} autoDelayMs={0} /> : null;
}

let store: StubStore;
beforeEach(() => {
  store = new StubStore();
  forgetInvites();
  window.history.replaceState(null, "", "/");
});

describe("waiting room (spec 003 req. 11, 14)", () => {
  it("shows the creator one link per free seat with the key only in the fragment, and reissues", async () => {
    const user = userEvent.setup();
    const { id, k1 } = await makeTable(store, Mode.Competition);
    const alice = stubServices(store, "Alice");
    const { rememberInvite } = await import("@/game/invite-memory");
    rememberInvite(id, 1, k1.key);
    renderWith(alice, <WaitingRoom game={(await alice.adapter.getGame(id))!} />);
    const link1 = screen.getByLabelText(/invite link for seat 2/i);
    expect((link1 as HTMLInputElement).value).toMatch(new RegExp(`/join/${id}/1#${k1.key}$`));
    // seat 3's key is not in memory (as after a reload): offer a new link
    await user.click(screen.getByRole("button", { name: /new link for seat 3/i }));
    await waitFor(() => expect(screen.getByLabelText(/invite link for seat 3/i)).toBeInTheDocument());
    const g = (await alice.adapter.getGame(id))!;
    expect(g.table.inviteVersion[2]).toBe(1);
  });

  it("says Copied only when the link was copied, and shows it to copy by hand otherwise (review 007)", async () => {
    const user = userEvent.setup();
    const { id, k1 } = await makeTable(store, Mode.Competition);
    const alice = stubServices(store, "Alice");
    const { rememberInvite } = await import("@/game/invite-memory");
    rememberInvite(id, 1, k1.key);
    renderWith(alice, <WaitingRoom game={(await alice.adapter.getGame(id))!} />);
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockRejectedValueOnce(new Error("denied"));
    await user.click(screen.getByRole("button", { name: /copy link/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/copy it by hand/i);
    expect(screen.queryByText("Copied")).toBeNull();
    expect(screen.getByLabelText(/invite link for seat 2/i)).not.toHaveClass("visually-hidden");
    writeText.mockResolvedValueOnce(undefined);
    await user.click(screen.getByRole("button", { name: /copy link/i }));
    expect(await screen.findByText("Copied")).toBeInTheDocument();
  });

  it("other players see no links; anyone seated can leave before the start", async () => {
    const user = userEvent.setup();
    const { id } = await makeTable(store, Mode.Mole, { join: 1 });
    const bob = stubServices(store, "Bob");
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderWith(bob, <WaitingRoom game={(await bob.adapter.getGame(id))!} />);
    expect(screen.queryByLabelText(/invite link/i)).toBeNull();
    expect(screen.getByAltText("Lea")).toBeInTheDocument();
    expect(screen.getByAltText("Max")).toBeInTheDocument(); // Bob, seated at seat 2
    await user.click(screen.getByRole("button", { name: /leave table/i }));
    await user.click(screen.getByRole("button", { name: /yes, leave/i }));
    await waitFor(async () => expect((await bob.adapter.getGame(id))!.outcome).toBe(Outcome.Abandoned));
  });

  it("deals automatically when full, unless a delegation between seats is found in the recheck", async () => {
    const { id } = await makeTable(store, Mode.Mole, { join: 2 });
    const alice = stubServices(store, "Alice");
    alice.dev!.delegate(BOB, CAROL);
    renderWith(alice, <WaitingRoom game={(await alice.adapter.getGame(id))!} autoDelayMs={0} />);
    expect(await screen.findByRole("region", { name: /delegation/i })).toBeInTheDocument();
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect((await alice.adapter.getGame(id))!.state).toBe(GameState.Drawing);
  });

  it("deals automatically when full and there is no delegation", async () => {
    const { id } = await makeTable(store, Mode.Mole, { join: 2 });
    const carol = stubServices(store, "Carol");
    renderWith(carol, <LiveWaitingRoom id={id} />);
    await waitFor(async () => expect((await carol.adapter.getGame(id))!.state).toBe(GameState.Active), {
      timeout: 3000,
    });
  });
});

describe("join (spec 003 req. 12-13)", () => {
  it("reads the key from the fragment, removes it from the address bar, never shows it, and joins", async () => {
    const user = userEvent.setup();
    const { id, k1 } = await makeTable(store, Mode.Competition);
    window.history.replaceState(null, "", `/join/${id}/1#${k1.key}`);
    const onJoined = vi.fn();
    const { container } = renderWith(
      stubServices(store, "Bob"),
      <JoinSeat tableId={id} seat={1} onJoined={onJoined} />,
    );
    await waitFor(() => expect(window.location.hash).toBe(""));
    expect(window.location.pathname).toBe(`/join/${id}/1`);
    expect(container.innerHTML).not.toContain(k1.key.slice(2));
    await user.click(await screen.findByRole("button", { name: /take seat 2/i }));
    await waitFor(() => expect(onJoined).toHaveBeenCalled());
    expect((await stubServices(store, "Bob").adapter.getGame(id))!.table.seats[1]).toBe(BOB);
  });

  it("explains a missing or wrong key", async () => {
    const user = userEvent.setup();
    const { id } = await makeTable(store, Mode.Competition);
    window.history.replaceState(null, "", `/join/${id}/1`);
    const { unmount } = renderWith(stubServices(store, "Bob"), <JoinSeat tableId={id} seat={1} onJoined={vi.fn()} />);
    expect(await screen.findByText(/link is incomplete/i)).toBeInTheDocument();
    unmount();
    window.history.replaceState(null, "", `/join/${id}/1#${newInviteKey().key}`);
    renderWith(stubServices(store, "Bob"), <JoinSeat tableId={id} seat={1} onJoined={vi.fn()} />);
    await user.click(await screen.findByRole("button", { name: /take seat 2/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/not valid any more/i);
  });

  it("offers to revoke the player's own delegation in one transaction, then joins", async () => {
    const user = userEvent.setup();
    const { id, k1 } = await makeTable(store, Mode.Competition);
    const bob = stubServices(store, "Bob");
    bob.dev!.delegate(BOB, ALICE);
    window.history.replaceState(null, "", `/join/${id}/1#${k1.key}`);
    renderWith(bob, <JoinSeat tableId={id} seat={1} onJoined={vi.fn()} />);
    const notice = await screen.findByRole("region", { name: /delegation/i });
    expect(within(notice).getByText(/you let/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /take seat 2/i })).toBeDisabled();
    await user.click(within(notice).getByRole("button", { name: /revoke/i }));
    await waitFor(() => expect(screen.getByRole("button", { name: /take seat 2/i })).toBeEnabled());
  });

  it("deals once a seated player revokes a delegation in the waiting room", async () => {
    const user = userEvent.setup();
    const { id } = await makeTable(store, Mode.Competition, { join: 2 });
    const carol = stubServices(store, "Carol");
    carol.dev!.delegate(CAROL, ALICE);
    await stubServices(store, "Alice").adapter.getGame(id);
    renderWith(carol, <LiveWaitingRoom id={id} />);
    const notice = await screen.findByRole("region", { name: /delegation/i });
    await user.click(within(notice).getByRole("button", { name: /revoke/i }));
    await waitFor(async () => expect((await carol.adapter.getGame(id))!.state).toBe(GameState.Active), {
      timeout: 3000,
    });
  });

  it("lets a player who is not the creator deal after the fallback, despite the periodic recheck (round 2)", async () => {
    const { id } = await makeTable(store, Mode.Competition, { join: 2 });
    const carol = { ...stubServices(store, "Carol"), kind: "sepolia" as const }; // the creator is away
    function Room() {
      const { game } = useGame(id, 50);
      // the recheck fires several times within one fallback: it must not push the deal further
      return game ? <WaitingRoom game={game} fallbackMs={600} recheckMs={150} jitterMs={0} /> : null;
    }
    renderWith(carol, <Room />);
    await waitFor(async () => expect((await carol.adapter.getGame(id))!.state).toBe(GameState.Active), {
      timeout: 6000,
    });
  });

  it("still deals when reading the chain takes longer than the recheck interval (round 4)", async () => {
    const { id } = await makeTable(store, Mode.Competition, { join: 2 });
    const base = stubServices(store, "Carol");
    const slowGetGame = async (t: bigint) => {
      await new Promise((r) => setTimeout(r, 400)); // slower than the 150 ms recheck
      return base.adapter.getGame(t);
    };
    const slow = new Proxy(base.adapter, {
      get: (target, prop, receiver) =>
        prop === "getGame" ? slowGetGame : (Reflect.get(target, prop, receiver) as unknown),
    });
    const carol = { ...base, kind: "sepolia" as const, adapter: slow };
    function Room() {
      const { game } = useGame(id, 50);
      return game ? <WaitingRoom game={game} fallbackMs={300} recheckMs={150} jitterMs={0} /> : null;
    }
    renderWith(carol, <Room />);
    await waitFor(async () => expect((await base.adapter.getGame(id))!.state).toBe(GameState.Active), {
      timeout: 8000,
    });
  });

  it("seals even while its own deal transaction never returns (round 6)", async () => {
    const { id } = await makeTable(store, Mode.Competition, { join: 2 });
    const base = stubServices(store, "Carol");
    const stuck = new Proxy(base.adapter, {
      get: (target, prop, receiver) =>
        prop === "drawCase"
          ? () => new Promise<void>(() => undefined)
          : (Reflect.get(target, prop, receiver) as unknown),
    });
    const carol = { ...base, kind: "sepolia" as const, adapter: stuck };
    function Room() {
      const { game } = useGame(id, 50);
      return game ? <WaitingRoom game={game} fallbackMs={100} recheckMs={150} jitterMs={0} /> : null;
    }
    renderWith(carol, <Room />);
    await new Promise((r) => setTimeout(r, 400)); // Carol's drawCase is now hanging
    await stubServices(store, "Alice").adapter.drawCase(id); // someone else deals
    await waitFor(async () => expect((await base.adapter.getGame(id))!.state).toBe(GameState.Active), {
      timeout: 6000,
    });
  });

  it("never deals after the player confirmed leaving, even while the leave is still on its way (round 7)", async () => {
    const user = userEvent.setup();
    const { id } = await makeTable(store, Mode.Competition, { join: 2 });
    await stubServices(store, "Alice").adapter.drawCase(id); // the next step would be sealing
    const base = stubServices(store, "Carol");
    const sealClues = vi.fn((t: bigint, from?: `0x${string}`) => base.adapter.sealClues(t, from));
    const slowLeave = async (t: bigint) => {
      await new Promise((r) => setTimeout(r, 800));
      return base.adapter.abandonTable(t);
    };
    const adapter = new Proxy(base.adapter, {
      get: (target, prop, receiver) =>
        prop === "sealClues"
          ? sealClues
          : prop === "abandonTable"
            ? slowLeave
            : (Reflect.get(target, prop, receiver) as unknown),
    });
    const carol = { ...base, kind: "sepolia" as const, adapter };
    vi.spyOn(window, "confirm").mockReturnValue(true);
    function Room() {
      const { game } = useGame(id, 50);
      return game ? <WaitingRoom game={game} fallbackMs={300} recheckMs={100} jitterMs={0} /> : null;
    }
    renderWith(carol, <Room />);
    await user.click(await screen.findByRole("button", { name: /leave table/i }));
    await user.click(screen.getByRole("button", { name: /yes, leave/i }));
    await waitFor(async () => expect((await base.adapter.getGame(id))!.outcome).toBe(Outcome.Abandoned), {
      timeout: 4000,
    });
    expect(sealClues).not.toHaveBeenCalled();
  });

  it("resumes dealing when the player rejects the leave in their wallet (round 8)", async () => {
    const user = userEvent.setup();
    const { id } = await makeTable(store, Mode.Competition, { join: 2 });
    await stubServices(store, "Alice").adapter.drawCase(id);
    const base = stubServices(store, "Carol");
    const rejectLeave = async () => {
      await new Promise((r) => setTimeout(r, 200));
      throw new Error("UserRejected");
    };
    const adapter = new Proxy(base.adapter, {
      get: (target, prop, receiver) =>
        prop === "abandonTable" ? rejectLeave : (Reflect.get(target, prop, receiver) as unknown),
    });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    function Room() {
      const { game } = useGame(id, 50);
      return game ? <WaitingRoom game={game} fallbackMs={300} recheckMs={100} jitterMs={0} /> : null;
    }
    renderWith({ ...base, kind: "sepolia" as const, adapter }, <Room />);
    await user.click(await screen.findByRole("button", { name: /leave table/i }));
    await user.click(screen.getByRole("button", { name: /yes, leave/i }));
    await waitFor(async () => expect((await base.adapter.getGame(id))!.state).toBe(GameState.Active), {
      timeout: 4000,
    });
  });

  it("explains another player's delegation without offering a revoke", async () => {
    const { id, k1 } = await makeTable(store, Mode.Competition);
    const bob = stubServices(store, "Bob");
    bob.dev!.delegate(ALICE, BOB);
    window.history.replaceState(null, "", `/join/${id}/1#${k1.key}`);
    renderWith(bob, <JoinSeat tableId={id} seat={1} onJoined={vi.fn()} />);
    const notice = await screen.findByRole("region", { name: /delegation/i });
    expect(within(notice).getByText(/must revoke it/i)).toBeInTheDocument();
    expect(within(notice).queryByRole("button", { name: /revoke/i })).toBeNull();
    expect(screen.getByRole("button", { name: /take seat 2/i })).toBeDisabled();
  });
});

describe("seat detectives (owner decision 2026-12-14)", () => {
  it("on the invitation: the host's detective and the one I will play, nobody else (owner 2026-12-15)", async () => {
    const { id, k1 } = await makeTable(store, Mode.Competition);
    window.history.replaceState(null, "", `/join/${id}/1#${k1.key}`);
    const { container } = renderWith(stubServices(store, "Bob"), <JoinSeat tableId={id} seat={1} onJoined={vi.fn()} />);
    await screen.findByRole("button", { name: /take seat 2/i });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("You're invited to solve a case");
    const imgs = [...container.querySelectorAll("dl img")].map((i) => i.getAttribute("src") ?? "");
    expect(imgs.filter((s) => s.includes("detective-lea"))).toHaveLength(1);
    expect(imgs.filter((s) => s.includes("detective-max"))).toHaveLength(1);
    expect(imgs.some((s) => s.includes("detective-kai"))).toBe(false);
    expect(screen.getByText("Competition")).toBeInTheDocument();
    expect(screen.getByText("15 minutes")).toBeInTheDocument();
  });

  it("the invitation asks a visitor without a session to log in, and says so when the seat is gone", async () => {
    const { id, k1 } = await makeTable(store, Mode.Mole);
    window.history.replaceState(null, "", `/join/${id}/1#${k1.key}`);
    const { unmount } = renderWith(stubServices(store, null), <JoinSeat tableId={id} seat={1} onJoined={vi.fn()} />);
    expect(await screen.findByRole("button", { name: "Log in to join" })).toBeInTheDocument();
    unmount();
    const { id: full, k1: used } = await makeTable(store, Mode.Mole, { join: 1 });
    window.history.replaceState(null, "", `/join/${full}/1#${used.key}`);
    renderWith(stubServices(store, "Carol"), <JoinSeat tableId={full} seat={1} onJoined={vi.fn()} />);
    expect(await screen.findByRole("heading", { name: "This seat is taken" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to home" })).toHaveAttribute("href", "/");
    expect(screen.getByRole("alert")).toHaveTextContent(/already filled this seat/i);
  });

  it("names the account that will take the seat, and shows a seated player their real seat", async () => {
    const user = userEvent.setup();
    const { id, k1, k2 } = await makeTable(store, Mode.Mole);
    window.history.replaceState(null, "", `/join/${id}/1#${k1.key}`);
    const bob = stubServices(store, "Bob");
    const { unmount } = renderWith(bob, <JoinSeat tableId={id} seat={1} onJoined={vi.fn()} />);
    expect(await screen.findByText(/signed in as bob/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Take seat 2" }));
    await waitFor(async () => expect((await bob.adapter.getGame(id))!.table.seats[1]).toBe(BOB));
    unmount();
    // the same player opens the other seat's link: the letter is about the seat they have, not that one
    window.history.replaceState(null, "", `/join/${id}/2#${k2.key}`);
    renderWith(bob, <JoinSeat tableId={id} seat={2} onJoined={vi.fn()} />);
    expect(await screen.findByText("Accepted · Seat 2")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /take seat/i })).toBeNull();
  });

  it("once seated: every taken seat shows its own detective", async () => {
    const { id } = await makeTable(store, Mode.Mole, { join: 2 });
    const carol = stubServices(store, "Carol");
    const { container } = renderWith(
      carol,
      <WaitingRoom game={(await carol.adapter.getGame(id))!} autoDelayMs={999_999} />,
    );
    const imgs = [...container.querySelectorAll("ul[aria-label='Seats'] img")].map((i) => i.getAttribute("alt"));
    expect(imgs).toEqual(["Lea", "Max", "Kai"]);
    expect(screen.getByText("You · Seat 3").closest("li")).toHaveTextContent("Kai");
  });
});

describe("leaving belongs to the wallet that confirmed it", () => {
  it("the adapter refuses to abandon the table for another wallet than the one that confirmed", async () => {
    const { id } = await makeTable(store, Mode.Mole, { join: 1 });
    const bob = stubServices(store, "Bob");
    const alice = stubServices(store, "Alice");
    const aliceAddress = alice.auth.getSession().address!;
    await expect(bob.adapter.abandonTable(id, aliceAddress)).rejects.toThrow(/wallet changed/i);
    expect((await bob.adapter.getGame(id))!.outcome).not.toBe(Outcome.Abandoned);
  });
});
