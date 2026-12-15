"use client";

// Mole rounds (spec 003 req. 16; data-model.md RoundView): open, submit a triple or pass, who submitted, results.
import { useState } from "react";
import type { Address } from "viem";

import { useServices } from "@/app/providers";
import type { GameView, MyClue, Seat } from "@/chain/types";
import { MAX_OPENINGS, RoundState } from "@/game/constants";
import { roundResultText } from "@/game/texts";
import { useTx } from "@/hooks/useTx";

import { LastVerdict } from "./Verdict";
import dots from "./game.module.css";
import { Theory } from "./Theory";
import styles from "./theory.module.css";
import { formatSeconds } from "./Timer";
import { type PartialTriple } from "./TriplePicker";
import { Spinner } from "./ui/Spinner";
import { TxStatus } from "./ui/TxStatus";

export function RoundPanel({
  game,
  mySeat,
  now,
  clues,
}: {
  game: GameView;
  mySeat: Seat | null;
  now: number;
  me?: Address;
  clues?: readonly MyClue[];
}) {
  const { adapter } = useServices();
  const tx = useTx();
  const [pick, setPick] = useState<PartialTriple>({}); // my draft: kept between rounds, cleared once submitted
  const id = game.table.tableId;
  const current = game.rounds[game.rounds.length - 1];
  const open = current?.state === RoundState.Open;
  const waiting = current?.state === RoundState.Waiting;
  const canOpen = mySeat !== null && !open && !waiting && now < game.deadline && game.openings < MAX_OPENINGS;
  const submitted = current !== undefined && mySeat !== null && (current.submittedMask & (1 << mySeat)) !== 0;
  const busy = tx.state.busy !== null;

  return (
    <section className={styles.panel} aria-labelledby="rounds-title">
      <h2 id="rounds-title">Accusation rounds</h2>
      <p className={styles.meta}>
        Rounds opened: {game.openings} of {MAX_OPENINGS} · Wrong agreed answers left: {game.accusationsLeft}
      </p>

      {open ? (
        <p className={styles.status}>
          <strong>Round {current.roundId} is open</strong>
          <span>· closes in {formatSeconds(current.closesAt - now)} ·</span>
          <span className={dots.dots} aria-label={`${popcount(current.submittedMask)} of 3 submitted`}>
            {[0, 1, 2].map((s) => (
              <span key={s} className={`${dots.dot} ${(current.submittedMask >> s) & 1 ? dots.dotOn : ""}`} />
            ))}
          </span>
        </p>
      ) : waiting ? (
        <p>
          <Spinner
            label={`Round ${current.roundId} is closed. Getting its result… (${formatSeconds((current.graceEndsAt ?? now) - now)} left for the proof)`}
          />
        </p>
      ) : (
        <div className="row">
          <button
            type="button"
            className={`${styles.btn} ${styles.primary}`}
            disabled={!canOpen || busy}
            onClick={() => void tx.run("Opening a round…", () => adapter.openRound(id))}
          >
            Open a round
          </button>
          {!canOpen && mySeat !== null ? (
            <span className="muted">
              {now >= game.deadline ? "Time is up." : game.openings >= MAX_OPENINGS ? "No rounds left." : ""}
            </span>
          ) : null}
        </div>
      )}

      {open && submitted ? (
        <p>Your choice is sealed. Nobody, including the site, can see what you chose.</p>
      ) : mySeat !== null && !waiting && (open || canOpen) ? (
        <Theory
          kind="round"
          draft={pick}
          onDraft={setPick}
          ready={open && now < current.closesAt && now < game.deadline}
          target={open ? String(current.roundId) : ""}
          waitNote={open ? "This round is closing." : "You can draft now and submit once a round is open."}
          limit={open ? `closes in ${formatSeconds(current.closesAt - now)}` : undefined}
          busy={busy}
          clues={clues}
          onSubmit={(triple) => {
            setPick({}); // the open choice does not outlive its confirmation (spec 003 req. 5); a retry is rebuilt
            void tx.run("Encrypting and sending your theory…", () => adapter.submit(id, current!.roundId, triple));
          }}
          onPass={() =>
            void tx.run("Encrypting and sending your pass…", () => adapter.submit(id, current!.roundId, "pass"))
          }
        />
      ) : null}
      <TxStatus state={tx.state} />

      {game.rounds.some((r) => r.state === RoundState.Resolved || r.state === RoundState.Annulled) ? (
        <>
          <LastVerdict game={game} />
          <h3>Results</h3>
          <ol className={styles.history}>
            {game.rounds
              .filter((r) => r.state === RoundState.Resolved || r.state === RoundState.Annulled)
              .map((r) => (
                <li key={r.roundId}>
                  Round {r.roundId}: {roundResultText(r.result, r.state === RoundState.Annulled)}
                </li>
              ))}
          </ol>
        </>
      ) : null}
    </section>
  );
}

function popcount(m: number): number {
  return (m & 1) + ((m >> 1) & 1) + ((m >> 2) & 1);
}
