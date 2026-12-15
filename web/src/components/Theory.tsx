"use client";

// "Your theory": a private draft of who, with what and where, built in a dialog and sent
// only after a separate review step. Used for a Mole round (submit or pass) and for a Competition accusation.
// The draft lives in this tab's memory only. Its pictures are the local copies of the fixed card set, so no request
// depends on what the player picked.
import Image from "next/image";
import { useEffect, useRef, useState } from "react";

import type { MyClue, Triple } from "@/chain/types";
import { decodeMask } from "@/game/clues";
import { ROOMS, SUSPECTS, TOOLS, categoryItems } from "@/game/constants";

import { usePrivateImages } from "./private-images";
import styles from "./theory.module.css";
import { TriplePicker, complete, type PartialTriple } from "./TriplePicker";

const GROUPS = [
  { key: "suspect", label: "Suspect", choose: "Choose a suspect", items: SUSPECTS },
  { key: "tool", label: "Tool", choose: "Choose a tool", items: TOOLS },
  { key: "room", label: "Room", choose: "Choose a room", items: ROOMS },
] as const;

type Step = "edit" | "review" | "pass";

function summary(t: PartialTriple): string {
  const parts = GROUPS.map((g) => (t[g.key] === undefined ? null : g.items[t[g.key]!]!.name)).filter(Boolean);
  return parts.length === 0 ? "Who, with what, and where?" : parts.join(" · ");
}

/** What my own clues say about each category, as a reminder beside the choices. */
function hintsFrom(clues: readonly MyClue[] | undefined): readonly string[] | undefined {
  if (clues === undefined) return undefined;
  return [0, 1, 2].map((c) =>
    clues
      .filter((k) => k.category === c)
      .map((k) =>
        decodeMask(k.mask)
          .map((v) => categoryItems(k.category)[v]!.name)
          .join(" or "),
      )
      .join(" · "),
  );
}

export function Theory({
  kind,
  draft,
  onDraft,
  ready,
  target,
  waitNote,
  limit,
  busy,
  clues,
  onSubmit,
  onPass,
}: {
  kind: "round" | "accusation";
  draft: PartialTriple;
  onDraft: (t: PartialTriple) => void;
  /** A theory can be sent right now (a round is open, or the game is on). The draft can be edited either way. */
  ready: boolean;
  /**
   * What a confirmation would be sent to (the open round's id). A confirmation is good only for the target it was
   * opened for: if the target changes under an open review or pass step, the step is dropped and must be redone
   *.
   */
  target: string;
  /** Why it cannot be sent yet, in plain words. */
  waitNote?: string;
  /** Time left to send, shown inside the dialog. */
  limit?: string;
  busy: boolean;
  /** My own clues, for the reminders in the editor. */
  clues?: readonly MyClue[];
  onSubmit: (triple: Triple) => void;
  onPass?: () => void;
}) {
  const [shown, setShown] = useState<{ step: Step; target: string } | null>(null);
  // A review or pass step opened for another target is stale: back to the editor (review) or closed (pass).
  const step: Step | null =
    shown === null
      ? null
      : shown.target === target || shown.step === "edit"
        ? shown.step
        : shown.step === "review"
          ? "edit"
          : null;
  const setStep = (s: Step | null) => setShown(s === null ? null : { step: s, target });
  const [focusGroup, setFocusGroup] = useState<number | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const images = usePrivateImages();
  const triple = complete(draft);
  const started = draft.suspect !== undefined || draft.tool !== undefined || draft.room !== undefined;
  const round = kind === "round";

  useEffect(() => {
    const el = dialog.current;
    if (el === null) return;
    if (step !== null && !el.open) el.showModal();
    if (step === null && el.open) el.close();
    if (step === null) return;
    if (step === "edit" && focusGroup !== null) {
      const field = el.querySelectorAll("fieldset")[focusGroup];
      (field?.querySelector<HTMLInputElement>("input:checked") ?? field?.querySelector("input"))?.focus();
    } else title.current?.focus();
  }, [step, focusGroup]);

  const open = (s: Step, group: number | null = null) => {
    setFocusGroup(group);
    setStep(s);
  };
  const picture = (g: (typeof GROUPS)[number], className?: string) => {
    const v = draft[g.key];
    const src = v === undefined ? undefined : images?.get(g.items[v]!.image);
    // eslint-disable-next-line @next/next/no-img-element -- a local object URL: no request depends on the choice
    return src === undefined ? null : <img className={className} src={src} alt="" />;
  };

  const heading =
    step === "pass"
      ? "Pass this round?"
      : step === "review"
        ? round
          ? "Submit this theory?"
          : "Make an accusation?"
        : "Your theory";

  return (
    <div className={styles.theory}>
      <div className={styles.brief}>
        {/* eager: its loading must not depend on how tall my (private) cards above it are */}
        <Image src="/assets/item-case-folder.png" alt="" width={52} height={49} loading="eager" />
        <div className={styles.grow}>
          <h3>Your theory</h3>
          <p className={styles.small}>Only you can see this draft.</p>
        </div>
      </div>
      <div className={styles.slots}>
        {GROUPS.map((g, i) => {
          const v = draft[g.key];
          return (
            <button
              key={g.key}
              type="button"
              className={styles.slot}
              disabled={busy}
              onClick={() => open("edit", i)}
              aria-label={v === undefined ? g.choose : `${g.label}: ${g.items[v]!.name}. Change`}
            >
              {v === undefined ? (
                <span className={styles.plus} aria-hidden="true">
                  +
                </span>
              ) : (
                (picture(g) ?? <span className={styles.plus} aria-hidden="true" />)
              )}
              <span className={styles.grow}>
                <span className={styles.small}>{g.label}</span>
                <b>{v === undefined ? g.choose : g.items[v]!.name}</b>
              </span>
            </button>
          );
        })}
      </div>
      <div className={styles.actions}>
        {waitNote !== undefined && !ready ? <span className={styles.small}>{waitNote}</span> : null}
        {round && onPass && ready ? (
          <button type="button" className={styles.btn} disabled={busy} onClick={() => open("pass")}>
            Pass
          </button>
        ) : null}
        <button
          type="button"
          className={`${styles.btn} ${ready ? styles.primary : ""}`}
          disabled={busy}
          onClick={() => open(triple !== null && ready ? "review" : "edit")}
        >
          {triple !== null && ready
            ? round
              ? "Review theory"
              : "Review accusation"
            : started
              ? "Edit theory"
              : "Build theory"}
        </button>
      </div>

      <dialog
        ref={dialog}
        className={styles.dialog}
        aria-labelledby="theory-title"
        onClose={() => setStep(null)}
        onClick={(e) => {
          if (e.target === e.currentTarget) setStep(null); // the backdrop
        }}
      >
        {step === null ? null : (
          <div className={styles.box}>
            <div className={styles.head}>
              <h2 id="theory-title" ref={title} tabIndex={-1}>
                {heading}
              </h2>
              <span className={styles.small}>Only you{limit !== undefined && ready ? ` · ${limit}` : ""}</span>
            </div>

            {step === "edit" ? (
              <>
                <TriplePicker name={`theory-${kind}`} value={draft} onChange={onDraft} hints={hintsFrom(clues)} />
                <div className={styles.sticky}>
                  <p className={styles.summary} aria-live="polite">
                    {summary(draft)}
                  </p>
                  <div className={styles.row}>
                    <button type="button" className={styles.btn} onClick={() => setStep(null)}>
                      Save draft
                    </button>
                    <button
                      type="button"
                      className={`${styles.btn} ${styles.primary}`}
                      disabled={triple === null || !ready}
                      onClick={() => open("review")}
                    >
                      Review
                    </button>
                  </div>
                  {!ready && waitNote !== undefined ? <p className={styles.small}>{waitNote}</p> : null}
                </div>
              </>
            ) : step === "review" ? (
              <>
                <div className={styles.preview}>
                  {GROUPS.map((g) => (
                    <figure key={g.key}>
                      {picture(g)}
                      <figcaption>
                        <span className={styles.small}>{g.label}</span>
                        {draft[g.key] === undefined ? "" : g.items[draft[g.key]!]!.name}
                      </figcaption>
                    </figure>
                  ))}
                </div>
                <p>
                  {round ? `Round ${target}. ` : ""}
                  {round
                    ? "Your choice is final for this round. Two matching theories count as one accusation. It is encrypted on this device; only the round result becomes public."
                    : "A wrong accusation puts you out of the game. It is encrypted on this device; the table sees only whether you got it right."}
                </p>
                <div className={styles.row}>
                  <button type="button" className={styles.btn} onClick={() => open("edit")}>
                    Go back
                  </button>
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.primary}`}
                    disabled={triple === null || !ready || busy}
                    onClick={() => {
                      if (triple === null || shown?.target !== target) return;
                      setStep(null);
                      onSubmit(triple);
                    }}
                  >
                    {round ? "Submit theory" : "Accuse"}
                  </button>
                </div>
              </>
            ) : (
              <>
                <p>
                  Round {target}. You cannot submit a theory in this round after passing. Your draft stays for the next
                  one.
                </p>
                <div className={styles.row}>
                  <button type="button" className={styles.btn} onClick={() => setStep(null)}>
                    Go back
                  </button>
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.primary}`}
                    disabled={!ready || busy}
                    onClick={() => {
                      if (shown?.target !== target) return;
                      setStep(null);
                      onPass?.();
                    }}
                  >
                    Confirm pass
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </dialog>
    </div>
  );
}
