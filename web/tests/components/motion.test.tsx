// Spec 004: every picture has alt text, the timer ring shows time left, the verdict is driven by public facts only.
import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Timer } from "@/components/Timer";
import { resetPrivateImages } from "@/components/private-images";
import { TriplePicker } from "@/components/TriplePicker";
import type { GameView } from "@/chain/types";
import { accusationPose, LastVerdict, roundPose, Verdict } from "@/components/Verdict";
import { AccState, Mode, RoundState } from "@/game/constants";

const allHaveAlt = (root: HTMLElement) => [...root.querySelectorAll("img")].every((i) => i.hasAttribute("alt"));

describe("illustrations and motion (spec 004)", () => {
  it("gives every picker picture an alt attribute, from the local copies of the fixed set only", async () => {
    resetPrivateImages();
    URL.createObjectURL = (b: Blob) => `blob:test/${b.size}`;
    const fetched: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      fetched.push(String(url));
      return new Response(new Blob(["x"]));
    });
    try {
      const { container } = render(<TriplePicker value={{}} onChange={() => undefined} name="t" />);
      await waitFor(() => expect(container.querySelectorAll("img")).toHaveLength(12));
      expect(allHaveAlt(container)).toBe(true);
      expect([...container.querySelectorAll("img")].every((i) => i.src.startsWith("blob:"))).toBe(true);
      expect(fetched).toHaveLength(14); // the same fixed download for everyone, whatever is picked
    } finally {
      vi.unstubAllGlobals();
      delete (URL as { createObjectURL?: unknown }).createObjectURL;
      resetPrivateImages();
    }
  });

  it("empties the timer ring as time runs out", () => {
    const { container, rerender } = render(<Timer left={900} total={900} label="Time left" />);
    expect(container.querySelector("svg")?.getAttribute("data-share")).toBe("1.000");
    rerender(<Timer left={225} total={900} label="Time left" />);
    expect(container.querySelector("svg")?.getAttribute("data-share")).toBe("0.250");
    expect(screen.getByRole("timer")).toHaveTextContent("3:45");
  });

  it("shows the accuser's detective smug or shocked, and a stamp with the public result", () => {
    expect(accusationPose(1, true).src).toBe("/assets/detective-max-smug.png");
    expect(accusationPose(0, false).src).toBe("/assets/detective-lea-shock.png");
    const { container } = render(<Verdict kind="wrong" pose={accusationPose(0, false)} caption="Lea was wrong." />);
    expect(screen.getByText("Wrong")).toBeInTheDocument();
    expect(screen.getByAltText("Lea looks shocked")).toBeInTheDocument();
    expect(allHaveAlt(container)).toBe(true);
  });

  it("maps a round's public result to its picture", () => {
    expect(roundPose(1, false).kind).toBe("correct");
    expect(roundPose(2, false).kind).toBe("wrong");
    expect(roundPose(0, false).kind).toBe("none");
    expect(roundPose(null, true).kind).toBe("annulled");
  });

  it("shows the verdict that ended the game: a correct accusation and an honest-win round (review 004)", () => {
    const competition = {
      table: { mode: Mode.Competition },
      accusations: [{ accusationId: 1, seat: 2, state: AccState.Resolved, correct: true }],
      rounds: [],
    } as unknown as GameView;
    render(<LastVerdict game={competition} />);
    expect(screen.getByText("Correct")).toBeInTheDocument();
    expect(screen.getByAltText("Kai looks smug")).toBeInTheDocument();
    const mole = {
      table: { mode: Mode.Mole },
      accusations: [],
      rounds: [{ roundId: 3, state: RoundState.Resolved, result: 1 }],
    } as unknown as GameView;
    render(<LastVerdict game={mole} />);
    expect(screen.getAllByText("Correct")).toHaveLength(2);
  });
});
