"use client";

// The clock behind the landing's looping samples: a list of steps, each with timed cues. It runs only while the
// sample is on screen in a visible tab, starts the current step over when it comes back, and under reduced motion
// shows each step settled and never advances by itself.
import { useEffect, useRef, useState } from "react";

export type Cue = readonly [at: number, what: string]; // "+id" shows, "-id" hides
export type LoopStep = { name: string; caption: string; ms: number; cues: readonly Cue[] };

/**
 * @param steps    the steps, in order; the loop wraps from the last to the first
 * @param carried  what is already on the stage when a step begins (left there by earlier steps)
 */
export function useLoop<S extends LoopStep>(steps: readonly S[], carried: (step: number) => string[]) {
  const root = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(0);
  const [shown, setShown] = useState<ReadonlySet<string>>(new Set());
  const [turn, setTurn] = useState(0); // bumped to play the current step again from its start
  const [watching, setWatching] = useState(false);
  const [calm, setCalm] = useState(false);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let seen = typeof IntersectionObserver === "undefined";
    let was = false;
    const sync = () => {
      const now = seen && !document.hidden;
      if (now && !was) setTurn((t) => t + 1);
      was = now;
      setWatching(now);
    };
    const io =
      typeof IntersectionObserver === "undefined"
        ? null
        : new IntersectionObserver(
            (entries) => {
              seen = entries.at(-1)?.isIntersecting ?? false; // the newest entry of a batch is the current state
              sync();
            },
            { threshold: 0.2 },
          );
    io?.observe(el);
    document.addEventListener("visibilitychange", sync);
    const timer = window.setTimeout(sync, 0);
    return () => {
      io?.disconnect();
      document.removeEventListener("visibilitychange", sync);
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    const q = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!q) return;
    const sync = () => setCalm(q.matches);
    const timer = window.setTimeout(sync, 0);
    q.addEventListener?.("change", sync);
    return () => {
      window.clearTimeout(timer);
      q.removeEventListener?.("change", sync);
    };
  }, []);

  // One step: its cues in order, then what belongs to it leaves, then the next step begins.
  useEffect(() => {
    const timers: number[] = [];
    const later = (ms: number, fn: () => void) => timers.push(window.setTimeout(fn, ms));
    const { ms, cues } = steps[step];
    if (calm) {
      // the step as it ends up, at once: every cue applied in order, the ones that take things away included
      later(0, () => {
        const end = new Set(carried(step));
        for (const [, cue] of cues) {
          if (cue.startsWith("+")) end.add(cue.slice(1));
          else end.delete(cue.slice(1));
        }
        setShown(end);
      });
    } else if (watching) {
      const next = (step + 1) % steps.length;
      later(0, () => setShown(new Set(carried(step))));
      for (const [at, cue] of cues) {
        later(at, () =>
          setShown((was) => {
            const now = new Set(was);
            if (cue.startsWith("+")) now.add(cue.slice(1));
            else now.delete(cue.slice(1));
            return now;
          }),
        );
      }
      later(ms - 260, () => setShown(new Set(carried(next))));
      later(ms, () => setStep(next));
    }
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [step, turn, watching, calm, steps, carried]);

  return {
    root,
    step,
    has: (id: string) => shown.has(id),
    /** true while the loop is advancing by itself */
    running: watching && !calm,
    /** changes whenever the current step starts over, for restarting its progress bar */
    turn,
    jump: (to: number) => {
      setStep(to);
      setTurn((t) => t + 1);
    },
  };
}
