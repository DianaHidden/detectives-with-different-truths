import type { MyClue } from "@/chain/types";
import { clueSentence, decodeMask } from "@/game/clues";
import { CATEGORY_NOUNS, categoryItems } from "@/game/constants";
import { clueStory } from "@/game/stories";

import styles from "./cards.module.css";
import { ROLE_IMAGES, usePrivateImages } from "./private-images";

export type ClueMark = "trust" | "doubt";

const TINT = [styles.suspect, styles.tool, styles.room] as const;

/**
 * One of my clue cards ("Sealed" direction, owner 2026-12-15): sealed until I open it, then its two candidates, a
 * short story and the plain sentence, with a private mark (trust / doubt) that never leaves this device.
 */
export function ClueCard({
  clue,
  index,
  truth,
  open = true,
  onOpen,
  mark = null,
  onMark,
  large = false,
}: {
  clue: MyClue;
  index: number;
  truth?: boolean | null;
  open?: boolean;
  onOpen?: () => void;
  mark?: ClueMark | null;
  onMark?: (mark: ClueMark | null) => void;
  /** The big single-card layout of the desk carousel: pictures on top, the story below. */
  large?: boolean;
}) {
  const items = categoryItems(clue.category);
  const images = usePrivateImages(); // local copies only: no request may depend on the mask
  const story = clueStory(clue.category, clue.mask);
  const noun = CATEGORY_NOUNS[clue.category];
  const seal = images?.get(ROLE_IMAGES.mole);
  return (
    <article
      className={`${styles.flip} ${open ? styles.open : ""} ${mark === "doubt" ? styles.doubted : ""} ${large ? styles.large : ""}`}
      aria-label={`Clue ${index + 1}`}
    >
      <button
        type="button"
        className={styles.back}
        inert={open}
        onClick={onOpen}
        aria-label={`Unseal clue ${index + 1}`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL, the same seal on every card */}
        {seal === undefined ? null : <img src={seal} alt="" width={74} height={74} />}
        <span>
          Clue {index + 1} · {noun}
        </span>
        <small>Tap to unseal</small>
      </button>
      <div className={styles.front} inert={!open}>
        <div className={`${styles.pair} ${TINT[clue.category]}`}>
          {decodeMask(clue.mask).map((v, i) => {
            const src = images?.get(items[v]!.image);
            return (
              <span key={v} className={styles.candidate}>
                {i === 1 ? <i aria-hidden="true">or</i> : null}
                {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL, never a network request */}
                {src === undefined ? null : <img src={src} alt={items[v]!.alt} width={110} height={110} />}
              </span>
            );
          })}
        </div>
        <div className={styles.body}>
          <span className={styles.kind}>
            Clue {index + 1} · {noun}
          </span>
          <h3 className={styles.title}>{story.title}</h3>
          <p className={styles.story}>{story.text}</p>
          <p className={styles.names}>{clueSentence(clue.category, clue.mask)}</p>
          {truth === true ? <span className="muted">This clue was true.</span> : null}
          {truth === false ? <strong className="accent-text">This was the false clue.</strong> : null}
          {onMark !== undefined && truth == null ? (
            <div className={styles.marks} role="group" aria-label="Your private mark">
              {(["trust", "doubt"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  data-mark={m}
                  aria-pressed={mark === m}
                  onClick={() => onMark(mark === m ? null : m)}
                >
                  {m === "trust" ? "I trust it" : "I doubt it"}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <span className={styles.stamp} aria-hidden="true">
          Doubt
        </span>
      </div>
    </article>
  );
}
