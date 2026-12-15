"use client";

// The navigation island of design 09: logo, How to play (opens in place), Invites, Log in / Account.
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { useSession } from "@/app/providers";

import { useDialogs } from "./dialogs";
import { Icon } from "./icons";
import styles from "./site.module.css";

export function SiteNav() {
  const dialogs = useDialogs();
  const session = useSession();
  const [open, setOpen] = useState(false);
  const island = useRef<HTMLElement>(null);
  const triggers = useRef<(HTMLButtonElement | null)[]>([]);
  const signedIn = session.status === "ready";

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      triggers.current.find((b) => b !== null && b.offsetWidth > 0)?.focus();
    };
    const outside = (e: Event) => {
      if (!island.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [open]);

  const pick = (action: () => void) => () => {
    setOpen(false);
    action();
  };

  return (
    <div className={styles.navspace} data-site-nav>
      <header className={styles.island} ref={island}>
        <nav className={styles.nav} aria-label="Main">
          <Link href="/" className={styles.logo}>
            {/* the original mark, with its black magnifier drawn in white for the dark island (owner, 2026-12-15) */}
            <Image src="/logo-mark-light.png" alt="" width={32} height={32} priority />
            Detectives
          </Link>
          <button
            type="button"
            className={styles.desktop}
            aria-controls="site-guide"
            aria-expanded={open}
            ref={(b) => {
              triggers.current[0] = b;
            }}
            onClick={() => setOpen((o) => !o)}
          >
            How to play
            <svg className={styles.chev} viewBox="0 0 12 12" aria-hidden="true">
              <path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            </svg>
          </button>
          <button type="button" className={styles.desktop} onClick={pick(dialogs.invite)}>
            Invites
          </button>
          <button
            type="button"
            className={styles.signin}
            onClick={pick(() => (signedIn ? dialogs.account() : dialogs.login("home")))}
          >
            {signedIn ? "Account" : "Log in"}
          </button>
          <button
            type="button"
            className={styles.hamb}
            aria-controls="site-guide"
            aria-expanded={open}
            aria-label="Menu"
            ref={(b) => {
              triggers.current[1] = b;
            }}
            onClick={() => setOpen((o) => !o)}
          >
            {open ? (
              <Icon name="close" />
            ) : (
              <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
                <path
                  d="M2 4h16M2 10h16M2 16h16"
                  fill="none"
                  stroke="currentColor"
                  strokeLinecap="round"
                  strokeWidth="1.5"
                />
              </svg>
            )}
          </button>
        </nav>
        <div id="site-guide" className={`${styles.sleeve} ${open ? styles.open : ""}`} inert={!open}>
          <div>
            <div className={styles.menu}>
              <button type="button" onClick={pick(dialogs.rules)}>
                <Image src="/assets/item-notebook.png" alt="" width={39} height={42} />
                <span>
                  How to play<small>Compare clues, bluff and solve the case.</small>
                </span>
              </button>
              <button type="button" className={styles.onlyPhone} onClick={pick(dialogs.invite)}>
                <Image src="/assets/item-envelope.png" alt="" width={39} height={42} />
                <span>
                  Have an invite?<small>Find out how to join your friends.</small>
                </span>
              </button>
            </div>
          </div>
        </div>
      </header>
    </div>
  );
}
