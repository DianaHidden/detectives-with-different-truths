"use client";

// Join a seat through its invite link (spec 003 req. 12-13). The key is read from the fragment, removed from the
// address bar at once, kept in a ref and never rendered, stored or sent.
// The page is an invitation ("Invitation" direction, owner 2026-12-15): a sealed letter that is also the ticket.
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Hex } from "viem";

import { useServices, useSession } from "@/app/providers";
import type { Delegation, GameView } from "@/chain/types";
import { GameState } from "@/game/constants";
import { parseInviteFragment } from "@/game/invite";
import { sameAddress, seatImage, seatName } from "@/game/names";
import { useTx } from "@/hooks/useTx";

import { DelegationNotice } from "./DelegationNotice";
import styles from "./join.module.css";
import { useDialogs } from "./site/dialogs";
import { TxStatus } from "./ui/TxStatus";

export function JoinSeat({ tableId, seat, onJoined }: { tableId: bigint; seat: 1 | 2; onJoined: () => void }) {
  const { adapter } = useServices();
  const dialogs = useDialogs();
  const session = useSession();
  const keyRef = useRef<Hex | null>(null);
  const [hasKey, setHasKey] = useState<boolean | null>(null);
  const [game, setGame] = useState<GameView | null | undefined>(undefined);
  const [delegations, setDelegations] = useState<Delegation[]>([]);
  const tx = useTx();

  useEffect(() => {
    if (keyRef.current === null) keyRef.current = parseInviteFragment(window.location.hash);
    if (window.location.hash !== "") window.history.replaceState(null, "", window.location.pathname);
    setHasKey(keyRef.current !== null);
  }, []);

  const [version, setVersion] = useState(0);
  const reload = () => setVersion((v) => v + 1);

  useEffect(() => {
    let live = true;
    (async () => {
      const g = await adapter.getGame(tableId);
      let ds: Delegation[] = [];
      if (g !== null && session.address !== undefined) {
        const others = g.table.seats.filter(
          (s): s is NonNullable<typeof s> => s !== null && !sameAddress(s, session.address),
        );
        ds = await adapter.delegations(session.address, others);
      }
      if (!live) return;
      setGame(g);
      setDelegations(ds);
    })();
    return () => {
      live = false;
    };
  }, [adapter, tableId, session.address, version]);

  // The invitation stands on its own, like the waiting room: no navigation island.
  useEffect(() => {
    document.documentElement.classList.add("no-site-nav");
    return () => document.documentElement.classList.remove("no-site-nav");
  }, []);

  if (hasKey === null || game === undefined)
    return (
      <Letter eyebrow="Invitation" title="Opening your invite…">
        <p className={styles.note} role="status">
          One moment.
        </p>
      </Letter>
    );
  if (!hasKey)
    return (
      <Letter eyebrow="Invitation" title="This link is incomplete" home>
        <p className={styles.note} role="alert">
          An invite link ends with a long code after a # sign. Ask the table creator to send the whole link again.
        </p>
      </Letter>
    );
  if (game === null)
    return (
      <Letter eyebrow="Invitation" title="No such table" home>
        <p className={styles.note} role="alert">
          Check the link, or ask the table creator for a new one.
        </p>
      </Letter>
    );

  const me = seatName(seat);
  const details = <Details game={game} seat={seat} />;
  // Already at this table (maybe through another link): the letter shows the seat I really have.
  const mine = game.table.seats.findIndex((s) => sameAddress(s, session.address));
  if (mine >= 0) {
    return (
      <Letter eyebrow={`Accepted · Seat ${mine + 1}`} title="You are seated" done>
        <Details game={game} seat={mine} />
        <div className={styles.act}>
          <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={onJoined}>
            Go to the table
          </button>
        </div>
      </Letter>
    );
  }
  if (game.state !== GameState.None || game.table.seats[seat] !== null) {
    return (
      <Letter eyebrow={`Invitation · Seat ${seat + 1}`} title="This seat is taken" home>
        <p className={styles.note} role="alert">
          The table has already filled this seat or has started.
        </p>
      </Letter>
    );
  }
  const blocked = delegations.some((d) => d.active);
  const busy = tx.state.busy !== null;

  return (
    <Letter eyebrow={`Invitation · Seat ${seat + 1}`} title="You're invited to solve a case">
      {details}
      <div className={styles.act}>
        <DelegationNotice delegations={delegations} me={session.address} onRevoked={reload} />
        {session.status !== "ready" ? (
          <>
            <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={() => dialogs.login("invite")}>
              Log in to join
            </button>
            <p className={styles.small}>Log in first. This link keeps your seat.</p>
          </>
        ) : (
          <>
            <button
              type="button"
              className={`${styles.btn} ${styles.primary}`}
              disabled={blocked || busy}
              onClick={() =>
                tx.run("Taking your seat…", async () => {
                  await adapter.joinTable(tableId, seat, keyRef.current!);
                  onJoined();
                })
              }
            >
              {busy ? <span className={styles.spin} aria-hidden="true" /> : null}
              {busy ? "Taking your seat…" : `Take seat ${seat + 1}`}
            </button>
            <p className={styles.small} role="status">
              {busy ? "Confirming on Sepolia…" : `You play ${me}. The link works once, for this seat only.`}
            </p>
            {/* No navigation here, so the account that will take this one-time seat is named, with a way to change it. */}
            <p className={styles.small}>
              Signed in as{" "}
              {session.displayName ??
                (session.address ? `${session.address.slice(0, 6)}…${session.address.slice(-4)}` : "your Game Wallet")}
              .{" "}
              <button type="button" className={styles.link} disabled={busy} onClick={dialogs.account}>
                Not you?
              </button>
            </p>
          </>
        )}
        {tx.state.error !== null ? <TxStatus state={tx.state} /> : null}
      </div>
    </Letter>
  );
}

/** The letter itself: a sealed head, a perforation, then the ticket's content. */
function Letter({
  eyebrow,
  title,
  done = false,
  home = false,
  children,
}: {
  eyebrow: string;
  title: string;
  done?: boolean;
  home?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={styles.page}>
      <article className={`${styles.sheet} ${done ? styles.done : ""}`}>
        <header className={styles.top}>
          <Image className={styles.seal} src="/assets/item-wax-seal.png" alt="" width={74} height={74} priority />
          <p className={styles.eyebrow}>{eyebrow}</p>
          <h1>{title}</h1>
        </header>
        <div className={styles.perf} aria-hidden="true" />
        {children}
        {home ? (
          <div className={styles.act}>
            <Link href="/" className={styles.btn}>
              Back to home
            </Link>
          </div>
        ) : null}
      </article>
    </div>
  );
}

const FACE = ["", styles.s1, styles.s2] as const;

/** Who invited me, who I play, and what kind of game it is: public facts of the table only. */
function Details({ game, seat }: { game: GameView; seat: number }) {
  const host = game.table.seats.findIndex((s) => sameAddress(s, game.table.creator));
  const person = (i: number) => (
    <>
      <span className={`${styles.face} ${FACE[i] ?? ""}`}>
        <Image src={`/assets/${seatImage(i)}`} alt="" width={28} height={37} />
      </span>
      {seatName(i)}
    </>
  );
  return (
    <dl className={styles.rows}>
      <div>
        <dt>Host</dt>
        <dd>{host >= 0 ? person(host) : "The table creator"}</dd>
      </div>
      <div>
        <dt>You play</dt>
        <dd>{person(seat)}</dd>
      </div>
      <div>
        <dt>Mode</dt>
        <dd>{game.table.mode === 1 ? "Mole" : "Competition"}</dd>
      </div>
      <div>
        <dt>Time</dt>
        <dd>{game.table.timerSeconds / 60} minutes</dd>
      </div>
    </dl>
  );
}
