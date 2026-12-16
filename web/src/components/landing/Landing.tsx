"use client";

// The landing of design 09: one Create Table call, the arc of clue items, and a sample game in three tabs over the
// moving peach background. The sample is illustration only: no wallet, no network, no real table.
import Image from "next/image";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";

import { useDialogs } from "@/components/site/dialogs";

import styles from "./landing.module.css";
import { Replay } from "./Replay";
import { Sealing } from "./Sealing";
import { Seats } from "./Seats";

const ITEMS = [
  { id: "hat", cls: styles.wide },
  { id: "key", cls: styles.slim },
  { id: "envelope", cls: "" },
  { id: "magnifier", cls: "" },
  { id: "fingerprint", cls: styles.slim },
  { id: "notebook", cls: styles.wide },
  { id: "hourglass", cls: styles.short },
  { id: "lock", cls: styles.short },
] as const;

const TABS = ["Game table", "Invitations", "Your theory"] as const;

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const m = matchMedia("(prefers-reduced-motion: reduce)");
    const on = () => setReduced(m.matches);
    on();
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return reduced;
}

export function Landing() {
  const dialogs = useDialogs();
  const reduced = useReducedMotion();
  const trail = useRef<HTMLDivElement>(null);
  const tablist = useRef<HTMLDivElement>(null);

  // The arc joins the two corners of the cut-out above the tabs (half an ellipse).
  const fitArc = useCallback(() => {
    const t = trail.current;
    const l = tablist.current;
    if (t === null || l === null) return;
    const wing = parseFloat(getComputedStyle(l, "::before").width) || 62;
    t.style.width = `${l.getBoundingClientRect().width + 1.4 * wing}px`;
    const { width: w, height: h } = t.getBoundingClientRect();
    t.style.setProperty("--arc", `path("M ${w} ${h} A ${w / 2} ${h} 0 0 0 0 ${h}")`);
  }, []);
  useLayoutEffect(() => {
    fitArc();
    const ro = new ResizeObserver(fitArc);
    if (trail.current) ro.observe(trail.current);
    if (tablist.current) ro.observe(tablist.current);
    return () => ro.disconnect();
  }, [fitArc]);

  return (
    <main className={styles.page}>
      <section className={styles.hero}>
        <button type="button" className={styles.mini} onClick={dialogs.rules}>
          <span>3 players</span>10–30 min
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M6 3l5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          </svg>
        </button>
        <h1 className={styles.title}>
          Detectives with <span>different truths</span>
        </h1>
        <p className={styles.lead}>
          Solve a case with two friends. You each get four private clues, but one of the twelve is false.
        </p>
        <div className={styles.ctas}>
          <button type="button" className={styles.cta} onClick={dialogs.create}>
            Create Table
          </button>
        </div>
        <div className={styles.trail} ref={trail} aria-hidden="true">
          {ITEMS.map((item, i) => {
            // Six slots on the upper half of the ellipse, two offstage between passes; a new item every 3.3 s.
            const slot = (5.5 - i + ITEMS.length) % ITEMS.length;
            const style = { "--delay": `${-slot * 3.3}s`, "--start": `${(slot / 6) * 100}%` } as CSSProperties;
            return (
              <Image
                key={item.id}
                className={item.cls}
                style={style}
                src={`/assets/item-${item.id}.png`}
                alt=""
                width={56}
                height={56}
                draggable={false}
                priority
              />
            );
          })}
        </div>
      </section>
      <Tour tablist={tablist} reduced={reduced} />
    </main>
  );
}

function Tour({ tablist, reduced }: { tablist: React.RefObject<HTMLDivElement | null>; reduced: boolean }) {
  const [active, setActive] = useState(0);
  const [ready, setReady] = useState(false);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const slider = useRef<HTMLSpanElement>(null);
  const screen = useRef<HTMLDivElement>(null);
  const section = useRef<HTMLElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [videoOn, setVideoOn] = useState(false);

  const moveSlider = useCallback(() => {
    const t = tabs.current[active];
    const s = slider.current;
    if (!t || !s) return;
    s.style.width = `${t.offsetWidth}px`;
    s.style.transform = `translateX(${t.offsetLeft}px)`;
  }, [active]);
  useLayoutEffect(() => {
    moveSlider();
  }, [moveSlider]);
  useEffect(() => {
    let live = true;
    void (document.fonts?.ready ?? Promise.resolve()).then(() => {
      if (!live) return;
      moveSlider();
      requestAnimationFrame(() => live && setReady(true));
    });
    window.addEventListener("resize", moveSlider);
    return () => {
      live = false;
      window.removeEventListener("resize", moveSlider);
    };
  }, [moveSlider]);

  const select = (i: number, focus = false) => {
    if (i !== active) {
      setActive(i);
      if (!reduced)
        requestAnimationFrame(() =>
          screen.current?.firstElementChild?.animate?.(
            [
              { opacity: 0.25, transform: "translateY(8px)" },
              { opacity: 1, transform: "none" },
            ],
            { duration: 400, easing: "cubic-bezier(.23,1,.32,1)" },
          ),
        );
    }
    if (focus) tabs.current[i]?.focus({ preventScroll: true });
  };

  // The moving background: plays only on screen, in a visible tab and without reduced motion. There is no pause
  // control (owner, 2026-12-16): the motion always runs unless the system asks for less.
  useEffect(() => {
    const v = video.current;
    const s = section.current;
    if (v === null || s === null) return;
    const narrow = matchMedia("(max-width: 760px)");
    let visible = false;
    const sync = () => {
      const file = narrow.matches ? "/media/peach-plane-mobile.mp4" : "/media/peach-plane.mp4";
      if (reduced) {
        v.pause();
        if (v.getAttribute("src")) {
          v.removeAttribute("src");
          v.load();
        }
        setVideoOn(false);
        return;
      }
      if (document.hidden || !visible) {
        v.pause();
        return;
      }
      if (v.getAttribute("src") !== file) v.src = file;
      v.muted = true;
      // a browser that refuses to autoplay simply leaves the still picture in place
      v.play().catch(() => undefined);
    };
    const io = new IntersectionObserver((entries) => {
      visible = entries.at(-1)?.isIntersecting ?? false; // the newest entry of a batch is the current state
      sync();
    });
    io.observe(s);
    document.addEventListener("visibilitychange", sync);
    narrow.addEventListener("change", sync);
    sync();
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", sync);
      narrow.removeEventListener("change", sync);
    };
  }, [reduced]);

  return (
    <section id="tour" className={styles.tour} aria-label="Game preview" ref={section}>
      <video
        ref={video}
        className={styles.video}
        hidden={!videoOn}
        aria-hidden="true"
        muted
        playsInline
        loop
        preload="none"
        disablePictureInPicture
        onPlaying={() => !reduced && setVideoOn(true)}
        onError={() => setVideoOn(false)}
      />
      <div
        className={`${styles.tablist} ${ready ? styles.ready : ""}`}
        role="tablist"
        aria-label="Preview"
        ref={tablist}
      >
        <span className={styles.slider} ref={slider} />
        {TABS.map((label, i) => (
          <button
            key={label}
            id={`tour-tab-${i}`}
            type="button"
            role="tab"
            aria-controls="tour-screen"
            aria-selected={active === i}
            tabIndex={active === i ? 0 : -1}
            ref={(b) => {
              tabs.current[i] = b;
            }}
            onClick={() => select(i)}
            onKeyDown={(e) => {
              const next = { ArrowLeft: (i + 2) % 3, ArrowRight: (i + 1) % 3, Home: 0, End: 2 }[e.key];
              if (next === undefined) return;
              e.preventDefault();
              select(next, true);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div className={styles.window}>
        <div className={styles.previewHead}>
          <span className={styles.brand}>
            <Image src="/assets/logo-mark.png" alt="" width={36} height={36} />
            Whodunit
          </span>
          <div className={styles.people} aria-label="Lea, Max and Kai">
            <Face id="lea" />
            <Face id="max" />
            <Face id="kai" />
          </div>
          <span className={styles.clock}>
            <Image src="/assets/item-hourglass.png" alt="" width={22} height={24} />
            12:48
          </span>
        </div>
        <div id="tour-screen" role="tabpanel" aria-labelledby={`tour-tab-${active}`} ref={screen}>
          {active === 0 ? <Replay /> : active === 1 ? <Seats /> : <Sealing />}
        </div>
      </div>
    </section>
  );
}

function Face({ id }: { id: "lea" | "max" | "kai" }) {
  return (
    <span className={`${styles.portrait} ${id === "max" ? styles.max : id === "kai" ? styles.kai : ""}`}>
      <Image src={`/assets/detective-${id}.png`} alt="" width={34} height={45} />
    </span>
  );
}
