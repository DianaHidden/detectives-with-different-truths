"use client";

// The game as a Detective Desk (spec 003 req. 15-19), laid out as "Spotlight" with "Objects" (owner 2026-12-17): a top
// bar with the three detectives and the timer, one big clue card at a time, the case folder that opens the theory and
// a speech bubble that opens the table chat. The narrator's lines come from public game state only (narrator.ts).
import Image from "next/image";
import { useEffect, useMemo, useRef, useState } from "react";

import { useServices, useSession } from "@/app/providers";
import type { GameView, Seat } from "@/chain/types";
import { MAX_OPENINGS, Mode, RoundState } from "@/game/constants";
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
import { formatSeconds, Timer } from "./Timer";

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

  // Spotlight (owner 2026-12-17): the cards fill the desk; the table chat slides in from the right and the theory
  // rises from the bottom. Both stay mounted while closed, so a draft, the place in the history and the chat
  // connection survive. While one is open, everything behind it is out of reach, the keyboard included.
  const [panel, setPanel] = useState<"chat" | "theory" | null>(null);
  const [total, setTotal] = useState(0);
  const [seen, setSeen] = useState(0);
  const opener = useRef<HTMLElement | null>(null);
  const sheetClose = useRef<HTMLButtonElement>(null);
  const unread = panel === "chat" ? 0 : Math.max(0, total - seen);
  const open = (which: "chat" | "theory", from: HTMLElement) => {
    opener.current = from; // the button itself: a click does not always focus it
    if (which === "chat") setSeen(total);
    setPanel(which);
  };
  const returnFocus = useRef(false);
  const close = () => {
    if (panel === "chat") setSeen(total);
    returnFocus.current = true; // the opener is inert until the panel has closed: focus it afterwards
    setPanel(null);
  };
  useEffect(() => {
    if (panel === null) return;
    const onKey = (e: KeyboardEvent) => {
      // a dialog opened from the panel (the theory's picker) handles its own Escape
      if (e.key === "Escape" && document.querySelector("dialog[open]") === null) close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }); // re-bound on every render so Escape always closes the panel that is open now
  // Opening the theory puts the keyboard on its close button; the chat focuses its own fold button.
  useEffect(() => {
    if (panel === "theory") sheetClose.current?.focus({ preventScroll: true });
    if (panel === null && returnFocus.current) {
      returnFocus.current = false;
      opener.current?.focus({ preventScroll: true });
    }
  }, [panel]);
  // The site footer sits outside this screen: it is out of reach too while a panel covers the desk.
  useEffect(() => {
    const footer = document.querySelector("footer");
    if (footer !== null) footer.inert = panel !== null;
    return () => {
      if (footer !== null) footer.inert = false;
    };
  }, [panel]);

  const current = game.rounds[game.rounds.length - 1];
  const roundNote = !mole
    ? "Accuse when you are sure"
    : current?.state === RoundState.Open
      ? `Round ${current.roundId} · ${formatSeconds(current.closesAt - now)} left`
      : `${game.openings} of ${MAX_OPENINGS} rounds used`;

  return (
    <div className={styles.page}>
      <DeskTop game={game} mySeat={mySeat} inert={panel !== null}>
        <span className={styles.clock}>
          <Timer left={game.deadline - now} total={game.table.timerSeconds} label="Time left in the game" />
        </span>
        <button type="button" className={styles.round} aria-label="How to play" onClick={dialogs.rules}>
          ?
        </button>
      </DeskTop>

      <div className={styles.stage} inert={panel !== null}>
        <LeakNotice game={game} />
        {mySeat !== null ? (
          <section aria-labelledby="clues-title">
            <h1 id="clues-title" className="visually-hidden">
              Your clues
            </h1>
            <p className={styles.sub}>
              Only you can see these. One of the twelve clues at this table is false.
              {mole ? " One detective is the mole and knows the case." : " The first correct accusation wins."}
            </p>
            <MyCardsView cards={cards} error={error} owner={owner} carousel />
          </section>
        ) : (
          <section className={styles.watching}>
            <h1>Watching this table</h1>
            <p className={styles.sub}>Only its three players see their cards.</p>
          </section>
        )}
      </div>

      {/* the case folder peeks up from the bottom edge; it opens the theory */}
      <button
        type="button"
        className={styles.folder}
        inert={panel !== null}
        onClick={(e) => open("theory", e.currentTarget)}
        aria-label={`Your theory. ${roundNote}`}
      >
        <Image src="/assets/item-case-folder.png" alt="" width={200} height={200} />
        <span aria-hidden="true">
          <small>{roundNote}</small>
          Your theory
        </span>
      </button>
      {/* the chat waits in the corner as a speech bubble; it bounces its dots while something unread waits */}
      <button
        type="button"
        className={`${styles.bubble} ${unread > 0 ? styles.fresh : ""}`}
        inert={panel !== null}
        onClick={(e) => open("chat", e.currentTarget)}
        aria-label={unread > 0 ? `Table chat, ${unread} unread` : "Table chat"}
      >
        {unread > 0 ? (
          <span className={styles.badge} aria-hidden="true">
            {unread > 99 ? "99+" : unread}
          </span>
        ) : null}
        <span className={styles.typing} aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <span className={styles.wide} aria-hidden="true">
          Chat
        </span>
      </button>

      <div className={`${styles.scrim} ${panel !== null ? styles.on : ""}`} onClick={close} aria-hidden="true" />
      <aside
        className={`${styles.drawer} ${panel === "chat" ? styles.on : ""}`}
        aria-label="Table chat"
        inert={panel !== "chat"}
      >
        <ChatPanel
          tableId={game.table.tableId}
          seats={game.table.seats}
          narration={narration}
          shown={panel === "chat"}
          onTotal={setTotal}
          onFold={close}
        />
      </aside>
      <aside
        className={`${styles.sheet} ${panel === "theory" ? styles.on : ""}`}
        aria-label="Your theory"
        inert={panel !== "theory"}
      >
        <span className={styles.grab} aria-hidden="true" />
        <button
          type="button"
          ref={sheetClose}
          className={styles.sheetClose}
          aria-label="Close your theory"
          onClick={close}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M3 3l10 10M13 3L3 13" />
          </svg>
        </button>
        {mole ? (
          <RoundPanel key={owner ?? ""} game={game} mySeat={mySeat} now={now} clues={cards?.clues} />
        ) : (
          <AccusationPanel key={owner ?? ""} game={game} mySeat={mySeat} now={now} clues={cards?.clues} />
        )}
      </aside>
    </div>
  );
}
