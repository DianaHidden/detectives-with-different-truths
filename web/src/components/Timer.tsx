import styles from "./game.module.css";
import motion from "./motion.module.css";

export function formatSeconds(s: number): string {
  const t = Math.max(0, Math.floor(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
}

const R = 20;
const C = 2 * Math.PI * R;

/** Time left with a ring that empties as the timer runs (spec 004 req. 2). */
export function Timer({ left, label, total }: { left: number; label: string; total?: number }) {
  const share = total !== undefined && total > 0 ? Math.min(1, Math.max(0, left / total)) : 1;
  return (
    <div className={styles.timer} role="timer" aria-label={label}>
      <svg className={motion.ring} viewBox="0 0 48 48" aria-hidden="true" data-share={share.toFixed(3)}>
        <circle className={motion.ringTrack} cx="24" cy="24" r={R} fill="none" strokeWidth="5" />
        <circle
          className={motion.ringLeft}
          cx="24"
          cy="24"
          r={R}
          fill="none"
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={C}
          strokeDashoffset={C * (1 - share)}
        />
      </svg>
      <span>{left > 0 ? formatSeconds(left) : "Time is up"}</span>
    </div>
  );
}
