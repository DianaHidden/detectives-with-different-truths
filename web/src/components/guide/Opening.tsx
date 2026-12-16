"use client";

// The opening of "How to play" as a stage (owner's pick of three prototypes, 2026-12-16): the title arrives
// first, the three figures rise from behind the pink tape once their picture has loaded, and while the reader
// scrolls the opening holds still: the figures sink back behind the tape, then the title leaves.
import Image from "next/image";
import { useEffect, useRef, useState } from "react";

import styles from "./opening.module.css";

const SCENE = "/assets/scene-hero.png";
const TAPE = "3 players · one sealed case · twelve clues · one lie";
const OUT = "cubic-bezier(0.23, 1, 0.32, 1)";
const clamp = (v: number) => Math.max(0, Math.min(1, v));

/** Puts elements back where the page lays them out, dropping whatever scroll had set on them. */
function rest(elements: (HTMLElement | null)[]) {
  for (const el of elements) {
    if (!el) continue;
    el.style.transform = "";
    el.style.opacity = "";
  }
}

/** One picture drawn three times, each copy clipped to one figure, so each can move on its own. */
const FIGURES = [
  { cut: styles.left, enter: 120, sink: 0.16 },
  { cut: styles.middle, enter: 0, sink: 0.08 },
  { cut: styles.right, enter: 240, sink: 0 },
];

export function Opening() {
  const wrap = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const figures = useRef<(HTMLImageElement | null)[]>([]);
  const [loaded, setLoaded] = useState(false);
  // false until we know whether to play the entrance; the figures stay hidden meanwhile
  const [shown, setShown] = useState(false);
  const entered = useRef(false);
  // entrance animations still running; the first real scroll cancels them, so scroll alone decides the position
  const entrance = useRef<Animation[]>([]);

  // follows the system setting live, so switching it needs no reload
  const [calm, setCalm] = useState(false);
  useEffect(() => {
    const q = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!q) return;
    const sync = () => setCalm(q.matches);
    sync();
    q.addEventListener?.("change", sync);
    return () => q.removeEventListener?.("change", sync);
  }, []);

  const still = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  const progress = () => {
    const w = wrap.current;
    const s = stage.current;
    if (!w || !s) return 0;
    const run = w.offsetHeight - s.offsetHeight;
    return run <= 0 ? 0 : clamp(-w.getBoundingClientRect().top / run);
  };

  // The title's entrance, once; skipped when the page opens already scrolled (a reload half way down).
  useEffect(() => {
    const h = title.current;
    if (!h || still() || progress() > 0.02 || typeof h.animate !== "function") return;
    entrance.current.push(
      h.animate(
        [
          { opacity: 0, transform: "scale(1.1)", filter: "blur(10px)" },
          { opacity: 1, transform: "none", filter: "blur(0)" },
        ],
        { duration: 520, easing: OUT, fill: "backwards" },
      ),
    );
  }, []);

  // The figures never pop in when the file lands: they wait for the picture, and for the title to have started.
  useEffect(() => {
    if (!loaded || entered.current) return;
    entered.current = true;
    const timer = window.setTimeout(
      () => {
        // asked again here: the reader may have scrolled while the title was arriving
        const quiet = still() || progress() > 0.02;
        setShown(true);
        for (const [i, f] of FIGURES.entries()) {
          const img = figures.current[i];
          if (!img || typeof img.animate !== "function") continue;
          const a = img.animate(
            quiet ? [{ opacity: 0 }, { opacity: 1 }] : [{ transform: "translateY(108%)" }, { transform: "none" }],
            { duration: quiet ? 300 : 760, delay: quiet ? 0 : f.enter, easing: OUT, fill: "backwards" },
          );
          if (!quiet) entrance.current.push(a);
        }
      },
      still() || progress() > 0.02 ? 0 : 380,
    );
    return () => window.clearTimeout(timer);
  }, [loaded]);

  // A picture that never reports back (a stalled request) must not leave the stage empty for good.
  useEffect(() => {
    const timer = window.setTimeout(() => setLoaded(true), 4000);
    return () => window.clearTimeout(timer);
  }, []);

  // Scroll drives the exit directly: transforms on the elements themselves, one frame at a time.
  useEffect(() => {
    if (calm) {
      // the reader asked for less motion (perhaps just now): put everything back where it stands
      for (const a of entrance.current) a.cancel();
      entrance.current = [];
      rest([...figures.current, title.current]);
      return;
    }
    let queued = false;
    const draw = () => {
      queued = false;
      const p = progress();
      if (p > 0.02 && entrance.current.length > 0) {
        for (const a of entrance.current) a.cancel();
        entrance.current = [];
      }
      for (const [i, f] of FIGURES.entries()) {
        const img = figures.current[i];
        const q = clamp((p - f.sink) / 0.4);
        if (img) img.style.transform = q === 0 ? "" : `translateY(${q * q * 108}%)`;
      }
      const h = title.current;
      const t = clamp((p - 0.45) / 0.5);
      if (h) {
        h.style.transform = t === 0 ? "" : `translateY(${-t * 30}%) scale(${1 - t * 0.35})`;
        h.style.opacity = t === 0 ? "" : String(1 - t);
      }
    };
    const onScroll = () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(draw);
    };
    draw();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [calm]);

  return (
    <div className={styles.wrap} ref={wrap}>
      <header className={styles.stage} ref={stage}>
        <h1 ref={title}>How to play</h1>
        <div className={`${styles.scene} ${shown ? "" : styles.hidden}`}>
          {FIGURES.map((f, i) => (
            <Image
              key={f.cut}
              className={f.cut}
              ref={(el) => {
                figures.current[i] = el;
                // a picture served from cache can be complete before React attaches onLoad
                if (i === 0 && el?.complete) setLoaded(true);
              }}
              src={SCENE}
              alt={i === 0 ? "Three detectives around a table with the case file" : ""}
              width={1985}
              height={1439}
              sizes="(max-width: 860px) 86vw, 720px"
              priority
              onLoad={i === 0 ? () => setLoaded(true) : undefined}
              onError={i === 0 ? () => setLoaded(true) : undefined}
            />
          ))}
        </div>
        <div className={styles.floor}>
          <div className={styles.tape} aria-hidden="true">
            {Array(6).fill(TAPE).join(" · ")}
          </div>
        </div>
      </header>
    </div>
  );
}
