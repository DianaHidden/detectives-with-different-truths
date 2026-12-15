// Spec 005: the disclaimer on every page and a "How to play" page a stranger can follow.
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import HowToPlay from "@/app/how-to-play/page";
import { Footer } from "@/components/Footer";

describe("launch (spec 005)", () => {
  it("shows the network note, the disclaimer and a link to the rules in the footer", () => {
    render(<Footer />);
    expect(screen.getByText("This project is not audited, endorsed or operated by Zama.")).toBeInTheDocument();
    expect(screen.getByText(/Sepolia test network · Free test ETH · No real money/)).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /how to play/i });
    expect(link).toHaveAttribute("href", "/how-to-play");
    expect(link).toHaveAttribute("target", "_blank"); // never leaves an invite link or a running game behind
  });

  it("explains both modes in plain words, with alt text on every picture", () => {
    const { container } = render(<HowToPlay />);
    expect(screen.getByRole("heading", { name: /competition/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /mole/i })).toBeInTheDocument();
    expect(screen.getByText(/exactly one is false/i)).toBeInTheDocument();
    for (const img of container.querySelectorAll("img")) expect(img.hasAttribute("alt")).toBe(true);
  });
});
