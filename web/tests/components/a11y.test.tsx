// Spec 003 req. 26: every image has alt text (empty for decorative ones), every control has an accessible name.
import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { StubStore } from "@/chain/stub/store";
import { GameScreen } from "@/components/GameScreen";
import { ResultsScreen } from "@/components/ResultsScreen";
import { WaitingRoom } from "@/components/WaitingRoom";
import { Mode } from "@/game/constants";

import { makeTable, renderWith, stubServices } from "../helpers/services";

let store: StubStore;
beforeEach(() => {
  store = new StubStore();
});

/** A simple accessible name: aria-label, aria-labelledby, an associated label, or own text. */
function nameOf(el: HTMLElement): string {
  const byId = el.getAttribute("aria-labelledby");
  const fromIds = byId
    ? byId
        .split(" ")
        .map((id) => document.getElementById(id)?.textContent ?? "")
        .join(" ")
    : "";
  const labels =
    "labels" in el ? [...((el as HTMLInputElement).labels ?? [])].map((l) => l.textContent ?? "").join(" ") : "";
  return [el.getAttribute("aria-label") ?? "", fromIds, labels, el.textContent ?? "", el.getAttribute("title") ?? ""]
    .join(" ")
    .trim();
}

function check(container: HTMLElement) {
  for (const img of container.querySelectorAll("img")) expect(img.hasAttribute("alt"), img.outerHTML).toBe(true);
  const controls = [...container.querySelectorAll("button, input, select, textarea, a[href]")] as HTMLElement[];
  for (const c of controls) {
    if (c instanceof HTMLInputElement && c.type === "hidden") continue;
    expect(nameOf(c), c.outerHTML).not.toBe("");
  }
}

describe("accessibility", () => {
  it("waiting room", async () => {
    const { id } = await makeTable(store, Mode.Mole, { join: 1 });
    const a = stubServices(store, "Alice");
    const { container } = renderWith(a, <WaitingRoom game={(await a.adapter.getGame(id))!} />);
    check(container);
  });

  it("game screens of both modes", async () => {
    for (const mode of [Mode.Mole, Mode.Competition]) {
      const { id } = await makeTable(store, mode, { join: 2, deal: true });
      const b = stubServices(store, "Bob");
      const { container, unmount } = renderWith(b, <GameScreen game={(await b.adapter.getGame(id))!} />);
      await screen.findAllByRole("article");
      check(container);
      unmount();
    }
  });

  it("results screen", async () => {
    const { id } = await makeTable(store, Mode.Competition, { join: 2, deal: true });
    const a = stubServices(store, "Alice");
    a.dev!.skipSeconds(900);
    await a.adapter.finalize(id);
    const { container } = renderWith(a, <ResultsScreen game={(await a.adapter.getGame(id))!} />);
    await screen.findByRole("table");
    check(container);
  });
});
