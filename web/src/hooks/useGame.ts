"use client";

import { useCallback, useEffect, useState } from "react";

import { useServices } from "@/app/providers";
import type { GameView } from "@/chain/types";

/** Polls the table (research R7) and refreshes on adapter notifications. `undefined` while loading. */
export function useGame(tableId: bigint, intervalMs = 1500) {
  const { adapter, kind } = useServices();
  const every = kind === "sepolia" ? Math.max(intervalMs, 4000) : intervalMs;
  const [game, setGame] = useState<GameView | null | undefined>(undefined);
  const [error, setError] = useState(false);
  const refresh = useCallback(async () => {
    setGame(await adapter.getGame(tableId));
  }, [adapter, tableId]);
  useEffect(() => {
    let live = true;
    const load = () =>
      adapter
        .getGame(tableId)
        .then((g) => {
          if (!live) return;
          setGame(g);
          setError(false);
        })
        .catch(() => live && setError(true));
    load();
    const t = setInterval(load, every);
    const off = adapter.subscribe(tableId, load);
    return () => {
      live = false;
      clearInterval(t);
      off();
    };
  }, [adapter, tableId, every]);
  return { game, refresh, error };
}
