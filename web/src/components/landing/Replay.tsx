"use client";

// The landing's "Game table" sample (owner's pick of the prototypes, 2026-12-16: Replay, staged as "Sides"): one
// short made-up game plays on a loop in five steps. Each detective's hand sits beside them (Max's over his cap),
// speech arrives one line at a time in its own lane, and nothing is drawn on top of the figures.
// The game is invented for the page: no table, no chain, no clue of any real player is involved.
import Image from "next/image";

import styles from "./replay.module.css";
import { useLoop, type LoopStep } from "./useLoop";

type Step = LoopStep & { told: string };

const HANDS = ["hand-lea", "hand-max", "hand-kai"] as const;
const STEPS: readonly Step[] = [
  {
    name: "Deal",
    caption: "Each detective gets four private clues.",
    told: "Lea, Max and Kai are each dealt four cards.",
    ms: 3600,
    cues: [
      [200, "+hand-lea"],
      [800, "+hand-max"],
      [1400, "+hand-kai"],
    ],
  },
  {
    name: "Compare",
    caption: "Compare them in chat. Truth or bluff, your call.",
    told: "Lea says her card names the ladder or the bolt cutter. Kai has the same card and asks if it is the ladder.",
    ms: 5600,
    cues: [
      [300, "+lea-1"],
      [2300, "+kai-1"],
    ],
  },
  {
    name: "Doubt",
    caption: "Exactly one of the twelve clues is false.",
    told: "Max says his card names the rope or the lock picks, which fits neither. One of his cards is marked as the false clue.",
    ms: 6000,
    cues: [
      [300, "+max-1"],
      [2100, "+liar"],
      [3300, "+stamp-false"],
    ],
  },
  {
    name: "Accuse",
    caption: "Name the suspect, the tool and the room.",
    told: "Lea accuses in secret: Rose, with the ladder, in the library.",
    ms: 5600,
    cues: [
      [300, "+lea-2"],
      [1900, "+guess"],
    ],
  },
  {
    name: "Reveal",
    caption: "The contract checks the guess without opening the case.",
    told: "The guess is correct and Lea wins.",
    ms: 4800,
    cues: [[600, "+stamp-right"]],
  },
];
const GUESS = [
  { file: "suspect-rose.png", name: "Rose", tint: "#ffe8dd" },
  { file: "tool-ladder.png", name: "Ladder", tint: "#f9eac5" },
  { file: "room-library.png", name: "Library", tint: "#e0eeed" },
];

/** What is already on the stage when a step begins: the hands once dealt, and the guess while it is checked. */
function carried(step: number): string[] {
  if (step === 0) return [];
  return step === 4 ? [...HANDS, "guess"] : [...HANDS];
}

function Hand({ who, on, liar = false }: { who: string; on: boolean; liar?: boolean }) {
  return (
    <span className={`${styles.hand} ${on ? styles.on : ""}`}>
      <span className={styles.row}>
        {[0, 1, 2, 3].map((i) => (
          <i key={i} className={`${styles.card} ${liar && i === 1 ? styles.liar : ""}`} style={{ "--i": i } as never} />
        ))}
      </span>
      <small>{who}</small>
    </span>
  );
}

export function Replay() {
  const { root, step, has, running, turn, jump } = useLoop(STEPS, carried);
  const cue = (id: string, base: string) => `${styles.cue} ${base} ${has(id) ? styles.on : ""}`;
  const say = (id: string, who: string, text: string, tail: string) => (
    <p className={cue(id, `${styles.bubble} ${tail}`)}>
      <b>{who}</b>
      {text}
    </p>
  );
  const current = STEPS[step];

  return (
    <div className={styles.replay} ref={root}>
      <h2 className="visually-hidden">A sample game in five steps</h2>
      <ol className="visually-hidden">
        {STEPS.map((s) => (
          <li key={s.name}>
            {s.name}: {s.caption} {s.told}
          </li>
        ))}
      </ol>

      <div className={styles.stage} aria-hidden="true">
        <div className={styles.sayL}>
          {say("lea-1", "Lea", "Mine says the ladder or the bolt cutter.", styles.tailRight)}
          {say("lea-2", "Lea", "I accuse. Sealed on my device.", styles.tailRight)}
        </div>
        <div className={styles.guessCell}>
          <span className={cue("guess", styles.guess)}>
            {GUESS.map((g, i) => (
              <span key={g.name} style={{ "--i": i, background: g.tint } as never}>
                <Image src={`/assets/${g.file}`} alt="" width={48} height={48} />
                {g.name}
              </span>
            ))}
          </span>
        </div>
        <div className={styles.handL}>
          <Hand who="Lea" on={has("hand-lea")} />
        </div>

        <div className={styles.top}>
          {say("max-1", "Max", "Odd. Mine says the rope or the lock picks.", styles.tailDown)}
          <Hand who="Max" on={has("hand-max")} liar={has("liar")} />
        </div>
        <div className={styles.figure}>
          <Image
            src="/assets/scene-hero.png"
            alt=""
            width={1985}
            height={1439}
            sizes="(max-width: 760px) 86vw, 460px"
          />
        </div>

        <div className={styles.sayR}>{say("kai-1", "Kai", "Same card here. So it’s the ladder?", styles.tailLeft)}</div>
        <div className={styles.stampCell}>
          <span className={cue("stamp-false", styles.stamp)}>
            1 of 12<small>is false</small>
          </span>
          <span className={cue("stamp-right", styles.stamp)}>
            Correct<small>Lea wins</small>
          </span>
        </div>
        <div className={styles.handR}>
          <Hand who="Kai" on={has("hand-kai")} />
        </div>
      </div>

      <div className={styles.strip} aria-hidden="true">
        <span className={styles.number}>{step + 1}</span>
        <p key={step}>
          <small>{current.name}</small>
          {current.caption}
        </p>
      </div>
      <div className={styles.dots} style={{ "--step": `${current.ms}ms` } as never}>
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
