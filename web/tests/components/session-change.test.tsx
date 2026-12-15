import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ServicesProvider } from "@/app/providers";
import { StubStore } from "@/chain/stub/store";
import { ChatPanel } from "@/components/ChatPanel";
import { ClueCard } from "@/components/ClueCard";
import { MyCardsView, useMyCards } from "@/components/MyCards";
import { loadPrivateImages, PRIVATE_IMAGES, privateImageUrl, resetPrivateImages } from "@/components/private-images";
import { RoleCard } from "@/components/RoleCard";
import { Mode } from "@/game/constants";

import { makeTable, stubServices } from "../helpers/services";

let store: StubStore;
beforeEach(() => {
  store = new StubStore();
});

function Cards({ id }: { id: bigint }) {
  const { cards, error } = useMyCards(id, true);
  return <MyCardsView cards={cards} error={error} />;
}

describe("a change of wallet hides the previous player's cards and chat", () => {
  it("hides the cards at once and shows only the new wallet's own", async () => {
    const { id } = await makeTable(store, Mode.Mole, { join: 2, deal: true });
    const services = stubServices(store, "Alice");
    render(
      <ServicesProvider value={services}>
        <Cards id={id} />
      </ServicesProvider>,
    );
    const role = await screen.findByLabelText("Your role");
    const aliceText = role.textContent;
    act(() => services.chooseAccount!("Dave (outsider)")); // not seated: the cards must vanish, not linger
    expect(screen.queryByLabelText("Your role")).toBeNull();
    expect(screen.queryByText(aliceText ?? "")).toBeNull();
  });

  it("starts a fresh chat panel with no history for a new wallet", async () => {
    const { id } = await makeTable(store, Mode.Competition, { join: 2 });
    const services = stubServices(store, "Bob");
    const bob = services.auth.getSession().address!;
    const room = await services.chat.join(id, bob);
    await room.send("only for the table");
    render(
      <ServicesProvider value={services}>
        <ChatPanel tableId={id} />
      </ServicesProvider>,
    );
    await screen.findByText("only for the table");
    act(() => services.chooseAccount!("Dave (outsider)"));
    expect(screen.queryByText("only for the table")).toBeNull();
    await screen.findByText(/only the three players/i);
  });
});

describe("private card pictures", () => {
  beforeEach(() => {
    resetPrivateImages();
    URL.createObjectURL = (b: Blob) => `blob:test/${b.size}`;
  });
  afterEach(() => {
    resetPrivateImages();
    vi.unstubAllGlobals();
    delete (URL as { createObjectURL?: unknown }).createObjectURL;
  });

  it("downloads the same fixed set for everyone, before and independent of any card", async () => {
    const fetched: string[] = [];
    const fetcher = vi.fn(async (url: string | URL | Request) => {
      fetched.push(String(url));
      return new Response(new Blob(["x"]));
    }) as unknown as typeof fetch;
    const images = await loadPrivateImages(fetcher);
    expect(fetched).toEqual(PRIVATE_IMAGES.map((n) => privateImageUrl(n)));
    expect(images.size).toBe(PRIVATE_IMAGES.length);
    expect(PRIVATE_IMAGES).toHaveLength(14); // 12 items and both role icons
  });

  it("never points a card picture at the network", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(new Blob(["x"]))),
    );
    const { container } = render(
      <>
        <ClueCard clue={{ slot: 0, category: 1, mask: 0b0101 }} index={0} />
        <RoleCard card={255} />
        <RoleCard card={5} />
      </>,
    );
    await waitFor(() => expect(container.querySelectorAll("img")).toHaveLength(5)); // seal, 2 candidates, 2 role icons
    for (const img of container.querySelectorAll("img")) expect(img.getAttribute("src")).toMatch(/^blob:/);
  });
});
