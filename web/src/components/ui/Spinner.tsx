import styles from "./ui.module.css";

export function Spinner({ label }: { label?: string }) {
  return (
    <span role="status" aria-live="polite">
      <span className={styles.spinner} aria-hidden="true" /> {label ?? <span className="visually-hidden">Loading</span>}
    </span>
  );
}
