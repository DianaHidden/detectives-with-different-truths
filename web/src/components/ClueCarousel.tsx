"use client";

// One big card at a time (the desk's "Spotlight", owner 2026-12-17): the neighbours peek in at the sides, and the
// reader moves with a swipe, the arrows, the dots or the arrow keys. A drag that started on a card's button never
// presses it.
import { Children, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import styles from "./carousel.module.css";

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export function ClueCarousel({ children, label }: { children: ReactNode; label: string }) {
  const slides = Children.toArray(children);
  const count = slides.length;
  const [at, setAt] = useState(0);
  const viewport = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; t: number; base: number; dx: number; moved: boolean } | null>(null);
  const swallowClick = useRef(false);
  const current = Math.min(at, Math.max(0, count - 1));
  const shown = useRef(current);
  useEffect(() => {
    shown.current = current;
  }, [current]);
  /** A slide's own width: offsetWidth ignores the scale of the slides in the back. */
  const slideWidth = () => (track.current?.firstElementChild as HTMLElement | null)?.offsetWidth ?? 0;

  // The track is placed in pixels: the slide in front sits in the middle of whatever room the viewport has.
  const offset = useCallback((index: number) => {
    const v = viewport.current;
    if (!v) return 0;
    const w = slideWidth();
    return (v.clientWidth - w) / 2 - index * w;
  }, []);
  const place = useCallback(
    (index: number, animate: boolean) => {
      const t = track.current;
      if (!t) return;
      t.dataset.animate = animate ? "true" : "false";
      t.style.transform = `translateX(${offset(index)}px)`;
    },
    [offset],
  );
  useIsoLayoutEffect(() => place(current, true), [current, place]);
  useEffect(() => {
    const v = viewport.current;
    if (!v || typeof ResizeObserver === "undefined") return;
    // one observer for the carousel's life: re-creating it on every move would cut the slide's animation short
    let first = true;
    const ro = new ResizeObserver(() => {
      if (first) first = false;
      else place(shown.current, false);
    });
    ro.observe(v);
    return () => ro.disconnect();
  }, [place]);

  const pendingFocus = useRef(false);
  /** @param keyboard moved with the keyboard: the focus follows to the card in front, never left on an inert one */
  const go = (index: number, keyboard = false) => {
    const next = Math.max(0, Math.min(count - 1, index));
    if (next === current) return;
    pendingFocus.current = keyboard;
    setAt(next);
  };
  useEffect(() => {
    if (!pendingFocus.current) return;
    pendingFocus.current = false;
    (track.current?.children[current] as HTMLElement | undefined)?.focus({ preventScroll: true });
  }, [current]);

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || count < 2 || drag.current !== null) return; // a second finger does not take over
    swallowClick.current = false; // a swipe that ended without a click must not eat this tap
    const t = track.current;
    if (!t) return;
    drag.current = { id: e.pointerId, x: e.clientX, t: performance.now(), base: offset(current), dx: 0, moved: false };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    const t = track.current;
    if (!d || !t || e.pointerId !== d.id) return;
    d.dx = e.clientX - d.x;
    if (!d.moved && Math.abs(d.dx) < 8) return;
    if (!d.moved) {
      d.moved = true;
      viewport.current?.setPointerCapture(e.pointerId);
      t.dataset.animate = "false";
    }
    // past the first or the last card the track follows the finger at a third of the distance
    const edge = (current === 0 && d.dx > 0) || (current === count - 1 && d.dx < 0);
    t.style.transform = `translateX(${d.base + (edge ? d.dx / 3 : d.dx)}px)`;
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    drag.current = null;
    if (!d.moved) return;
    // a cancelled gesture (the browser took over, say to scroll) settles back and swallows nothing
    if (e.type === "pointercancel") return place(current, true);
    swallowClick.current = true;
    const w = slideWidth() || 1;
    const speed = Math.abs(d.dx) / Math.max(1, performance.now() - d.t);
    const next = Math.abs(d.dx) > w * 0.2 || speed > 0.11 ? current + (d.dx < 0 ? 1 : -1) : current;
    if (next === current || next < 0 || next >= count) place(current, true);
    else go(next);
  };

  return (
    <section
      className={styles.carousel}
      aria-roledescription="carousel"
      aria-label={label}
      onKeyDown={(e) => {
        if (e.target instanceof HTMLInputElement) return;
        if (e.key === "ArrowLeft") go(current - 1, true);
        else if (e.key === "ArrowRight") go(current + 1, true);
      }}
    >
      <div
        ref={viewport}
        className={styles.viewport}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onClickCapture={(e) => {
          if (!swallowClick.current) return;
          swallowClick.current = false;
          e.preventDefault();
          e.stopPropagation();
        }}
        onClick={(e) => {
          // the cards in the back are inert, so a tap on one lands here: bring that side's neighbour forward
          const v = viewport.current;
          if (!v || (e.target as HTMLElement).closest(`.${styles.current}`)) return;
          const r = v.getBoundingClientRect();
          const half = slideWidth() / 2;
          if (e.clientX < r.left + r.width / 2 - half) go(current - 1);
          else if (e.clientX > r.left + r.width / 2 + half) go(current + 1);
        }}
      >
        <div ref={track} className={styles.track}>
          {slides.map((slide, i) => (
            <div
              key={i}
              className={`${styles.slide} ${i === current ? styles.current : ""}`}
              role="group"
              aria-roledescription="slide"
              aria-label={`${i + 1} of ${count}`}
              inert={i !== current}
              tabIndex={-1}
            >
              {slide}
            </div>
          ))}
        </div>
      </div>
      {count > 1 ? (
        <>
          <button
            type="button"
            className={`${styles.arrow} ${styles.prev}`}
            aria-label="Previous clue"
            disabled={current === 0}
            onClick={() => go(current - 1)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M15 5l-7 7 7 7" />
            </svg>
          </button>
          <button
            type="button"
            className={`${styles.arrow} ${styles.next}`}
            aria-label="Next clue"
            disabled={current === count - 1}
            onClick={() => go(current + 1)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M9 5l7 7-7 7" />
            </svg>
          </button>
          <div className={styles.dots}>
            {slides.map((_, i) => (
              <button
                key={i}
                type="button"
                aria-label={`Clue ${i + 1}`}
                aria-current={i === current ? "true" : undefined}
                onClick={() => go(i)}
              />
            ))}
          </div>
        </>
      ) : null}
    </section>
  );
}
