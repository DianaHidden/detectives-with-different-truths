"use client";

// The navigation island of design 09: the name, the rules, Log in / Account. Nothing here opens in place:
// "How to play" goes to the full rules (owner, 2026-12-15).
import Image from "next/image";
import Link from "next/link";

import { useSession } from "@/app/providers";

import { useDialogs } from "./dialogs";
import styles from "./site.module.css";

export function SiteNav() {
  const dialogs = useDialogs();
  const session = useSession();
  const signedIn = session.status === "ready";

  return (
    <div className={styles.navspace} data-site-nav>
      <header className={styles.island}>
        <nav className={styles.nav} aria-label="Main">
          <Link href="/" className={styles.logo}>
            {/* the original mark, with its black magnifier drawn in white for the dark island (owner, 2026-12-15) */}
            <Image src="/logo-mark-light.png" alt="" width={32} height={32} priority />
            Whodunit
          </Link>
          <Link href="/how-to-play" className={styles.navlink}>
            How to play
          </Link>
          <button
            type="button"
            className={styles.signin}
            onClick={() => (signedIn ? dialogs.account() : dialogs.login("home"))}
          >
            {signedIn ? "Account" : "Log in"}
          </button>
        </nav>
      </header>
    </div>
  );
}
