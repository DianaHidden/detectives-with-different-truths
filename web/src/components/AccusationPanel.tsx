"use client";

// Competition accusations (spec 003 req. 17; data-model.md AccusationView): only correct/incorrect is public.
import { useState } from "react";

import { useServices } from "@/app/providers";
import type { GameView, MyClue, Seat } from "@/chain/types";
import { AccState } from "@/game/constants";
import { seatName } from "@/game/names";
import { useTx } from "@/hooks/useTx";

import { LastVerdict } from "./Verdict";
import { Theory } from "./Theory";
import styles from "./theory.module.css";
import { formatSeconds } from "./Timer";
import { type PartialTriple } from "./TriplePicker";
import { Spinner } from "./ui/Spinner";
import { TxStatus } from "./ui/TxStatus";

export function AccusationPanel({
  game,
  mySeat,
  now,
  clues,
}: {
  game: GameView;
  mySeat: Seat | null;
  now: number;
  clues?: readonly MyClue[];
}) {
  const { adapter } = useServices();
  const tx = useTx();
  const [pick, setPick] = useState<PartialTriple>({});
  const pending = game.accusations.find((a) => a.state === AccState.Pending);
  const out = mySeat !== null && (game.eliminated & (1 << mySeat)) !== 0;
  const name = (s: Seat) => seatName(s);
  const playing = mySeat !== null && !out && now < game.deadline;

  return (
    <section className={styles.panel} aria-labelledby="accuse-title">
      <h2 id="accuse-title">Accuse</h2>
      {pending !== undefined ? (
        <p>
          <Spinner
            label={`${name(pending.seat)} accused. Checking it without opening the case… (${formatSeconds(pending.madeAt + game.graceSeconds - now)} left for the proof)`}
          />
        </p>
      ) : out ? (
        <p>You are out of this game. You can still chat and watch.</p>
      ) : playing ? (
        <p className={styles.meta}>The first correct accusation wins. A wrong one puts you out.</p>
      ) : (
        <p className={styles.meta}>{mySeat === null ? "Only the three players can accuse." : "Time is up."}</p>
      )}
      {playing ? (
        <Theory
          kind="accusation"
          draft={pick}
          onDraft={setPick}
          ready={pending === undefined}
          target={String(game.accusations.length)}
          waitNote="Another accusation is being checked."
          busy={tx.state.busy !== null}
          clues={clues}
          onSubmit={(triple) => {
            setPick({}); // the open choice does not outlive its confirmation (spec 003 req. 5); a retry is rebuilt
            void tx.run("Encrypting and sending your accusation…", () => adapter.accuse(game.table.tableId, triple));
          }}
        />
      ) : null}
      <TxStatus state={tx.state} />
      <LastVerdict game={game} />
      {game.accusations.some((a) => a.state !== AccState.Pending) ? (
        <ol className={styles.history}>
          {game.accusations
            .filter((a) => a.state !== AccState.Pending)
            .map((a) => (
              <li key={a.accusationId}>
                {name(a.seat)}:{" "}
                {a.state === AccState.Cancelled
                  ? "no proof in time"
                  : a.correct
                    ? "correct"
                    : "incorrect, out of the game"}
              </li>
            ))}
        </ol>
      ) : null}
    </section>
  );
}
