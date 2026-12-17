"use client";

// The deal, told at the waiting room's table (the design prototypes, "Deal"): the deck shuffles while the case
// is drawn, a wax seal sits on it while everyone's clues are sealed, and once the game starts twelve cards fly to the
// three seats, four each. Every phase follows the table's public state only; nothing here knows the case or a clue.
import Image from "next/image";
import { useEffect, useRef, useState, type RefObject } from "react";

import styles from "./deal.module.css";

export type DealPhase = "wait" | "draw" | "seal" | "done";

const CARDS = 12;
const GAP_MS = 110; // between two cards leaving the deck
const FLIGHT_MS = 620;
const DECK = [0, 1, 2, 3, 4, 5];
const reducedMotion = () =>
  typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function DealTable({
  phase,
  seated,
  mole,
  portraits,
  onLand,
  onDealt,
}: {
  phase: DealPhase;
  seated: boolean; // the viewer holds a seat (a watcher reads "each detective" instead of "each of you")
  mole: boolean;
  portraits: RefObject<(HTMLElement | null)[]>; // the seat portraits, by seat index
  onLand: (seat: number) => void;
  onDealt: () => void;
}) {
  // The phase on screen lags the table's by up to one shuffle, so the deck never snaps back mid-riffle.
  const [shown, setShown] = useState(phase);
  const felt = useRef<HTMLDivElement>(null);
  const deck = useRef<HTMLDivElement>(null);
  const [left, setLeft] = useState(DECK.length); // cards still on the deck while dealing

  useEffect(() => {
    if (phase === shown) return;
    const riffling = shown === "draw" ? felt.current?.querySelector("img") : null;
    if (!riffling || reducedMotion()) return setShown(phase);
    let done = false;
    const go = () => {
      if (done) return;
      done = true;
      setShown(phase);
    };
    riffling.addEventListener("animationiteration", go, { once: true });
    const t = setTimeout(go, 1400);
    return () => {
      done = true;
      clearTimeout(t);
      riffling.removeEventListener("animationiteration", go);
    };
  }, [phase, shown]);

  // Deal: round the table, four to each seat. The callbacks are read through refs so a re-render never restarts it.
  const land = useRef(onLand);
  const dealt = useRef(onDealt);
  useEffect(() => {
    land.current = onLand;
    dealt.current = onDealt;
  });
  useEffect(() => {
    if (shown !== "done") return;
    // no flights where motion is reduced or the browser cannot animate an element: the cards just count up
    const reduced = reducedMotion() || typeof Element.prototype.animate !== "function";
    // the picture the deck already shows, so a flying card never waits for a download
    const src = deck.current?.querySelector("img")?.currentSrc || "/assets/card-back-plain.png";
    const timers: ReturnType<typeof setTimeout>[] = [];
    const flying: HTMLElement[] = [];
    const flights: Animation[] = [];
    const gap = reduced ? 60 : GAP_MS;
    for (let n = 0; n < CARDS; n++) {
      const seat = n % 3;
      timers.push(
        setTimeout(() => {
          if (n % 2 === 1) setLeft((k) => Math.max(0, k - 1));
          const from = deck.current?.getBoundingClientRect(); // measured per card: the page may have scrolled
          const to = portraits.current?.[seat]?.getBoundingClientRect();
          // a card flies only where it can be seen land: a deck or a seat scrolled away just counts
          const seen = (r: DOMRect) => r.top >= 0 && r.bottom <= window.innerHeight;
          if (reduced || from === undefined || to === undefined || !seen(from) || !seen(to)) return land.current(seat);
          const card = document.createElement("img");
          card.src = src;
          card.alt = "";
          card.className = styles.flying;
          document.body.appendChild(card);
          flying.push(card);
          const x = from.left + from.width / 2 - 75;
          const y = from.top + from.height / 2 - 75;
          const dx = to.left + to.width / 2 - (from.left + from.width / 2);
          const dy = to.top + to.height / 2 - (from.top + from.height / 2);
          const spin = (seat - 1) * 14 + (n % 2 ? 6 : -6);
          const flight = card.animate(
            [
              { transform: `translate(${x}px, ${y}px) rotate(0) scale(1)`, opacity: 1 },
              {
                transform: `translate(${x + dx}px, ${y + dy}px) rotate(${spin}deg) scale(0.3)`,
                opacity: 1,
                offset: 0.86,
              },
              { transform: `translate(${x + dx}px, ${y + dy}px) rotate(${spin}deg) scale(0.22)`, opacity: 0 },
            ],
            { duration: FLIGHT_MS, easing: "cubic-bezier(0.77, 0, 0.175, 1)", fill: "forwards" },
          );
          flights.push(flight);
          flight.onfinish = () => {
            card.remove();
            land.current(seat);
          };
        }, n * gap),
      );
    }
    timers.push(setTimeout(() => dealt.current(), (CARDS - 1) * gap + (reduced ? 200 : FLIGHT_MS + 380)));
    return () => {
      timers.forEach(clearTimeout);
      flights.forEach((f) => {
        f.onfinish = null;
        f.cancel();
      });
      flying.forEach((c) => c.remove());
    };
  }, [shown, portraits]);

  const [title, line] =
    shown === "wait"
      ? ["The cards wait", "A decryption delegation between two players must go first. See below."]
      : shown === "draw"
        ? ["Drawing the secret case", "Picked at random inside the contract. Nobody sees it, not even us."]
        : shown === "seal"
          ? [
              "Sealing everyone's clues",
              seated
                ? `Four${mole ? " and a role card" : ""} for each of you, locked so only you can open yours.`
                : `Four${mole ? " and a role card" : ""} for each detective, locked so only they can open theirs.`,
            ]
          : ["Dealing the cards", "Four to each detective."];
  const step = { wait: 0, draw: 1, seal: 2, done: 3 }[shown];

  return (
    <>
      <div ref={felt} className={styles.felt} data-phase={shown} aria-hidden="true">
        <div ref={deck} className={styles.deck}>
          {DECK.slice(0, left).map((i) => (
            <span key={i} className={styles.slot} style={{ "--i": i } as React.CSSProperties}>
              <Image src="/assets/card-back-plain.png" alt="" width={150} height={150} />
            </span>
          ))}
        </div>
        <Image className={styles.wax} src="/assets/item-wax-seal.png" alt="" width={64} height={64} />
        {/* the deck is gone: the case folder takes its place while the desk opens */}
        {left === 0 ? (
          <Image className={styles.folder} src="/assets/item-case-folder.png" alt="" width={120} height={120} />
        ) : null}
      </div>
      <div className={styles.caption}>
        {/* one live region for the whole deal; only its words change */}
        <span className={styles.status} role="status" aria-live="polite">
          <span key={shown} className={styles.text}>
            <b>{title}</b>
            <small>{line}</small>
          </span>
        </span>
        <span className={styles.dots} aria-hidden="true">
          {[0, 1, 2, 3].map((i) => (
            <i
              key={i}
              className={i < step || (i === step && shown === "done") ? styles.past : i === step ? styles.now : ""}
            />
          ))}
        </span>
      </div>
    </>
  );
}
