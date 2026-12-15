"use client";

// The game as a Detective Desk: a top bar with the
// three detectives and the timer, my clues and the round or accusation panel on the left, and a table chat that can
// be folded away. The narrator's lines come from public game state only (src/game/narrator.ts).
import { useEffect, useMemo, useRef, useState } from "react";

import { useServices, useSession } from "@/app/providers";
import type { GameView, Seat } from "@/chain/types";
import { Mode } from "@/game/constants";
import { sameAddress } from "@/game/names";
import { narrate } from "@/game/narrator";
import { useAutoActions } from "@/hooks/useAutoActions";
import { useChainNow } from "@/hooks/useChainNow";

import { AccusationPanel } from "./AccusationPanel";
import { ChatPanel } from "./ChatPanel";
import { DeskTop } from "./DeskTop";
import styles from "./desk.module.css";
import { LeakNotice } from "./LeakNotice";
import { MyCardsView, useMyCards } from "./MyCards";
import { RoundPanel } from "./RoundPanel";
import { useDialogs } from "./site/dialogs";
import { Timer } from "./Timer";

export function GameScreen({ game }: { game: GameView }) {
  const session = useSession();
  const { kind } = useServices();
  const dialogs = useDialogs();
  const me = session.address;
  const idx = game.table.seats.findIndex((s) => sameAddress(s, me));
  const mySeat = idx < 0 ? null : (idx as Seat);
  const now = useChainNow(game.now);
  useAutoActions(game, me, now, kind === "stub" ? 1500 : 2000, kind === "stub" ? 0 : 40_000);
  const { cards, error, owner } = useMyCards(game.table.tableId, mySeat !== null);
  const mole = game.table.mode === Mode.Mole;

  // The narrator reads public state only; the lines are recomputed when a public event changes.
  const narrationKey = JSON.stringify([
    game.activeAt,
    game.rounds.map((r) => [r.roundId, r.state, r.result]),
    game.accusations.map((a) => [a.accusationId, a.state, a.correct]),
  ]);
  const narration = useMemo(() => narrate(game), [narrationKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Chat: open beside the desk on a wide screen, folded behind a button on a phone. Folding keeps the panel mounted,
  // so the draft, the place in the history and the connection stay.
  const [chatOpen, setChatOpen] = useState(true);
  const [total, setTotal] = useState(0);
  const [seen, setSeen] = useState(0);
  const chatButton = useRef<HTMLButtonElement>(null);
  const folded = useRef(false);
  /* eslint-disable react-hooks/set-state-in-effect -- the viewport is only known in the browser */
  useEffect(() => {
    if (matchMedia("(max-width: 820px)").matches) setChatOpen(false);
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (folded.current && !chatOpen) chatButton.current?.focus({ preventScroll: true });
  }, [chatOpen]);
  const unread = chatOpen ? 0 : Math.max(0, total - seen);
  // On a phone the open chat covers the desk: the desk behind it is out of reach for the keyboard too.
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const q = matchMedia("(max-width: 820px)");
    const sync = () => setNarrow(q.matches);
    sync();
    q.addEventListener?.("change", sync);
    return () => q.removeEventListener?.("change", sync);
  }, []);
  // The site footer sits outside this screen: it is out of reach too while the chat covers everything.
  useEffect(() => {
    const footer = document.querySelector("footer");
    if (footer !== null) footer.inert = narrow && chatOpen;
    return () => {
      if (footer !== null) footer.inert = false;
    };
  }, [narrow, chatOpen]);

  return (
    <div className={styles.page}>
      <DeskTop game={game} mySeat={mySeat} inert={narrow && chatOpen}>
        <span className={styles.clock}>
          <Timer left={game.deadline - now} total={game.table.timerSeconds} label="Time left in the game" />
        </span>
        <button type="button" className={styles.round} aria-label="How to play" onClick={dialogs.rules}>
          ?
        </button>
        {!chatOpen ? (
          <button
            type="button"
            ref={chatButton}
            className={styles.chatButton}
            onClick={() => {
              setChatOpen(true);
              setSeen(total);
            }}
          >
            <span className={styles.wide}>Table chat</span>
            <span className={styles.narrow}>Chat</span>
            {unread > 0 ? (
              <span className={styles.badge} aria-label={`${unread} unread`}>
                {unread > 99 ? "99+" : unread}
              </span>
            ) : null}
          </button>
        ) : null}
      </DeskTop>

      <div className={`${styles.desk} ${chatOpen ? "" : styles.folded}`}>
        <div className={styles.main} inert={narrow && chatOpen}>
          <LeakNotice game={game} />
          {mySeat !== null ? (
            <section aria-labelledby="clues-title">
              <div className={styles.heading}>
                <h1 id="clues-title">Your clues</h1>
                <span>Only you can see these</span>
              </div>
              <p className={styles.sub}>
                One of the twelve clues at this table is false.
                {mole ? " One detective is the mole and knows the case." : " The first correct accusation wins."}
              </p>
              <MyCardsView cards={cards} error={error} owner={owner} />
            </section>
          ) : (
            <section>
              <h1>Watching this table</h1>
              <p className={styles.sub}>Only its three players see their cards.</p>
            </section>
          )}
          {mole ? (
            <RoundPanel key={owner ?? ""} game={game} mySeat={mySeat} now={now} clues={cards?.clues} />
          ) : (
            <AccusationPanel key={owner ?? ""} game={game} mySeat={mySeat} now={now} clues={cards?.clues} />
          )}
        </div>
        <aside
          className={styles.side}
          hidden={!chatOpen}
          onKeyDown={(e) => {
            if (e.key === "Escape" && matchMedia("(max-width: 820px)").matches) {
              folded.current = true;
              setSeen(total);
              setChatOpen(false);
            }
          }}
        >
          <ChatPanel
            tableId={game.table.tableId}
            seats={game.table.seats}
            narration={narration}
            shown={chatOpen}
            onTotal={setTotal}
            onFold={() => {
              folded.current = true;
              setSeen(total);
              setChatOpen(false);
            }}
          />
        </aside>
      </div>
    </div>
  );
}
