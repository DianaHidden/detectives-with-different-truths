// The rules for someone who has never played (spec 005 req. 1, 5), in plain words. One text for the
// "How to play" page and for the dialog a player opens at the table, so the two can never disagree.
import type { ReactNode } from "react";

import { ROOMS, SUSPECTS, TOOLS } from "@/game/constants";

export type Chapter = { title: string; lead: ReactNode; body?: string };

export const CASE: Chapter = {
  title: "The case",
  lead: (
    <>
      A crime happened: <strong>one of four suspects, with one of four tools, in one of four rooms.</strong>
    </>
  ),
  body: "The contract draws the case at random and keeps it sealed, like a letter in an envelope that nobody can open, not the players and not us. It is opened only when the game ends.",
};

export const CLUES: Chapter = {
  title: "Your clues",
  lead: (
    <>
      Each of the three detectives gets four clues. Of the twelve at the table, <strong>exactly one is false.</strong>
    </>
  ),
  body: "A clue reads, for example, “The tool is the rope or the bolt cutter”. Only you can read yours: they are unsealed on your device. Which clue is the false one stays sealed; in Mole mode the mole knows the case and can spot the false clue if it is theirs.",
};

export const TALK: Chapter = {
  title: "Talk",
  lead: (
    <>
      Compare clues in the table chat. Ask, doubt and bluff: <strong>you may tell the truth or lie.</strong>
    </>
  ),
  body: "The chat is not encrypted, so never paste anything secret there.",
};

export const NEED = {
  title: "What you need",
  lead: (
    <>
      Two friends and a way to log in. <strong>Nothing costs real money.</strong>
    </>
  ),
  items: [
    { image: "detective-max.png", title: "Two friends", text: "Each with their own device." },
    {
      image: "item-key.png",
      title: "A way to log in",
      text: "An email address or a personal wallet. A game wallet is made for you; it usually gets a little free test ETH automatically (once per address, within a daily limit).",
    },
    {
      image: "item-envelope.png",
      title: "A table",
      text: "Create one and send each friend their own invite link. The game starts when all three are in.",
    },
  ],
};

export const END = {
  title: "When the game ends",
  lead: (
    <>
      The winner is usually shown at once. <strong>About twenty minutes later the envelope opens.</strong>
    </>
  ),
  steps: [
    { when: "Right away", title: "The winner", text: "Usually shown the moment the game ends." },
    {
      when: "About 20 minutes",
      title: "The wait",
      text: "Until the blockchain can no longer undo the end of the game. Keep the results page open, it does the rest by itself.",
    },
    {
      when: "Then",
      title: "The reveal",
      text: "Everyone sees the case and which clue was the false one. The cards themselves stay private.",
    },
  ],
  fine: "In Mole mode the mole’s seat is revealed too, and so is the wrong answer of every round whose wrong agreement was applied: if only two detectives submitted in that round, everyone then knows both of their guesses. If a Mole game ended because someone leaked their cards, the winner is known only after that reveal.",
};

export type ModeKey = "competition" | "mole";
export type ModeRules = { name: string; time: string; lead: string; rules: string[]; outcomes: [string, string][] };

export const MODES: Record<ModeKey, ModeRules> = {
  competition: {
    name: "Competition",
    time: "15 minutes by default",
    lead: "Everyone for themselves. The first correct accusation wins.",
    rules: [
      "Accuse at any time: pick a suspect, a tool and a room.",
      "Your guess is encrypted on your device and nobody ever sees it. Everyone learns only whether it was right.",
      "One accusation is checked at a time; the next waits.",
      "The check must be proven within three minutes. The site does this by itself.",
      "A correct accusation by a player put out for leaking their cards meanwhile ends the game in a draw.",
    ],
    outcomes: [
      ["Correct", "You win, even after the timer."],
      ["Wrong", "You are out of the game."],
      ["No proof in three minutes", "The accusation is cancelled and the game is a draw."],
      ["Time runs out", "With no correct accusation, nobody wins."],
    ],
  },
  mole: {
    name: "Mole",
    time: "25 minutes by default",
    lead: "One of you secretly knows the case. The honest detectives win when any two guesses agree on the right answer.",
    rules: [
      "The two honest detectives do not know who the mole is.",
      "Anyone can open a round, at most six per game.",
      "For up to two minutes each detective submits a guess or passes, in secret. The round closes sooner if all three have submitted or the game timer ends.",
      "With fewer than two submissions the round simply has no agreement.",
      "Otherwise its result must be proven within three minutes, or the round is annulled: it uses up one of the six rounds but no accusation.",
    ],
    outcomes: [
      ["Two agree on the right answer", "The honest detectives win, even if the round finishes after the timer."],
      ["Two agree on a wrong answer", "The table uses up one of its accusations (one or two, set by the creator)."],
      ["Accusations used up, sixth round fails, or time is up", "The mole wins."],
      ["Last possible round not checked in time", "Nobody wins."],
    ],
  },
};

export const LINEUP = [
  { label: "Suspects", items: SUSPECTS },
  { label: "Tools", items: TOOLS },
  { label: "Rooms", items: ROOMS },
];
