"use client";

// My cards, decrypted once per game on this device and kept in memory only (spec 003 req. 5, 8, 15).
import Image from "next/image";
import { useEffect, useState } from "react";

import { useServices, useSession } from "@/app/providers";
import { explainError } from "@/chain/errors";
import type { MyCards as Cards } from "@/chain/types";

import cardStyles from "./cards.module.css";
import { ClueCard, type ClueMark } from "./ClueCard";
import styles from "./game.module.css";
import { loadPrivateImages } from "./private-images";
import { RoleCard } from "./RoleCard";
import { Spinner } from "./ui/Spinner";

/**
 * Cards belong to one contract, game and wallet: after logout or a change of wallet they are hidden at once and a
 * late answer for the previous wallet is dropped.
 */
export function useMyCards(gameId: bigint, enabled: boolean) {
  const { adapter } = useServices();
  const me = useSession().address;
  const owner = enabled && me !== undefined ? `${adapter.contractAddress}:${gameId}:${me.toLowerCase()}` : null;
  const [result, setResult] = useState<{ owner: string; cards: Cards | null; error: string | null } | null>(null);
  useEffect(() => {
    if (owner === null) return;
    let live = true;
    // The fixed download of every card picture starts before anything is decrypted.
    if (typeof URL.createObjectURL === "function") void loadPrivateImages();
    adapter
      .decryptMyCards(gameId)
      .then((c) => live && setResult({ owner, cards: c, error: null }))
      .catch((e: unknown) => live && setResult({ owner, cards: null, error: explainError(e) }));
    return () => {
      live = false;
      setResult(null); // decrypted values do not outlive their owner
    };
  }, [adapter, gameId, owner]);
  const mine = result !== null && result.owner === owner ? result : null;
  return { cards: mine?.cards ?? null, error: mine?.error ?? null, owner };
}

type Memory = { open: number[]; marks: Record<number, ClueMark> };
const EMPTY: Memory = { open: [], marks: {} };

/**
 * Which cards I have unsealed and how I marked them, for one owner (contract, game, wallet), kept in this tab only.
 * Marks are notes to myself: they are never sent anywhere.
 */
function useCardMemory(owner: string | null | undefined) {
  const key = owner ? `detectives.cards.v1.${owner}` : null;
  const [state, setState] = useState<{ key: string | null; memory: Memory }>({ key: null, memory: EMPTY });
  let memory = state.memory;
  if (state.key !== key) {
    memory = EMPTY;
    try {
      const raw = key === null ? null : sessionStorage.getItem(key);
      if (raw) memory = { ...EMPTY, ...(JSON.parse(raw) as Partial<Memory>) };
    } catch {
      /* storage unavailable or unreadable: start sealed */
    }
    setState({ key, memory });
  }
  const update = (next: Memory) => {
    setState({ key, memory: next });
    try {
      if (key !== null) sessionStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* kept for this page only */
    }
  };
  return { memory, update };
}

export function MyCardsView({
  cards,
  error,
  falseSlot,
  owner,
}: {
  cards: Cards | null;
  error: string | null;
  falseSlot?: number | null;
  /** The cards' owner key (useMyCards); without it the cards are simply shown open. */
  owner?: string | null;
}) {
  const { memory, update } = useCardMemory(owner);
  const revealed = falseSlot != null;
  const sealing = owner != null && !revealed;
  if (error !== null)
    return (
      <p role="alert" className="accent-text">
        {error}
      </p>
    );
  if (cards === null)
    return (
      <div className={styles.cards}>
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={styles.cardBack}>
            {/* the same back for every card and every player: no secret picks it */}
            <Image src="/assets/card-back.png" alt="" width={120} height={120} className={styles.cardBackImage} />
            {i === 0 ? <Spinner label="Decrypting your clues on this device…" /> : null}
          </div>
        ))}
      </div>
    );
  const sealed = sealing ? cards.clues.filter((c) => !memory.open.includes(c.slot)) : [];
  return (
    <div className="stack">
      {cards.roleCard !== null ? <RoleCard card={cards.roleCard} /> : null}
      <div className={cardStyles.deck}>
        <div className={cardStyles.grid}>
          {cards.clues.map((c, i) => (
            <ClueCard
              key={c.slot}
              clue={c}
              index={i}
              truth={falseSlot == null ? null : c.slot !== falseSlot}
              open={!sealing || memory.open.includes(c.slot)}
              onOpen={() => update({ ...memory, open: [...memory.open, c.slot] })}
              mark={sealing ? (memory.marks[c.slot] ?? null) : null}
              onMark={
                sealing
                  ? (m) => {
                      const marks = { ...memory.marks };
                      if (m === null) delete marks[c.slot];
                      else marks[c.slot] = m;
                      update({ ...memory, marks });
                    }
                  : undefined
              }
            />
          ))}
        </div>
        {sealing ? (
          <div className={cardStyles.foot}>
            <span>Marks stay on this device. Nobody else sees them.</span>
            {sealed.length > 0 ? (
              <button type="button" onClick={() => update({ ...memory, open: cards.clues.map((c) => c.slot) })}>
                Unseal all
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
