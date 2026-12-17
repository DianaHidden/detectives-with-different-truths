import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DealTable } from "@/components/DealTable";

// The deal at the waiting room's table (the design prototypes): its words follow the public phase only.
describe("the deal at the table", () => {
  const portraits = { current: [] as (HTMLElement | null)[] };

  it("tells each phase, for a seated player in Mole and for a watcher", async () => {
    const props = { seated: true, mole: true, portraits, onLand: () => {}, onDealt: () => {} };
    const { rerender } = render(<DealTable phase="draw" {...props} />);
    expect(screen.getByRole("status")).toHaveTextContent("Drawing the secret case");
    rerender(<DealTable phase="seal" {...props} />);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Sealing everyone's clues"), {
      timeout: 3000,
    });
    expect(screen.getByRole("status")).toHaveTextContent("Four and a role card for each of you");
    rerender(<DealTable phase="seal" {...props} seated={false} mole={false} />);
    expect(screen.getByRole("status")).toHaveTextContent(
      "Four for each detective, locked so only they can open theirs.",
    );
  });

  it("holds the deck while a delegation blocks the table", () => {
    render(<DealTable phase="wait" seated mole={false} portraits={portraits} onLand={() => {}} onDealt={() => {}} />);
    expect(screen.getByRole("status")).toHaveTextContent("The cards wait");
  });

  it("deals four cards to each seat, then hands over to the desk once", async () => {
    const onLand = vi.fn();
    const onDealt = vi.fn();
    render(<DealTable phase="done" seated mole={false} portraits={portraits} onLand={onLand} onDealt={onDealt} />);
    await waitFor(() => expect(onDealt).toHaveBeenCalledTimes(1), { timeout: 4000 });
    expect(onLand).toHaveBeenCalledTimes(12);
    for (const seat of [0, 1, 2]) expect(onLand.mock.calls.filter(([s]) => s === seat)).toHaveLength(4);
  });
});
