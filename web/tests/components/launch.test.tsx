// Spec 005: the disclaimer on every page and a "How to play" page a stranger can follow.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import HowToPlay from "@/app/how-to-play/page";
import { Footer } from "@/components/Footer";
import { HowToPlayGuide } from "@/components/HowToPlayGuide";

describe("launch (spec 005)", () => {
  it("shows the network note, the disclaimer and a link to the rules in the footer", () => {
    render(<Footer />);
    expect(screen.getByText("This project is not audited, endorsed or operated by Zama.")).toBeInTheDocument();
    expect(screen.getByText(/Sepolia test network · Free test ETH · No real money/)).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /how to play/i });
    expect(link).toHaveAttribute("href", "/how-to-play");
    expect(link).toHaveAttribute("target", "_blank"); // never leaves an invite link or a running game behind
  });

  it("explains both modes in plain words, with alt text on every picture", async () => {
    const { container } = render(<HowToPlay />);
    expect(screen.getByRole("heading", { level: 1, name: "How to play" })).toBeInTheDocument();
    expect(screen.getByText(/exactly one is false/i)).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Competition" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("You are out of the game.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "Mole" }));
    expect(screen.getByRole("tabpanel", { name: "Mole" })).toHaveTextContent(
      /any two guesses agree on the right answer/,
    );
    expect(screen.getByText("The mole wins.")).toBeInTheDocument();
    expect(screen.queryByText("You are out of the game.")).not.toBeInTheDocument();
    for (const img of container.querySelectorAll("img")) expect(img.hasAttribute("alt")).toBe(true);
  });

  it("gives the dialog at the table the same rules, both modes at once", () => {
    render(<HowToPlayGuide />);
    expect(screen.getByRole("heading", { name: /competition/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /mole/i })).toBeInTheDocument();
    expect(screen.getByText("The mole wins.")).toBeInTheDocument();
    expect(screen.getByText(/exactly one is false/i)).toBeInTheDocument();
  });
});
