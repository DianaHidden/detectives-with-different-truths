// The stamp over a public result, with a reaction pose (spec 004 req. 2). Only public facts drive it: an
// accusation's correct/incorrect and the accuser's seat, or a round's result 0/1/2. The accused triple stays
// encrypted and never picks a picture.
import Image from "next/image";

import type { GameView } from "@/chain/types";
import { AccState, Mode, RoundState } from "@/game/constants";
import { roundResultText } from "@/game/texts";
import { seatImage, seatName } from "@/game/names";

import styles from "./motion.module.css";

export type VerdictKind = "correct" | "wrong" | "none" | "annulled";

const STAMP: Record<VerdictKind, string> = {
  correct: "Correct",
  wrong: "Wrong",
  none: "No agreement",
  annulled: "Annulled",
};

/** Competition: the accuser's detective, smug when right, shocked when wrong. */
export function accusationPose(seat: number, correct: boolean): { src: string; alt: string } {
  const base = seatImage(seat).replace(/\.png$/, "");
  return {
    src: `/assets/${base}-${correct ? "smug" : "shock"}.png`,
    alt: `${seatName(seat)} looks ${correct ? "smug" : "shocked"}`,
  };
}

/** Mole round: a badge for the honest win, a broken heart for a wrong agreement, a question mark otherwise. */
export function roundPose(
  result: 0 | 1 | 2 | null,
  annulled: boolean,
): { src: string; alt: string; kind: VerdictKind } {
  if (annulled) return { src: "/assets/item-hourglass.png", alt: "", kind: "annulled" };
  if (result === 1) return { src: "/assets/item-badge.png", alt: "", kind: "correct" };
  if (result === 2) return { src: "/assets/item-heart-broken.png", alt: "", kind: "wrong" };
  return { src: "/assets/item-question.png", alt: "", kind: "none" };
}

export function Verdict({
  kind,
  pose,
  caption,
}: {
  kind: VerdictKind;
  pose: { src: string; alt: string };
  caption: string;
}) {
  return (
    <figure className={styles.verdict} aria-live="polite">
      {/* eager: a lazy picture below my cards would load depending on how tall my (private) cards are */}
      <Image className={styles.pose} src={pose.src} alt={pose.alt} width={120} height={160} loading="eager" />
      <span className={`${styles.stamp} ${styles[kind]}`}>{STAMP[kind]}</span>
      <figcaption>{caption}</figcaption>
    </figure>
  );
}

/** The latest public verdict of a game: its last resolved accusation (Competition) or round (Mole). */
export function LastVerdict({ game }: { game: GameView }) {
  if (game.table.mode === Mode.Competition) {
    const last = [...game.accusations].reverse().find((a) => a.state === AccState.Resolved);
    if (last === undefined || last.correct === null) return null;
    return (
      <Verdict
        key={`a${last.accusationId}`}
        kind={last.correct ? "correct" : "wrong"}
        pose={accusationPose(last.seat, last.correct)}
        caption={`${seatName(last.seat)}'s accusation was ${last.correct ? "correct" : "wrong"}.`}
      />
    );
  }
  const last = [...game.rounds]
    .reverse()
    .find((r) => r.state === RoundState.Resolved || r.state === RoundState.Annulled);
  if (last === undefined) return null;
  const p = roundPose(last.result as 0 | 1 | 2 | null, last.state === RoundState.Annulled);
  return (
    <Verdict
      key={`r${last.roundId}`}
      kind={p.kind}
      pose={p}
      caption={`Round ${last.roundId}: ${roundResultText(last.result, last.state === RoundState.Annulled)}`}
    />
  );
}
