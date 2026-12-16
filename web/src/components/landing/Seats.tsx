"use client";

// The landing's "Invitations" sample (owner's pick of three prototypes, 2026-12-16: Seats): the table and its three
// chairs, in the same loop as the other two samples. Create: you sit down. Invite: two private links go out.
// Join: each link fills one seat. Start: all three are seated. The table is invented for the page.
import Image from "next/image";

import replay from "./replay.module.css";
import styles from "./seats.module.css";
import { useLoop, type LoopStep } from "./useLoop";

const STEPS: readonly LoopStep[] = [
  { name: "Create", caption: "Create a table. You take the first seat.", ms: 3400, cues: [[300, "+you"]] },
  {
    name: "Invite",
    caption: "Send each friend their own private link.",
    ms: 4600,
    cues: [
      [400, "+link-max"],
      [1500, "+link-kai"],
    ],
  },
  {
    name: "Join",
    caption: "One link opens one seat, once.",
    ms: 5200,
    cues: [
      [500, "-link-max"],
      [900, "+max"],
      [2300, "-link-kai"],
      [2700, "+kai"],
    ],
  },
  { name: "Start", caption: "When all three are seated, the cards are dealt.", ms: 4400, cues: [[600, "+full"]] },
];
const PEOPLE = [
  { id: "you", name: "You", file: "detective-lea.png", tint: "#ffe8dd" },
  { id: "max", name: "Max", file: "detective-max.png", tint: "#f9eac5" },
  { id: "kai", name: "Kai", file: "detective-kai.png", tint: "#e0eeed" },
];

function carried(step: number): string[] {
  if (step === 0) return [];
  if (step === 2) return ["you", "link-max", "link-kai"];
  return step === 3 ? ["you", "max", "kai"] : ["you"];
}

export function Seats() {
  const { root, step, has, running, turn, jump } = useLoop(STEPS, carried);
  const current = STEPS[step];
  const cue = (id: string, base: string) => `${replay.cue} ${base} ${has(id) ? replay.on : ""}`;
  const link = (id: string, who: string, code: string, place: string) => (
    <span className={cue(id, `${styles.link} ${place}`)}>
      <Image src="/assets/item-envelope.png" alt="" width={26} height={26} />
      <span>
        Link for {who}
        <small>…/join/{code}</small>
      </span>
    </span>
  );

  return (
    <div className={styles.seats} ref={root}>
      <h2>One link for each friend</h2>
      <p className="visually-hidden">
        A sample table in four steps. Create: you create a table and take the first seat. Invite: you send Max and Kai
        each their own private link. Join: each link opens one seat, once, and they sit down. Start: when all three are
        seated, the cards are dealt.
      </p>

      <div className={styles.stage} aria-hidden="true">
        {link("link-max", "Max", "7f3a", styles.left)}
        <div className={styles.figure}>
          <Image
            src="/assets/scene-waiting.png"
            alt=""
            width={1219}
            height={748}
            sizes="(max-width: 600px) 86vw, 380px"
          />
          {PEOPLE.map((p) => (
            <span key={p.id} className={cue(p.id, `${styles.seat} ${styles[p.id]}`)}>
              <span className={styles.portrait} style={{ background: p.tint }}>
                <Image src={`/assets/${p.file}`} alt="" width={60} height={80} />
              </span>
              <b>{p.name}</b>
            </span>
          ))}
        </div>
        {link("link-kai", "Kai", "c91e", styles.right)}
        <span className={cue("full", `${replay.stamp} ${styles.full}`)}>
          3 of 3<small>the game starts</small>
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
