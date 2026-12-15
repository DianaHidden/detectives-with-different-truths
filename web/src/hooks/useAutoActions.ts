"use client";

// Every player's site acts alone when an action is due (research R6). Duplicates by other sites are harmless.
import { useEffect, useRef } from "react";
import type { Address } from "viem";

import { useServices } from "@/app/providers";
import type { GameAdapter, GameView } from "@/chain/types";
import { actionDeadline, dueAction, fallbackWait, isLeader, isRace, type AutoAction } from "@/game/auto-actions";
import { sameAddress } from "@/game/names";

function perform(adapter: GameAdapter, id: bigint, a: AutoAction, from: Address): Promise<void> {
  switch (a.kind) {
    case "close":
      return adapter.closeRound(id, a.id, from);
    case "prove":
      return adapter.proveRound(id, a.id, from);
    case "annul":
      return adapter.annulRound(id, a.id, from);
    case "resolve":
      return adapter.resolveAccusation(id, a.id, from);
    case "cancel":
      return adapter.cancelAccusation(id, a.id, from);
    case "finalize":
      return adapter.finalize(id, from);
    case "reveal":
      return adapter.reveal(id, from);
    case "settle":
      return adapter.settleLeak(id, from);
  }
}

/**
 * Sends the due automatic action. The creator's site goes first; every other site waits `fallbackMs` after the
 * action became due (in case the creator is away), bounded by the time left in a proof grace. Each site checks the
 * chain again right before sending, so players are not asked to approve transactions that would only lose a race.
 * One attempt at a time; a change of wallet cancels a scheduled attempt.
 */
export function useAutoActions(
  game: GameView,
  me: Address | undefined,
  now: number,
  maxDelayMs = 3000,
  fallbackMs = 0,
) {
  const { adapter } = useServices();
  const attempted = useRef<{ key: string; at: number } | null>(null);
  const firstSeen = useRef<{ key: string; at: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const running = useRef(false);
  const currentMe = useRef(me);
  const view = { ...game, now };
  const action = dueAction(view, me);
  const key = action?.key ?? null;
  const tableId = game.table.tableId;
  const leader = isLeader(game, me);

  useEffect(() => {
    currentMe.current = me;
    return () => {
      // another wallet (or leaving the page): a scheduled attempt of the previous one must not run
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = null;
    };
  }, [me]);

  useEffect(() => {
    if (action === null || timer.current !== null || running.current) return; // one attempt at a time
    if (firstSeen.current?.key !== action.key) firstSeen.current = { key: action.key, at: Date.now() };
    const last = attempted.current;
    if (last !== null && last.key === action.key && Date.now() - last.at < 8000) return; // retry a key later
    const deadline = actionDeadline(view, action);
    const wait = fallbackWait({ leader, fallbackMs, dueForMs: Date.now() - firstSeen.current.at, deadline, now });
    const jitter = Math.floor(Math.random() * (deadline !== null && wait === 0 && !leader ? 500 : maxDelayMs));
    timer.current = setTimeout(() => {
      timer.current = null;
      if (!sameAddress(currentMe.current, me)) return;
      running.current = true;
      void (async () => {
        try {
          const fresh = await adapter.getGame(tableId).catch(() => null);
          const still = fresh === null ? null : dueAction(fresh, me);
          if (still?.key !== action.key || !sameAddress(currentMe.current, me)) return; // done, or wallet changed
          await perform(adapter, tableId, action, me!).catch((e: unknown) => {
            if (!isRace(e)) console.warn(`automatic ${action.kind} failed`);
          });
        } finally {
          running.current = false;
          attempted.current = { key: action.key, at: Date.now() };
        }
      })();
    }, wait + jitter);
  }, [key, now, me]); // eslint-disable-line react-hooks/exhaustive-deps
}
