// Design 09 landing: one Create Table call that logs in first, then a setup with its own confirmation.
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { AuthProvider, Session } from "@/auth/types";
import { StubStore } from "@/chain/stub/store";
import { WaitingRoom } from "@/components/WaitingRoom";
import { Mode } from "@/game/constants";
import { Landing } from "@/components/landing/Landing";
import { SiteNav } from "@/components/site/SiteNav";

import { makeTable, renderWith, stubServices } from "../helpers/services";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

// jsdom has no <dialog> methods, ResizeObserver, IntersectionObserver or matchMedia
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.setAttribute("open", "");
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.removeAttribute("open");
};
globalThis.ResizeObserver ??= class {
  observe() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;
globalThis.IntersectionObserver ??= class {
  observe() {}
  disconnect() {}
} as unknown as typeof IntersectionObserver;
window.matchMedia ??= ((q: string) => ({
  matches: false,
  media: q,
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
})) as unknown as typeof window.matchMedia;

describe("landing (design 09)", () => {
  it("shows a table filling up in four steps on the Invitations tab", async () => {
    renderWith(stubServices(new StubStore(), null), <Landing />);
    await userEvent.click(screen.getByRole("tab", { name: "Invitations" }));
    expect(screen.getByRole("heading", { name: "One link for each friend" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Step \d of 4: / }).map((b) => b.getAttribute("aria-label"))).toEqual(
      ["Step 1 of 4: Create", "Step 2 of 4: Invite", "Step 3 of 4: Join", "Step 4 of 4: Start"],
    );
  });

  it("shows a guess being picked, sealed and checked on the Your theory tab", async () => {
    renderWith(stubServices(new StubStore(), null), <Landing />);
    await userEvent.click(screen.getByRole("tab", { name: "Your theory" }));
    expect(screen.getByRole("heading", { name: "Who, with what, and where?" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Step \d of 3: / }).map((b) => b.getAttribute("aria-label"))).toEqual(
      ["Step 1 of 3: Pick", "Step 2 of 3: Seal", "Step 3 of 3: Check"],
    );
  });

  it("shows a sample game in five steps, with no pause control", () => {
    renderWith(stubServices(new StubStore(), null), <Landing />);
    expect(screen.getByRole("heading", { name: "A sample game in five steps" })).toBeInTheDocument();
    const steps = screen.getAllByRole("button", { name: /^Step \d of 5: / });
    expect(steps.map((b) => b.getAttribute("aria-label"))).toEqual([
      "Step 1 of 5: Deal",
      "Step 2 of 5: Compare",
      "Step 3 of 5: Doubt",
      "Step 4 of 5: Accuse",
      "Step 5 of 5: Reveal",
    ]);
    expect(steps[0]).toHaveAttribute("aria-current", "step");
    expect(screen.queryByRole("button", { name: /animations/i })).not.toBeInTheDocument();
  });

  it("names the product in the navigation and sends How to play to the full rules", () => {
    renderWith(stubServices(new StubStore(), null), <SiteNav />);
    const nav = screen.getByRole("navigation", { name: "Main" });
    expect(nav).toHaveTextContent("Whodunit");
    expect(nav.querySelector("a")).toHaveAccessibleName("Whodunit"); // the drawn letters around the glass are decoration
    expect(screen.getByRole("link", { name: "How to play" })).toHaveAttribute("href", "/how-to-play");
    expect(nav.querySelectorAll("a, button")).toHaveLength(3); // the name, the rules, Log in: no invites entry
  });

  it("has one Create Table call, a short intro and the sample tabs", () => {
    renderWith(stubServices(new StubStore(), null), <Landing />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Detectives with different truths");
    expect(screen.getAllByRole("button", { name: "Create Table" })).toHaveLength(1);
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Game table", "Invitations", "Your theory"]);
    for (const img of document.querySelectorAll("img")) expect(img.hasAttribute("alt")).toBe(true);
  });

  it("logs in first, then shows the setup, and creates the table only on its own confirmation", async () => {
    const user = userEvent.setup();
    const services = stubServices(new StubStore(), null);
    renderWith(services, <Landing />);
    await user.click(screen.getByRole("button", { name: "Create Table" }));
    expect(screen.getByRole("heading", { name: "Log in to play" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /development account/i }));
    await screen.findByRole("heading", { name: "Set up your table" });
    expect(push).not.toHaveBeenCalled(); // nothing is created before the confirmation
    expect(screen.getByText(/Game Wallet · automatic approvals on Sepolia/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Competition" }));
    await user.click(screen.getByRole("button", { name: "Create table", exact: true } as never));
    await waitFor(() => expect(push).toHaveBeenCalledWith(expect.stringMatching(/^\/table\/\d+$/)));
  });

  it("a table screen without a session offers a way in", async () => {
    const user = userEvent.setup();
    const store = new StubStore();
    const { id } = await makeTable(store, Mode.Mole, { join: 0 });
    const game = (await stubServices(store, "Alice").adapter.getGame(id))!;
    renderWith(stubServices(store, null), <WaitingRoom game={game} />);
    await user.click(screen.getByRole("button", { name: "Log in" }));
    expect(screen.getByRole("button", { name: /development account/i })).toBeInTheDocument();
  });

  it("moves between the sample tabs with the arrow keys", async () => {
    const user = userEvent.setup();
    renderWith(stubServices(new StubStore(), null), <Landing />);
    screen.getByRole("tab", { name: "Game table" }).focus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { selected: true })).toHaveTextContent("Invitations");
    expect(screen.getByRole("heading", { name: "One link for each friend" })).toBeInTheDocument();
  });

  it("never creates a second table when the setup is closed and opened again during creation (review 006)", async () => {
    const user = userEvent.setup();
    const base = stubServices(new StubStore(), "Alice");
    let finish: () => void = () => undefined;
    const createTable = vi.fn(() => new Promise<bigint>((r) => (finish = () => r(7n))));
    const adapter = new Proxy(base.adapter, {
      get: (t, prop, rcv) => (prop === "createTable" ? createTable : (Reflect.get(t, prop, rcv) as unknown)),
    });
    renderWith({ ...base, adapter }, <Landing />);
    await user.click(screen.getByRole("button", { name: "Create Table" }));
    await user.click(await screen.findByRole("button", { name: "Create table", exact: true } as never));
    await user.click(screen.getByRole("button", { name: "Close" }));
    await user.click(screen.getByRole("button", { name: "Create Table" }));
    const again = await screen.findByRole("button", { name: "Creating your table…" });
    expect(again).toBeDisabled();
    expect(createTable).toHaveBeenCalledTimes(1);
    finish();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/table/7"));
  });

  it("keeps the setup when a late email-code failure arrives after the login already finished (review 006)", async () => {
    const user = userEvent.setup();
    const listeners = new Set<() => void>();
    let session: Session = { status: "anonymous" };
    const auth: AuthProvider = {
      kind: "privy",
      getSession: () => session,
      subscribe: (fn) => (listeners.add(fn), () => listeners.delete(fn)),
      login: async () => undefined,
      logout: async () => undefined,
      accessToken: async () => null,
      email: {
        sendCode: async () => undefined,
        verify: () =>
          new Promise((_, reject) => {
            session = { status: "ready", address: "0x00000000000000000000000000000000000000b2", signedInWith: "email" };
            listeners.forEach((fn) => fn()); // the session is ready first...
            setTimeout(() => reject(new Error("late")), 30); // ...then a stale failure arrives
          }),
      },
    };
    renderWith({ ...stubServices(new StubStore(), null), auth }, <Landing />);
    await user.click(screen.getByRole("button", { name: "Create Table" }));
    await user.click(screen.getByRole("button", { name: "Continue with email" }));
    await user.type(screen.getByLabelText("Email address"), "lea@example.org");
    await user.click(screen.getByRole("button", { name: "Send code" }));
    await user.type(await screen.findByLabelText("Code"), "123456");
    await user.click(screen.getByRole("button", { name: "Log in" }));
    await screen.findByRole("heading", { name: "Set up your table" });
    await new Promise((r) => setTimeout(r, 80));
    expect(screen.getByRole("heading", { name: "Set up your table" })).toBeInTheDocument();
    expect(screen.queryByText(/didn't work or has expired/)).toBeNull();
  });

  it("shows a code error even when the email login fails at once (review 006, round 2)", async () => {
    const user = userEvent.setup();
    const anonymous: Session = { status: "anonymous" }; // a stable snapshot for useSyncExternalStore
    const auth: AuthProvider = {
      kind: "privy",
      getSession: () => anonymous,
      subscribe: () => () => undefined,
      login: async () => undefined,
      logout: async () => undefined,
      accessToken: async () => null,
      email: {
        sendCode: async () => undefined,
        verify: () => {
          throw new Error("bad code"); // synchronously
        },
      },
    };
    renderWith({ ...stubServices(new StubStore(), null), auth }, <Landing />);
    await user.click(screen.getByRole("button", { name: "Create Table" }));
    await user.click(screen.getByRole("button", { name: "Continue with email" }));
    await user.type(screen.getByLabelText("Email address"), "lea@example.org");
    await user.click(screen.getByRole("button", { name: "Send code" }));
    await user.type(await screen.findByLabelText("Code"), "000000");
    await user.click(screen.getByRole("button", { name: "Log in" }));
    expect(await screen.findByText(/didn't work or has expired/)).toBeInTheDocument();
  });
});
