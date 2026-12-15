// A short story for every possible clue: a category and the two candidates it names (3 × 6 = 18). The story says no
// more than the clue itself, and a false clue reads exactly like a true one. The texts ship with the site and are
// the same for everyone; which one a player sees depends only on their own decrypted card, on their own device.
import { decodeMask } from "./clues";
import type { Category } from "./constants";

export interface Story {
  title: string;
  text: string;
}

const STORIES: Record<Category, Record<string, Story>> = {
  // suspects: 0 Rose, 1 the Doctor, 2 Theo, 3 Al
  0: {
    "0-1": {
      title: "The florist’s receipt",
      text: "A florist’s receipt and a prescription slip lay by the door. Only two people carry both kinds of paper around.",
    },
    "0-2": {
      title: "The long coat",
      text: "Someone in a long coat crossed the lawn at midnight. Only two people at the house wear one.",
    },
    "0-3": {
      title: "Prints at the gate",
      text: "Two sets of muddy prints lead from the gate: one light, one heavy. One of them belongs to our thief.",
    },
    "1-2": {
      title: "The heavy bag",
      text: "The night bus driver remembers a single passenger with a heavy bag. Two people here never leave home without one.",
    },
    "1-3": {
      title: "Glasses on the sill",
      text: "A pair of reading glasses was left on the windowsill. Only two of them need glasses to read.",
    },
    "2-3": {
      title: "The old tune",
      text: "Someone whistled an old tune in the hallway. Two of them know it by heart.",
    },
  },
  // tools: 0 lock picks, 1 ladder, 2 rope, 3 bolt cutter
  1: {
    "0-1": {
      title: "A clean entry",
      text: "The door was opened without a scratch, or never used at all. Picks for the lock, or a ladder to the window.",
    },
    "0-2": {
      title: "Scratches and fibres",
      text: "Fine scratches by the keyhole, frayed fibres on the sill. One of them is a false trail.",
    },
    "0-3": {
      title: "Metal filings",
      text: "Bright metal filings glitter on the floor. Two tools leave dust like that.",
    },
    "1-2": { title: "From above", text: "Whoever it was came in from above. There are only two ways up." },
    "1-3": {
      title: "The flowerbed",
      text: "Two deep marks in the flowerbed, and the gate chain is gone. Which one mattered?",
    },
    "2-3": {
      title: "The raided shed",
      text: "The garden shed was raided the night before. Two things are missing from the wall.",
    },
  },
  // rooms: 0 library, 1 kitchen, 2 greenhouse, 3 cellar
  2: {
    "0-1": { title: "Fried onions", text: "A book that smells of fried onions. It has been in two rooms tonight." },
    "0-2": {
      title: "The pressed leaf",
      text: "A fresh leaf, pressed flat between two pages. It links two rooms.",
    },
    "0-3": {
      title: "Dust and paper",
      text: "Dust on a sleeve, old paper under the nails. Two rooms would leave both.",
    },
    "1-2": {
      title: "Torn basil",
      text: "Fresh basil, torn from the stem, dropped in the corridor between two doors.",
    },
    "1-3": {
      title: "The broken jar",
      text: "A jar of preserves lies broken on the stairs. It was carried from one room to the other.",
    },
    "2-3": { title: "Damp soil", text: "Damp soil on the steps going down. It came from one of two places." },
  },
};

export function clueStory(category: Category, mask: number): Story {
  const values = decodeMask(mask);
  const story = values.length === 2 ? STORIES[category][`${values[0]}-${values[1]}`] : undefined;
  if (story === undefined) throw new RangeError("a clue names exactly two values");
  return story;
}
