"use client";

// The top bar of a table in play and of its results (the design prototypes): brand, mode, the three detectives,
// then whatever the screen adds (timer, help, chat). It replaces the site's navigation island on these screens.
import Image from "next/image";
import Link from "next/link";
import { useEffect, type ReactNode } from "react";

import { useSession } from "@/app/providers";
import type { GameView, Seat } from "@/chain/types";
import { Mode } from "@/game/constants";
import { seatImage, seatName } from "@/game/names";

import styles from "./desk.module.css";
import { useDialogs } from "./site/dialogs";

export function DeskTop({
  game,
  mySeat,
  children,
  inert,
}: {
  game: GameView;
  mySeat: Seat | null;
  children?: ReactNode;
  /** Out of reach while something covers it (the chat on a phone). */
  inert?: boolean;
}) {
  const session = useSession();
  const dialogs = useDialogs();
  useEffect(() => {
    document.documentElement.classList.add("no-site-nav");
    return () => document.documentElement.classList.remove("no-site-nav");
  }, []);
  return (
    <header className={styles.top} inert={inert}>
      <Link href="/" className={styles.brand}>
        <Image src="/assets/logo-mark.png" alt="" width={34} height={34} />
        Whodunit
      </Link>
      <span className={styles.mode}>{game.table.mode === Mode.Mole ? "Mole" : "Competition"}</span>
      <ul className={styles.people} aria-label="Detectives at this table">
        {game.table.seats.map((seat, i) => {
          if (seat === null) return null;
          const out = (game.eliminated & (1 << i)) !== 0;
          return (
            <li
              key={i}
              className={`${styles.portrait} ${i === 1 ? styles.seat1 : i === 2 ? styles.seat2 : ""} ${out ? styles.out : ""} ${i === mySeat ? styles.me : ""}`}
              title={`${seatName(i)}${i === mySeat ? " (you)" : ""}${out ? ", out" : ""}`}
            >
              <Image
                src={`/assets/${seatImage(i)}`}
                alt={`${seatName(i)}${i === mySeat ? " (you)" : ""}${out ? ", out of the game" : ""}`}
                width={34}
                height={45}
              />
            </li>
          );
        })}
      </ul>
      {children}
      {session.status === "anonymous" ? (
        // Without a session nothing here can act (join, reveal the case): the way in must be on the screen.
        <button
          type="button"
          className={styles.chatButton}
          style={{ position: "static" }}
          onClick={() => dialogs.login("invite")}
        >
          Log in
        </button>
      ) : null}
    </header>
  );
}
