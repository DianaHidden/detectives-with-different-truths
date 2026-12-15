"use client";

// The end (spec 003 req. 21-24): the winner at once, the reveal after finality (called by any open site), the case,
// the false clue, the mole and the agreed triples, my cards marked true or false, and the access log.
import Image from "next/image";

import { useServices, useSession } from "@/app/providers";
import type { GameView, Seat } from "@/chain/types";
import { caseText } from "@/game/clues";
import { Mode, Outcome, ROOMS, SEPOLIA_BLOCK_SECONDS, SUSPECTS, TOOLS } from "@/game/constants";
import { sameAddress, seatImage, seatName } from "@/game/names";
import { outcomeReason, outcomeTitle } from "@/game/texts";
import { useAutoActions } from "@/hooks/useAutoActions";
import { useChainNow } from "@/hooks/useChainNow";

import { AccessLog } from "./AccessLog";
import desk from "./desk.module.css";
import { DeskTop } from "./DeskTop";
import { MyCardsView, useMyCards } from "./MyCards";
import motion from "./motion.module.css";
import { LastVerdict } from "./Verdict";
import styles from "./results.module.css";
import { useDialogs } from "./site/dialogs";
import { Spinner } from "./ui/Spinner";

export function ResultsScreen({ game }: { game: GameView }) {
  const session = useSession();
  const { kind } = useServices();
  const dialogs = useDialogs();
  const me = session.address;
  const now = useChainNow(game.now);
  useAutoActions(game, me, now, kind === "stub" ? 1500 : 2000, kind === "stub" ? 0 : 40_000);
  const idx = game.table.seats.findIndex((s) => sameAddress(s, me));
  const mySeat = idx < 0 ? null : (idx as Seat);
  const abandoned = game.outcome === Outcome.Abandoned;
  const { cards, error, owner } = useMyCards(game.table.tableId, mySeat !== null && !abandoned);
  const winnerName = game.winnerSeat !== null ? seatName(game.winnerSeat) : null;
  const rev = game.revealed;
  const blocksLeft = Number(game.revealableAt - game.currentBlock);
  const settling = rev !== null && game.table.mode === Mode.Mole && game.outcome === Outcome.None;

  const scene = abandoned
    ? "scene-waiting.png"
    : game.outcome === Outcome.CompetitionWin && game.winnerSeat === mySeat
      ? "scene-win.png"
      : rev !== null
        ? "scene-reveal.png"
        : "scene-lose.png";

  const hasWinner = game.winnerSeat !== null || game.outcome === Outcome.HonestWin || game.outcome === Outcome.MoleWin;
  const totalBlocks = Math.max(1, Number(game.revealableAt - game.endBlock));
  const waited = Math.min(1, Math.max(0, 1 - blocksLeft / totalBlocks));
  /** What everyone can see about a seat once the game is over. */
  const tags = (i: number): string[] => [
    ...(game.outcome === Outcome.CompetitionWin && game.winnerSeat === i ? ["Winner"] : []),
    ...(rev !== null && rev.moleSeat === i ? ["The mole"] : []),
    ...((game.leakMask & (1 << i)) !== 0 ? ["Leaked a card"] : (game.eliminated & (1 << i)) !== 0 ? ["Out"] : []),
  ];

  return (
    <div className={desk.page}>
      <DeskTop game={game} mySeat={mySeat}>
        <span className={styles.over}>Game over</span>
        <button type="button" className={desk.round} aria-label="How to play" onClick={dialogs.rules}>
          ?
        </button>
        <button type="button" className={styles.again} onClick={dialogs.create}>
          New table
        </button>
      </DeskTop>

      <div className={styles.main}>
        <section className={styles.hero}>
          {hasWinner ? (
            <div className={motion.chest} aria-hidden="true">
              <Image className={motion.chestClosed} src="/assets/item-chest.png" alt="" width={180} height={180} />
              <Image className={motion.chestOpen} src="/assets/item-chest-open.png" alt="" width={180} height={180} />
              <Image className={motion.confetti} src="/assets/item-confetti.png" alt="" width={180} height={180} />
            </div>
          ) : (
            <Image className={styles.scene} src={`/assets/${scene}`} alt="" width={800} height={560} />
          )}
          <h1>{outcomeTitle(game.outcome, game.table.mode, winnerName)}</h1>
          <p className={styles.reason}>{outcomeReason(game.outcome, game.table.mode)}</p>
          {settling ? <Spinner label="Deciding the winner from the revealed mole seat…" /> : null}
          {abandoned ? null : (
            <ul className={styles.cast} aria-label="Detectives">
              {game.table.seats.map((seat, i) =>
                seat === null ? null : (
                  <li key={i} className={tags(i).includes("Out") ? styles.castOut : undefined}>
                    <span className={`${styles.face} ${i === 1 ? styles.seat1 : i === 2 ? styles.seat2 : ""}`}>
                      <Image src={`/assets/${seatImage(i)}`} alt="" width={64} height={85} />
                    </span>
                    <b>
                      {seatName(i)}
                      {i === mySeat ? " (you)" : ""}
                    </b>
                    {tags(i).map((t) => (
                      <span key={t} className={`${styles.tag} ${t === "Winner" ? styles.tagWin : ""}`}>
                        {t}
                      </span>
                    ))}
                  </li>
                ),
              )}
            </ul>
          )}
        </section>

        {/* the verdict that ended the game is shown here too: a winning result ends the game at once */}
        <LastVerdict game={game} />

        {abandoned ? (
          <section className={styles.card}>
            <p>No cards were dealt, and nothing will be revealed.</p>
          </section>
        ) : rev === null ? (
          <section className={`${styles.card} ${styles.sealed}`} aria-label="Waiting for the reveal">
            <Image src="/assets/item-case-folder.png" alt="" width={72} height={68} />
            <div>
              <h2>The case is revealed once the end is final</h2>
              {blocksLeft > 0 ? (
                <>
                  <div
                    className={styles.bar}
                    role="progressbar"
                    aria-label="Blocks until the reveal"
                    aria-valuemin={0}
                    aria-valuemax={totalBlocks}
                    aria-valuenow={Math.round(waited * totalBlocks)}
                  >
                    <span style={{ transform: `scaleX(${waited})` }} />
                  </div>
                  <p>
                    {blocksLeft} blocks to go, about{" "}
                    {Math.max(1, Math.round((blocksLeft * SEPOLIA_BLOCK_SECONDS) / 60))} minutes. The chain must not be
                    able to undo the end of the game before the case is public. Keep this page open: it reveals the case
                    by itself.
                  </p>
                </>
              ) : (
                <p>
                  <Spinner label="Revealing the case…" />
                </p>
              )}
            </div>
          </section>
        ) : (
          <section role="region" aria-label="The case" className={`${styles.card} ${motion.backdrop}`}>
            {/* the revealed room as the case's backdrop (spec 004 req. 3); public after the reveal */}
            <Image
              className={motion.backdropImage}
              src={`/assets/${ROOMS[rev.room]!.image}`}
              alt=""
              fill
              sizes="100vw"
            />
            <p className={styles.eyebrow}>Case revealed</p>
            <h2>The case: {caseText(rev.suspect, rev.tool, rev.room)}</h2>
            <div className={styles.case}>
              {[SUSPECTS[rev.suspect]!, TOOLS[rev.tool]!, ROOMS[rev.room]!].map((item, i) => (
                <figure key={item.image} className={[styles.who, styles.what, styles.where][i]}>
                  <Image src={`/assets/${item.image}`} alt={item.alt} width={200} height={140} />
                  <figcaption>
                    <span>{["Suspect", "Tool", "Room"][i]}</span>
                    {item.name}
                  </figcaption>
                </figure>
              ))}
            </div>
            <ul className={styles.facts}>
              <li>
                Clue {(rev.falseSlot % 4) + 1} of {seatName(Math.floor(rev.falseSlot / 4))} was false.
              </li>
              {rev.moleSeat !== null ? <li>The mole was {seatName(rev.moleSeat)}.</li> : null}
              {rev.agreedTriples.length > 0 ? (
                <li>
                  Wrong answers the table agreed on:{" "}
                  {rev.agreedTriples.map((t) => caseText(t.suspect, t.tool, t.room)).join("; ")}.
                </li>
              ) : null}
            </ul>
          </section>
        )}

        {mySeat !== null && !abandoned ? (
          <section aria-labelledby="your-cards-title">
            <h2 id="your-cards-title" className={styles.title}>
              Your cards
            </h2>
            <MyCardsView cards={cards} error={error} owner={owner} falseSlot={rev?.falseSlot ?? null} />
          </section>
        ) : null}

        {!abandoned ? (
          <section className={styles.card} aria-labelledby="access-title">
            <h2 id="access-title">Access log</h2>
            <AccessLog tableId={game.table.tableId} seats={game.table.seats} refreshKey={`${game.revealed !== null}`} />
          </section>
        ) : null}
      </div>
    </div>
  );
}
