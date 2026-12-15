"use client";

import { useSyncExternalStore } from "react";

import { useServices, useSession } from "@/app/providers";
import { dripMessage, type DripStatusStore } from "@/drip/status";
import { DEV_ACCOUNT_NAMES } from "@/game/dev-accounts";

import styles from "./Header.module.css";
import { SiteNav } from "./site/SiteNav";

export function Header() {
  const { kind } = useServices();
  return (
    <>
      <SiteNav />
      {kind === "stub" ? <DevPanel /> : null}
      <DripBanner />
    </>
  );
}

/** Development only (stub): which account this tab plays, and time controls. */
function DevPanel() {
  const { dev, chooseAccount } = useServices();
  const session = useSession();
  if (dev === null || chooseAccount === null) return null;
  return (
    <div className={styles.dev} aria-label="Development controls">
      <strong>Stub</strong>
      <label>
        Play as{" "}
        <select
          value={session.displayName ?? ""}
          onChange={(e) => chooseAccount(e.target.value)}
          data-testid="dev-account"
        >
          <option value="" disabled>
            choose…
          </option>
          {DEV_ACCOUNT_NAMES.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
      <label>
        <input
          type="checkbox"
          defaultChecked={dev.isFast()}
          onChange={(e) => dev.fast(e.target.checked)}
          data-testid="dev-fast"
        />{" "}
        fast
      </label>
      <button className={styles.devButton} onClick={() => dev.skipSeconds(60)}>
        +1 min
      </button>
      <button className={styles.devButton} onClick={() => dev.skipSeconds(600)}>
        +10 min
      </button>
      <button className={styles.devButton} onClick={() => dev.skipBlocks(96)} data-testid="dev-skip-blocks">
        +96 blocks
      </button>
      <button className={styles.devButton} onClick={() => confirm("Forget every stub table?") && dev.reset()}>
        reset
      </button>
    </div>
  );
}

const IDLE = () => "idle" as const;
const noop = () => () => undefined;

/** Explains the gas drip when it is under way or did not work (spec 003 req. 9). */
function DripBanner() {
  const { dripStatus } = useServices();
  const store: DripStatusStore | undefined = dripStatus;
  const state = useSyncExternalStore(
    store ? (fn) => store.subscribe(fn) : noop,
    store ? () => store.get() : IDLE,
    IDLE,
  );
  const text = state === "sent" ? null : dripMessage(state);
  if (text === null) return null;
  const problem = state === "empty" || state === "cap" || state === "error";
  return (
    <p role={problem ? "alert" : "status"} className={problem ? styles.dripProblem : styles.dripInfo}>
      {text}
    </p>
  );
}
