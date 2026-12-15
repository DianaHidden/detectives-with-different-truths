import type { TxState } from "@/hooks/useTx";

import { Spinner } from "./Spinner";
import styles from "./ui.module.css";

/** The plain-words waiting state or error of an on-chain action (spec 003 req. 25). */
export function TxStatus({ state }: { state: TxState }) {
  return (
    <div className={styles.status} aria-live="polite">
      {state.busy !== null ? <Spinner label={state.busy} /> : null}
      {state.error !== null ? (
        <p role="alert" className={styles.error}>
          {state.error}
        </p>
      ) : null}
    </div>
  );
}
