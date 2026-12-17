"use client";

// Waiting room (spec 003 req. 11, 13, 14): seats, the creator's invite links and reissue, leave, and automatic
// drawCase/sealClues once full, after a delegation recheck between all three seats.
import Image from "next/image";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { Address } from "viem";

import { useServices, useSession } from "@/app/providers";
import { ContractError, explainError } from "@/chain/errors";
import type { Delegation, GameView } from "@/chain/types";
import { GameState, Mode } from "@/game/constants";
import { inviteLink, newInviteKey } from "@/game/invite";
import { recallInvite, rememberInvite } from "@/game/invite-memory";
import { sameAddress, seatImage, seatName } from "@/game/names";
import { useTx, type TxState } from "@/hooks/useTx";

import { DealTable, type DealPhase } from "./DealTable";
import { DelegationNotice } from "./DelegationNotice";
import { useDialogs } from "./site/dialogs";
import styles from "./waiting.module.css";
import { TxStatus } from "./ui/TxStatus";

export function WaitingRoom({
  game,
  autoDelayMs,
  fallbackMs = 40_000,
  recheckMs = 15_000,
  jitterMs = 1500,
  dealt = false,
  onDealt,
}: {
  game: GameView;
  dealt?: boolean; // the game has just started here: play the cards to the seats, then call onDealt
  onDealt?: () => void;
  autoDelayMs?: number;
  fallbackMs?: number; // how long a player who is not the creator waits before dealing
  recheckMs?: number;
  jitterMs?: number;
}) {
  const { adapter, kind } = useServices();
  const session = useSession();
  const dialogs = useDialogs();
  const me = session.address;
  const tx = useTx();
  const seats = game.table.seats;
  const amSeated = seats.some((s) => sameAddress(s, me));
  const isCreator = sameAddress(game.table.creator, me);
  const full = seats.every((s) => s !== null);
  const [delegations, setDelegations] = useState<Delegation[] | null>(null);
  const seatKey = seats.join(",");
  const [recheck, setRecheck] = useState(0);
  const [dealTick, setDealTick] = useState(0);
  const stepSince = useRef<{ step: string; at: number; jitter: number } | null>(null);
  // A deal attempt belongs to one table, step and wallet; the periodic recheck never cancels it, a change of any
  // of these does.
  // Compared by identity: a new object whenever table, step or wallet change, also for a logout and a new login of
  // the same wallet (me goes to undefined and back).
  const tableId = game.table.tableId;
  const state = game.state;
  const dealKey = useMemo(() => ({ tableId, state, me }), [tableId, state, me]);
  const liveDeal = useRef<object | null>(null);
  const dealing = useRef<object | null>(null); // the attempt still running
  // The status of the current attempt only: an older attempt's label never lingers.
  const [deal, setDeal] = useState<TxState & { key: object | null }>({ busy: null, error: null, key: null });
  // Once the player confirmed "Leave table", no automatic deal may run or start.
  const leaving = useRef(false);
  useEffect(() => {
    liveDeal.current = dealKey;
    return () => {
      liveDeal.current = null;
    };
  }, [dealKey]);

  // Delegation recheck between all three seats before dealing (spec 003 req. 13).
  useEffect(() => {
    if (!full || !amSeated || dealt) return;
    let live = true;
    const players = seats as readonly Address[];
    Promise.all(
      players.map((p) =>
        adapter.delegations(
          p,
          players.filter((q) => q !== p),
        ),
      ),
    )
      .then((all) => {
        if (!live) return;
        const unique = new Map(all.flat().map((d) => [`${d.delegator}-${d.delegate}`, d]));
        setDelegations([...unique.values()]);
      })
      .catch(() => {
        if (live) setTimeout(() => live && setRecheck((n) => n + 1), 5000); // a passing RPC error: look again
      });
    return () => {
      live = false;
    };
  }, [adapter, full, amSeated, seatKey, game.state, recheck]); // eslint-disable-line react-hooks/exhaustive-deps

  const blocked = delegations === null || delegations.some((d) => d.active);
  const step = game.state === GameState.Drawing ? "draw" : game.state === GameState.CaseDrawn ? "seal" : null;
  // What the table shows of the deal: public state only. A delegation still active holds the deck still.
  const phase: DealPhase = dealt
    ? "done"
    : delegations !== null && delegations.some((d) => d.active)
      ? "wait"
      : step === "seal"
        ? "seal"
        : "draw";
  const portraits = useRef<(HTMLElement | null)[]>([]);
  const [landed, setLanded] = useState([0, 0, 0]); // cards that reached each seat

  // While dealing waits, look again regularly: a delegation may be revoked in another tab, and a deal attempt may
  // have failed on a passing RPC error.
  useEffect(() => {
    if (!full || !amSeated || step === null) return;
    const t = setInterval(() => {
      if (blocked) setRecheck((n) => n + 1);
      else setDealTick((n) => n + 1);
    }, recheckMs);
    return () => clearInterval(t);
  }, [full, amSeated, step, blocked, recheckMs]);

  // The creator's site deals; the others only if it has not after a while (research R6), each checking the chain
  // again right before sending, so nobody approves a transaction that would only lose a race.
  useEffect(() => {
    if (dealt || !amSeated || step === null || blocked || leaving.current) return; // dealt: the game has started
    // The fallback counts from when this step was first seen, so the periodic recheck never pushes it further
    //.
    // The random spread is chosen once per step too, so it is not drawn again on every recheck.
    if (stepSince.current?.step !== step)
      stepSince.current = { step, at: Date.now(), jitter: Math.floor(Math.random() * jitterMs) };
    const fallback = kind === "stub" || isCreator ? 0 : fallbackMs;
    const delay = autoDelayMs ?? Math.max(0, fallback + stepSince.current.jitter - (Date.now() - stepSince.current.at));
    if (dealing.current === dealKey) return; // an attempt for this key is still running
    const from = me; // the wallet this attempt is for: the adapter sends from no other
    const key = dealKey;
    // Each attempt has its own status and lock, for its whole run (reading and sending): a deal transaction still
    // waiting for its receipt never blocks the next step.
    const t = setTimeout(async () => {
      dealing.current = key;
      const mine = () => liveDeal.current === key && !leaving.current;
      try {
        const fresh = await adapter.getGame(game.table.tableId).catch(() => null);
        const want = step === "draw" ? GameState.Drawing : GameState.CaseDrawn;
        if (!mine() || fresh === null || fresh.state !== want) return; // cancelled, or already done
        setDeal({ key, busy: step === "draw" ? "Drawing the secret case…" : "Sealing everyone's clues…", error: null });
        await (step === "draw"
          ? adapter.drawCase(game.table.tableId, from)
          : adapter.sealClues(game.table.tableId, from));
        if (mine()) setDeal({ key, busy: null, error: null });
      } catch (e) {
        const race =
          (e instanceof ContractError && (e.errorName === "WrongState" || e.errorName === "WalletChanged")) ||
          (e instanceof Error && e.message === "WrongState"); // someone else was faster
        if (mine()) setDeal({ key, busy: null, error: race ? null : explainError(e) });
      } finally {
        if (dealing.current === key) dealing.current = null; // an older attempt never clears a newer one
      }
    }, delay);
    return () => clearTimeout(t);
  }, [amSeated, step, blocked, autoDelayMs, adapter, game.table.tableId, isCreator, kind, dealTick, me]); // eslint-disable-line react-hooks/exhaustive-deps

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const [, force] = useState(0);
  const links = ([1, 2] as const).map((seat) => {
    const key = recallInvite(game.table.tableId, seat);
    return { seat, link: key === null ? null : inviteLink(origin, game.table.tableId, seat, key) };
  });

  const mySeat = seats.findIndex((s) => sameAddress(s, me));
  const open = seats.filter((s) => s === null).length;
  const mole = game.table.mode === Mode.Mole;
  const [copied, setCopied] = useState<number | null>(null);
  const [manual, setManual] = useState<number | null>(null); // the seat whose link could not be copied
  const leaveDialog = useRef<HTMLDialogElement>(null);
  const title = full ? "Everyone is here" : open === 2 ? "Waiting for two detectives" : "Waiting for one detective";
  const lead = full
    ? blocked && delegations !== null && !dealt
      ? "One thing to sort out before the cards are dealt."
      : "Dealing the cards. This takes a few seconds."
    : isCreator
      ? "Send each friend their own link. The cards are dealt the moment all three of you are seated."
      : "The host is inviting the last detective. The cards are dealt the moment all three of you are seated.";

  // This page stands on its own, like the landing's hero: no navigation island (owner, 2026-12-15).
  useEffect(() => {
    document.documentElement.classList.add("no-site-nav");
    return () => document.documentElement.classList.remove("no-site-nav");
  }, []);

  // A leave confirmation belongs to the wallet that opened it.
  const leaveAsked = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (leaveDialog.current?.open && leaveAsked.current !== me?.toLowerCase()) leaveDialog.current.close();
  }, [me]);

  // once the game has started nobody can leave here: a confirmation still open closes
  useEffect(() => {
    if (dealt) leaveDialog.current?.close();
  }, [dealt]);

  const leave = () => {
    leaveDialog.current?.close();
    if (dealt) return;
    const asked = leaveAsked.current;
    if (me === undefined || asked !== me.toLowerCase()) return;
    leaving.current = true; // stops any automatic deal before it sends; a failed leave lets dealing resume
    void tx
      .run("Leaving the table…", () => adapter.abandonTable(game.table.tableId, asked as Address))
      .finally(() => (leaving.current = false));
  };

  return (
    <div className={styles.page}>
      <section className={styles.hero}>
        <span className={styles.pill}>
          <b>{mole ? "Mole" : "Competition"}</b>
          {game.table.timerSeconds / 60} min{mole ? ` · ${game.table.maxAccusations} accusations` : ""}
        </span>
        <h1 className={styles.title}>{title}</h1>
        <p className={styles.lead}>{lead}</p>
        {session.status === "anonymous" ? (
          // This page has no navigation island, so the way in is here.
          <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={() => dialogs.login("invite")}>
            Log in
          </button>
        ) : null}
        <ul className={styles.ring} aria-label="Seats">
          {seats.map((addr, i) => {
            const mine = i === mySeat;
            // The viewer sits in the middle; the other two keep their seat order around them.
            const order = mine ? 2 : mySeat < 0 ? i + 1 : [0, 1, 2].filter((x) => x !== mySeat).indexOf(i) * 2 + 1;
            return (
              <li
                key={i}
                className={`${styles.chair} ${mine || (mySeat < 0 && i === 1) ? styles.center : ""}`}
                style={{ "--order": order } as CSSProperties}
              >
                {addr !== null ? (
                  <span className={styles.seatPicture}>
                    <span
                      ref={(el) => {
                        portraits.current[i] = el;
                      }}
                      className={`${styles.portrait} ${i === 1 ? styles.seat1 : i === 2 ? styles.seat2 : ""}`}
                    >
                      <Image src={`/assets/${seatImage(i)}`} alt={seatName(i)} width={88} height={117} />
                    </span>
                    {landed[i] > 0 ? (
                      <span key={landed[i]} className={styles.count} aria-hidden="true">
                        {landed[i]}
                      </span>
                    ) : null}
                  </span>
                ) : (
                  <span className={styles.hole}>
                    <Image src="/assets/item-question.png" alt="" width={38} height={38} />
                  </span>
                )}
                <span>
                  {addr !== null ? seatName(i) : `Seat ${i + 1}`}
                  <small className={addr !== null && (!mine || landed[i] === 4) ? styles.seated : undefined}>
                    {landed[i] === 4
                      ? mine
                        ? "You · 4 clues"
                        : "4 clues"
                      : mine
                        ? `You · Seat ${i + 1}`
                        : addr !== null
                          ? "Seated"
                          : "Not here yet"}
                  </small>
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      <section className={styles.floor}>
        <div className={styles.notch}>{full ? "All three seated" : `${open} of 3 seats open`}</div>
        <div className={styles.window}>
          {game.state === GameState.None ? (
            links.map(({ seat, link }) => (
              <div key={seat} className={styles.invite}>
                <span className={`${styles.portrait} ${styles.small} ${seat === 1 ? styles.seat1 : styles.seat2}`}>
                  <Image src={`/assets/${seatImage(seat)}`} alt="" width={44} height={59} />
                </span>
                <div className={styles.who}>
                  Invitation for {seatName(seat)}
                  <small className={seats[seat] !== null ? styles.seated : undefined}>
                    {seats[seat] !== null
                      ? `${seatName(seat)} has joined`
                      : isCreator
                        ? `Seat ${seat + 1} · link works once`
                        : `Seat ${seat + 1} · the host sends this link`}
                  </small>
                </div>
                {isCreator && seats[seat] === null ? (
                  <div className={styles.act}>
                    {link !== null ? (
                      <>
                        <input
                          className={manual === seat ? styles.linkField : "visually-hidden"}
                          readOnly
                          tabIndex={manual === seat ? 0 : -1}
                          value={link}
                          onFocus={(e) => e.target.select()}
                          aria-label={`Invite link for seat ${seat + 1}`}
                        />
                        <button
                          type="button"
                          className={`${styles.btn} ${styles.primary}`}
                          disabled={tx.state.busy !== null /* a link being replaced must not be copied */}
                          onClick={async () => {
                            // "Copied" only when it really was; otherwise show the link to copy by hand
                            //.
                            try {
                              if (!navigator.clipboard) throw new Error("no clipboard");
                              const keyAtClick = recallInvite(game.table.tableId, seat);
                              await navigator.clipboard.writeText(link);
                              // a link replaced meanwhile is not "Copied": the friend would get a dead one
                              if (recallInvite(game.table.tableId, seat) !== keyAtClick) return;
                              setManual((m) => (m === seat ? null : m));
                              setCopied(seat);
                              setTimeout(() => setCopied((c) => (c === seat ? null : c)), 1600);
                            } catch {
                              setManual(seat);
                            }
                          }}
                        >
                          <svg
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                          >
                            <rect x="9" y="9" width="11" height="11" rx="2.5" />
                            <path d="M5 15V6.5A2.5 2.5 0 0 1 7.5 4H15" />
                          </svg>
                          <span aria-live="polite">{copied === seat ? "Copied" : "Copy link"}</span>
                        </button>
                      </>
                    ) : null}
                    {manual === seat ? (
                      <p role="alert" className={styles.manual}>
                        Copying didn&apos;t work. Select the link and copy it by hand.
                      </p>
                    ) : null}
                    <button
                      type="button"
                      className={link === null ? `${styles.btn} ${styles.primary}` : styles.flat}
                      disabled={tx.state.busy !== null}
                      aria-label={`New link for seat ${seat + 1}`}
                      onClick={() =>
                        tx.run("Making a new link…", async () => {
                          const k = newInviteKey();
                          await adapter.reissueInvite(game.table.tableId, seat, k.signer);
                          rememberInvite(game.table.tableId, seat, k.key);
                          setCopied(null);
                          setManual(null);
                          force((n) => n + 1);
                        })
                      }
                    >
                      {link === null ? "Make a link" : "New link"}
                    </button>
                  </div>
                ) : null}
              </div>
            ))
          ) : (
            <DealTable
              phase={phase}
              seated={amSeated}
              mole={mole}
              portraits={portraits}
              onLand={(seat) => setLanded((n) => n.map((k, j) => (j === seat ? Math.min(4, k + 1) : k)))}
              onDealt={() => onDealt?.()}
            />
          )}

          <div className={styles.notice}>
            {full && delegations !== null && !dealt ? (
              <DelegationNotice
                delegations={delegations}
                me={me}
                onRevoked={() => {
                  setDelegations(null);
                  setRecheck((n) => n + 1);
                }}
              />
            ) : null}
            <TxStatus state={tx.state} />
            {/* the table above tells the deal for everyone; here only a failed attempt is shown */}
            {deal.key === dealKey && deal.error !== null ? (
              <TxStatus state={{ busy: null, error: deal.error }} />
            ) : null}
          </div>

          <div className={styles.bar}>
            <span>
              {isCreator && game.state === GameState.None
                ? "Links are shown during this visit only. Keep each one private."
                : "Keep this page open. The game starts by itself."}
            </span>
            {amSeated && (game.state === GameState.None || step !== null) ? (
              <button
                type="button"
                className={styles.flat}
                disabled={tx.state.busy !== null}
                onClick={() => {
                  leaveAsked.current = me?.toLowerCase();
                  leaveDialog.current?.showModal();
                }}
              >
                Leave table
              </button>
            ) : null}
          </div>
        </div>
      </section>

      <dialog ref={leaveDialog} className={styles.dialog} aria-labelledby="leave-title">
        <h2 id="leave-title">Leave this table?</h2>
        <p>The table closes for everyone and the invitation links stop working. Nothing is revealed.</p>
        <div className={styles.dialogRow}>
          <button
            type="button"
            className={`${styles.btn} ${styles.primary}`}
            onClick={() => leaveDialog.current?.close()}
          >
            Stay at the table
          </button>
          <button type="button" className={styles.btn} onClick={leave}>
            Yes, leave
          </button>
        </div>
      </dialog>
    </div>
  );
}
