"use client";

// The landing's "Your theory" sample (owner's pick, 2026-12-16: Sealing, with a new last frame): the Game table's
// loop continued for one guess. Pick: three choices. Seal: they turn face down. Check: the three slip into one
// sealed envelope and only the verdict comes out. The guess is invented for the page.
import Image from "next/image";

import replay from "./replay.module.css";
import styles from "./sealing.module.css";
import { useLoop, type LoopStep } from "./useLoop";

const STEPS: readonly LoopStep[] = [
  { name: "Pick", caption: "One suspect, one tool, one room.", ms: 3600, cues: [[250, "+cards"]] },
  {
    name: "Seal",
    caption: "Your guess is encrypted on your device. Nobody sees it.",
    ms: 4400,
    cues: [[700, "+shut"]],
  },
  {
    name: "Check",
    caption: "Everyone learns only whether it was right.",
    ms: 5000,
    cues: [
      [400, "+envelope"],
      [1700, "+verdict"],
    ],
  },
];
const CHOICES = [
  { ask: "Who", file: "suspect-rose.png", name: "Rose", tint: "#ffe8dd" },
  { ask: "With what", file: "tool-ladder.png", name: "Ladder", tint: "#f9eac5" },
  { ask: "Where", file: "room-library.png", name: "Library", tint: "#e0eeed" },
];

function carried(step: number): string[] {
  return step === 0 ? [] : step === 1 ? ["cards"] : ["cards", "shut"];
}

export function Sealing() {
  const { root, step, has, running, turn, jump } = useLoop(STEPS, carried);
  const current = STEPS[step];
  const cards = [has("cards") ? styles.on : "", has("shut") ? styles.shut : "", has("envelope") ? styles.away : ""];

  return (
    <div className={styles.sealing} ref={root}>
      <h2>Who, with what, and where?</h2>
      <p className="visually-hidden">
        A sample guess in three steps. Pick: Rose, with the ladder, in the library. Seal: the guess is encrypted on your
        device and nobody sees it. Check: it goes in sealed, and everyone learns only that it was correct: you win.
      </p>

      <div className={styles.stage} aria-hidden="true">
        {CHOICES.map((c, i) => (
          <div key={c.ask} className={`${styles.card} ${cards.join(" ")}`} style={{ "--i": i } as never}>
            <span className={styles.turn}>
              <span className={styles.face} style={{ background: c.tint }}>
                <small>{c.ask}</small>
                <span className={styles.shot}>
                  <Image src={`/assets/${c.file}`} alt="" width={200} height={200} />
                </span>
                <b>{c.name}</b>
              </span>
              <span className={styles.back}>
                <i>
                  <Image src="/assets/item-lock.png" alt="" width={14} height={14} />
                  Sealed
                </i>
              </span>
            </span>
          </div>
        ))}
        <span className={`${styles.envelope} ${has("envelope") ? styles.on : ""}`}>
          <Image src="/assets/item-envelope.png" alt="" width={260} height={260} />
        </span>
        <span className={`${replay.cue} ${replay.stamp} ${styles.verdict} ${has("verdict") ? replay.on : ""}`}>
          Correct<small>you win</small>
        </span>
      </div>

      <div className={`${replay.strip} ${styles.caption}`} aria-hidden="true">
        <span className={replay.number}>{step + 1}</span>
        <p key={step}>
          <small>{current.name}</small>
          {current.caption}
        </p>
      </div>
      <div className={replay.dots} style={{ "--step": `${current.ms}ms` } as never}>
        {STEPS.map((s, i) => (
          <button
            key={s.name}
            type="button"
            aria-label={`Step ${i + 1} of ${STEPS.length}: ${s.name}`}
            aria-current={i === step ? "step" : undefined}
            data-done={i < step ? "" : undefined}
            onClick={() => jump(i)}
          >
            {i === step && running ? <i key={`${step}-${turn}`} /> : null}
          </button>
        ))}
      </div>
    </div>
  );
}
