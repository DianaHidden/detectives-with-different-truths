"use client";

// Table chat (spec 003 req. 20; data-model.md messages.body): seated players only, plain text, never encrypted.
import Image from "next/image";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Address } from "viem";

import { useServices, useSession } from "@/app/providers";
import {
  ChatRefused,
  ChatSignInFailed,
  MAX_MESSAGE_LENGTH,
  validateMessage,
  type ChatMessage,
  type ChatRoom,
} from "@/chat/types";
import type { NarratorLine } from "@/game/narrator";
import { nameAtTable, sameAddress, seatImage } from "@/game/names";

import styles from "./chat.module.css";

export const CHAT_NOTICE = "Chat is not encrypted. Do not share anything secret.";

type ChatPanelProps = {
  tableId: bigint;
  seats?: readonly (Address | null)[];
  /** The narrator's lines (public game events), shown among the messages on this device only. */
  narration?: readonly NarratorLine[];
  /** Fold the chat away; when given, a fold button is shown in the header. */
  onFold?: () => void;
  /** How many entries (messages and narrator lines) the chat has ever held, for an unread count while folded. */
  onTotal?: (total: number) => void;
  /** False while the chat is folded away (it stays mounted). */
  shown?: boolean;
};

/** A new panel, with no state of the previous one, for every table and wallet (logout clears it at once). */
export function ChatPanel(props: ChatPanelProps) {
  const me = useSession().address;
  return <TableChat key={`${props.tableId}:${me?.toLowerCase() ?? ""}`} {...props} me={me} />;
}

type Entry =
  | { kind: "message"; id: string; at: number; message: ChatMessage }
  | { kind: "narrator"; id: string; at: number; text: string };

function TableChat({
  tableId,
  seats = [],
  narration = [],
  onFold,
  onTotal,
  shown = true,
  me,
}: ChatPanelProps & { me: Address | undefined }) {
  const { chat } = useServices();
  const [room, setRoom] = useState<ChatRoom | null>(null);
  const [refused, setRefused] = useState(false);
  const [signInFailed, setSignInFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [fresh, setFresh] = useState(false); // something new arrived while reading older messages
  const list = useRef<HTMLOListElement>(null);
  const atEnd = useRef(true);

  useEffect(() => {
    if (me === undefined) return;
    let live = true;
    let joined: ChatRoom | null = null;
    let off = () => {};
    chat
      .join(tableId, me)
      .then(async (r) => {
        joined = r;
        if (!live) return r.leave();
        const history = await r.history();
        if (!live) return;
        setMessages(history);
        off = r.onMessage((m) => setMessages((all) => (all.some((x) => x.id === m.id) ? all : [...all, m])));
        setRoom(r);
      })
      .catch((e: unknown) => {
        if (!live) return;
        if (e instanceof ChatRefused) setRefused(true);
        else if (e instanceof ChatSignInFailed || e instanceof Error) setSignInFailed(true);
      });
    return () => {
      live = false;
      off();
      joined?.leave();
    };
  }, [chat, tableId, me, attempt]);

  // A narrator line that appears while I watch goes to the end of the talk, after what was written meanwhile: the
  // chain does not say when a result arrived. Lines that were already there on arrival keep their chain time.
  const [placed, setPlaced] = useState<ReadonlyMap<string, number>>(new Map());
  const settled = useRef(false);
  /* eslint-disable react-hooks/set-state-in-effect -- placing lines that arrive from outside */
  useEffect(() => {
    const fresh = narration.filter((n) => !placed.has(n.id));
    if (fresh.length === 0) return;
    const next = new Map(placed);
    let last = Math.max(0, ...messages.map((m) => m.createdAt), ...next.values());
    for (const n of fresh) {
      const at = settled.current ? Math.max(n.at, last + 1) : n.at;
      next.set(n.id, at);
      last = Math.max(last, at);
    }
    setPlaced(next);
  }, [narration, messages, placed]);
  useEffect(() => {
    if (room !== null) settled.current = true; // the history is in: from now on, new lines are news
  }, [room]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const entries = useMemo<Entry[]>(
    () =>
      [
        ...messages.map((m): Entry => ({ kind: "message", id: m.id, at: m.createdAt, message: m })),
        ...narration.map((n): Entry => ({ kind: "narrator", id: n.id, at: placed.get(n.id) ?? n.at, text: n.text })),
      ].sort((a, b) => a.at - b.at),
    [messages, narration, placed],
  );
  // Everything that ever appeared counts once: a narrator line that replaces another ("being checked" by the result)
  // is news too.
  const ids = entries.map((e) => e.id).join("|");

  // Follow new entries only while the end of the history is in view; otherwise offer "New message".

  const ever = useRef(new Set<string>());
  useEffect(() => {
    const before = ever.current.size;
    for (const e of entries) ever.current.add(e.id);
    onTotal?.(ever.current.size);
    const el = list.current;
    if (el === null || ever.current.size === before) return;
    if (atEnd.current) el.scrollTop = el.scrollHeight;
    else setFresh(true);
  }, [ids]); // eslint-disable-line react-hooks/exhaustive-deps

  // Unfolded again: a hidden list could not scroll, so catch up now; on a phone the chat covers the desk, so focus
  // moves into it.
  const foldButton = useRef<HTMLButtonElement>(null);
  const wasShown = useRef(shown);
  useEffect(() => {
    if (shown && !wasShown.current) {
      const el = list.current;
      if (el !== null && atEnd.current) el.scrollTop = el.scrollHeight;
      foldButton.current?.focus({ preventScroll: true }); // the chat opens over the desk: the keyboard goes with it
    }
    wasShown.current = shown;
  }, [shown]);

  const toEnd = () => {
    const el = list.current;
    if (el !== null) el.scrollTop = el.scrollHeight;
    atEnd.current = true;
    setFresh(false);
  };

  const send = async () => {
    const p = validateMessage(draft);
    setProblem(p);
    if (p !== null || room === null) return;
    await room.send(draft);
    setDraft("");
    toEnd();
  };

  const seatOf = (a: Address) => seats.findIndex((s) => sameAddress(s, a));

  return (
    <section aria-labelledby="chat-title" className={styles.chat}>
      <header className={styles.head}>
        <h2 id="chat-title">Table chat</h2>
        {onFold ? (
          <button type="button" ref={foldButton} className={styles.fold} aria-label="Fold chat" onClick={onFold}>
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <path d="M5 10h10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </button>
        ) : null}
      </header>
      {refused ? (
        <>
          <p className={styles.notice}>{CHAT_NOTICE}</p>
          <p>Only the three players at this table can read and write its chat.</p>
        </>
      ) : signInFailed && room === null ? (
        <>
          <p className={styles.notice}>{CHAT_NOTICE}</p>
          <p>
            Could not sign you in to the chat.{" "}
            <button
              type="button"
              className={styles.retry}
              onClick={() => {
                setSignInFailed(false);
                setAttempt((n) => n + 1);
              }}
            >
              Try again
            </button>
          </p>
        </>
      ) : (
        <>
          <div className={styles.scroll}>
            <ol
              className={styles.messages}
              ref={list}
              aria-live="polite"
              onScroll={(e) => {
                const el = e.currentTarget;
                atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
                if (atEnd.current) setFresh(false);
              }}
            >
              {entries.map((e) => {
                if (e.kind === "narrator")
                  return (
                    <li key={e.id} className={styles.narrator}>
                      <span className="visually-hidden">Narrator: </span>
                      {e.text}
                    </li>
                  );
                const m = e.message;
                const mine = sameAddress(m.sender, me);
                const seat = seatOf(m.sender);
                return (
                  <li key={e.id} className={`${styles.bubble} ${mine ? styles.mine : ""}`}>
                    {seat >= 0 ? (
                      <span
                        className={`${styles.portrait} ${seat === 1 ? styles.seat1 : seat === 2 ? styles.seat2 : ""}`}
                      >
                        <Image src={`/assets/${seatImage(seat)}`} alt="" width={34} height={45} />
                      </span>
                    ) : null}
                    <div>
                      <span className={styles.sender}>{mine ? "You" : nameAtTable(seats, m.sender)}</span>
                      <span className={styles.body}>{m.body}</span>
                    </div>
                  </li>
                );
              })}
            </ol>
            {fresh ? (
              <button type="button" className={styles.fresh} onClick={toEnd}>
                New message
              </button>
            ) : null}
          </div>
          <p className={styles.notice}>{CHAT_NOTICE}</p>
          <form
            className={styles.form}
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <label htmlFor="chat-input" className="visually-hidden">
              Message
            </label>
            <textarea
              id="chat-input"
              rows={1}
              placeholder="Message the table…"
              maxLength={MAX_MESSAGE_LENGTH}
              value={draft}
              disabled={room === null}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void send();
                }
              }}
            />
            <button type="submit" className={styles.send} disabled={room === null} aria-label="Send">
              <svg viewBox="0 0 20 20" aria-hidden="true">
                <path
                  d="M10 16V4m-5 5 5-5 5 5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          </form>
          {problem !== null ? <p className="accent-text">{problem}</p> : null}
        </>
      )}
    </section>
  );
}
