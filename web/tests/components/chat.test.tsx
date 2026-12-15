import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import { StubStore } from "@/chain/stub/store";
import { ChatPanel } from "@/components/ChatPanel";
import { Mode } from "@/game/constants";

import { makeTable, renderWith, stubServices } from "../helpers/services";

let store: StubStore;
beforeEach(() => {
  store = new StubStore();
});

const NOTICE = "Chat is not encrypted. Do not share anything secret.";

describe("chat (spec 003 req. 20)", () => {
  it("always shows the not-encrypted notice and lets a seated player talk in plain text", async () => {
    const user = userEvent.setup();
    const { id } = await makeTable(store, Mode.Competition, { join: 2 });
    renderWith(stubServices(store, "Bob"), <ChatPanel tableId={id} />);
    expect(screen.getByText(NOTICE)).toBeInTheDocument();
    const box = await screen.findByRole("textbox", { name: /message/i });
    await user.type(box, "see <b>https://evil.example</b>");
    await user.click(screen.getByRole("button", { name: /send/i }));
    const msg = await screen.findByText("see <b>https://evil.example</b>");
    expect(msg.querySelector("a, b")).toBeNull();
    expect(screen.getByText(NOTICE)).toBeInTheDocument();
  });

  it("limits a message to 500 characters", async () => {
    const { id } = await makeTable(store, Mode.Competition, { join: 2 });
    renderWith(stubServices(store, "Carol"), <ChatPanel tableId={id} />);
    const box = await screen.findByRole("textbox", { name: /message/i });
    expect(box).toHaveAttribute("maxLength", "500");
  });

  it("refuses a user who is not seated, and still shows the notice", async () => {
    const { id } = await makeTable(store, Mode.Competition, { join: 2 });
    renderWith(stubServices(store, "Dave (outsider)"), <ChatPanel tableId={id} />);
    expect(await screen.findByText(/only the three players at this table/i)).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByText(NOTICE)).toBeInTheDocument();
  });

  it("shows other players' messages as they arrive", async () => {
    const { id } = await makeTable(store, Mode.Competition, { join: 2 });
    const alice = stubServices(store, "Alice");
    renderWith(alice, <ChatPanel tableId={id} />);
    await screen.findByRole("textbox", { name: /message/i });
    const room = await stubServices(store, "Bob").chat.join(
      id,
      (await stubServices(store, "Bob").auth.getSession()).address!,
    );
    await room.send("hello from Bob");
    await waitFor(() => expect(screen.getByText("hello from Bob")).toBeInTheDocument(), { timeout: 3000 });
  });
});
