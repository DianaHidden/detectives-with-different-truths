"use client";

// The "How to play" page as a poster (owner's pick of three prototypes, 2026-12-15): a big title over the
// detectives, a pink tape, numbered chapters with a pinned picture each, and a switch between the two modes.
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import { DETECTIVES } from "@/game/constants";

import { Opening } from "./Opening";
import { CASE, CLUES, END, LINEUP, MODES, NEED, TALK, type Chapter, type ModeKey } from "./content";
import styles from "./poster.module.css";

const art = (file: string) => `/assets/${file}`;
const CHAPTERS = [
  ["case", "The case"],
  ["clues", "Your clues"],
  ["talk", "Talk"],
  ["ways", "Two ways to play"],
  ["need", "What you need"],
  ["end", "The ending"],
] as const;
const MODE_KEYS: ModeKey[] = ["competition", "mole"];

function Face({ file }: { file: string }) {
  return (
    <span className={styles.who}>
      <Image src={art(file)} alt="" width={60} height={80} />
    </span>
  );
}

function Lineup() {
  return (
    <>
      <div className={styles.lineup}>
        {LINEUP.map((row) => (
          <div key={row.label} className={styles.row}>
            <span className={styles.label}>{row.label}</span>
            {row.items.map((item) => (
              <figure key={item.name} className={styles.tile}>
                <Image src={art(item.image)} alt="" width={72} height={72} />
                <figcaption>{item.name}</figcaption>
              </figure>
            ))}
          </div>
        ))}
      </div>
      <p className={styles.sum}>
        <Image src={art("item-envelope.png")} alt="" width={54} height={54} />
        <span>
          4 × 4 × 4 = 64 possible cases<small>One is drawn and sealed. Nobody holds it.</small>
        </span>
      </p>
    </>
  );
}

function Hands() {
  return (
    <div className={styles.hands}>
      {DETECTIVES.map((d) => (
        <div key={d.name} className={styles.hand}>
          <Face file={d.image} />
          <b>{d.name}</b>
          <span className={styles.cards}>
            <i />
            <i />
            <i />
            <i />
          </span>
        </div>
      ))}
      <span className={styles.stamp}>
        1 of 12<small>is false</small>
      </span>
    </div>
  );
}

function Chat() {
  // three people at the table: Lea, Max and you (your own lines sit on the right, without a portrait)
  const line = (who: "Lea" | "Max" | "You", text: string) => (
    <div className={`${styles.bubble} ${who === "You" ? styles.mine : ""}`}>
      {who === "You" ? null : <Face file={`detective-${who.toLowerCase()}.png`} />}
      <p>
        <span className={styles.by}>{who}: </span>
        {text}
      </p>
    </div>
  );
  return (
    <>
      <div className={styles.chat}>
        {line("Lea", "Mine says the rope or the bolt cutter.")}
        {line("Max", "Then it wasn’t the ladder. Unless yours is the lie.")}
        {line("You", "Or you’re bluffing, Max.")}
        {line("Lea", "Kitchen is out on two of my cards.")}
      </div>
      <span className={styles.warn}>
        <Image src={art("item-lock.png")} alt="" width={22} height={22} />
        Chat is not encrypted
      </span>
    </>
  );
}

function Modes() {
  const [mode, setMode] = useState<ModeKey>("competition");
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const m = MODES[mode];
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    const next = mode === "competition" ? 1 : 0;
    setMode(MODE_KEYS[next]);
    tabs.current[next]?.focus();
  };
  return (
    <>
      <div className={styles.switch} role="tablist" aria-label="Game mode" data-mode={mode} onKeyDown={onKey}>
        <i aria-hidden="true" />
        {MODE_KEYS.map((k, i) => (
          <button
            key={k}
            type="button"
            role="tab"
            id={`mode-tab-${k}`}
            aria-selected={mode === k}
            aria-controls={`mode-panel-${k}`}
            tabIndex={mode === k ? 0 : -1}
            ref={(b) => {
              tabs.current[i] = b;
            }}
            onClick={() => setMode(k)}
          >
            {MODES[k].name}
          </button>
        ))}
      </div>
      <div
        key={mode}
        id={`mode-panel-${mode}`}
        tabIndex={0}
        role="tabpanel"
        aria-labelledby={`mode-tab-${mode}`}
        className={`${styles.mode} ${mode === "mole" ? styles.night : ""}`}
      >
        <div>
          <p className={styles.time}>{m.time}</p>
          <h3>{m.lead}</h3>
          <ul className={styles.rules}>
            {m.rules.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
        <dl className={styles.outcomes}>
          {m.outcomes.map(([when, what]) => (
            <div key={when}>
              <dt>{when}</dt>
              <dd>{what}</dd>
            </div>
          ))}
        </dl>
      </div>
    </>
  );
}

export function Poster() {
  const root = useRef<HTMLElement>(null);
  const [here, setHere] = useState<string>("case");

  // Chapters below the fold rise in once as they are reached; whatever is already on screen never hides.
  useEffect(() => {
    const el = root.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const rise = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          e.target.classList.remove(styles.wait);
          rise.unobserve(e.target);
        }
      },
      { rootMargin: "0px 0px -80px" },
    );
    if (!calm) {
      for (const s of el.querySelectorAll<HTMLElement>("[data-rise]")) {
        if (s.getBoundingClientRect().top < window.innerHeight) continue;
        s.classList.add(styles.wait);
        rise.observe(s);
      }
    }
    const spy = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setHere(e.target.id);
      },
      { rootMargin: "-30% 0px -60% 0px" },
    );
    for (const s of el.querySelectorAll("section[id]")) spy.observe(s);
    return () => {
      rise.disconnect();
      spy.disconnect();
    };
  }, []);

  const chapter = (n: number, id: string, c: Chapter, pinned: ReactNode, tint: string) => (
    <section id={id} className={styles.chapter} data-rise>
      <div>
        <span className={styles.no} aria-hidden="true">
          0{n}
        </span>
        <h2>{c.title}</h2>
        <p className={styles.lead}>{c.lead}</p>
        {c.body ? <p className={styles.text}>{c.body}</p> : null}
      </div>
      <div className={styles.pin} style={{ background: tint }}>
        {pinned}
      </div>
    </section>
  );

  return (
    <main className={styles.page} ref={root}>
      <Opening />

      <div className={styles.body}>
        <nav className={styles.rail} aria-label="Chapters">
          {CHAPTERS.map(([id, name], i) => (
            <a key={id} href={`#${id}`} aria-current={here === id ? "true" : undefined}>
              <b>0{i + 1}</b>
              {name}
            </a>
          ))}
        </nav>
        <div>
          {chapter(1, "case", CASE, <Lineup />, "#ffe8dd")}
          {chapter(2, "clues", CLUES, <Hands />, "#f9eac5")}
          {chapter(3, "talk", TALK, <Chat />, "#e0eeed")}

          <section id="ways" className={`${styles.chapter} ${styles.wide}`} data-rise>
            <div>
              <span className={styles.no} aria-hidden="true">
                04
              </span>
              <h2>Two ways to play</h2>
              <Modes />
            </div>
          </section>

          <section id="need" className={`${styles.chapter} ${styles.wide}`} data-rise>
            <div>
              <span className={styles.no} aria-hidden="true">
                05
              </span>
              <h2>{NEED.title}</h2>
              <p className={styles.lead}>{NEED.lead}</p>
              <ul className={styles.need}>
                {NEED.items.map((item) => (
                  <li key={item.title}>
                    <Image src={art(item.image)} alt="" width={52} height={52} />
                    <b>{item.title}</b>
                    {item.text}
                  </li>
                ))}
              </ul>
            </div>
          </section>

          <section id="end" className={`${styles.chapter} ${styles.wide}`} data-rise>
            <div>
              <span className={styles.no} aria-hidden="true">
                06
              </span>
              <h2>{END.title}</h2>
              <p className={styles.lead}>{END.lead}</p>
              {/* the three moments and their picture share one sheet, so neither hangs beside a long column */}
              <div className={styles.ending}>
                <ol className={styles.steps}>
                  {END.steps.map((s) => (
                    <li key={s.title}>
                      <i>{s.when}</i>
                      <b>{s.title}</b>
                      {s.text}
                    </li>
                  ))}
                </ol>
                <Image
                  src={art("scene-reveal.png")}
                  alt="The case revealed on the table"
                  width={1160}
                  height={856}
                  sizes="(max-width: 860px) 320px, 380px"
                />
              </div>
              <p className={styles.text}>{END.fine}</p>
            </div>
          </section>

          <div className={styles.cta} data-rise>
            <div>
              <h2>Gather two friends</h2>
              <p>Create a table and send each friend an invite link. The case is drawn once all three are seated.</p>
              <Link href="/" className="cta">
                Create a table
              </Link>
            </div>
            <Image src={art("scene-win.png")} alt="" width={926} height={1389} sizes="230px" />
          </div>
        </div>
      </div>
    </main>
  );
}
