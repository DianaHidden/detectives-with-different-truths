"use client";

import { useCallback, useRef, useState } from "react";

import { explainError } from "@/chain/errors";

export interface TxState {
  busy: string | null; // what is happening, in plain words
  error: string | null;
}

/** Runs one on-chain action at a time with a waiting label and a plain-words error. */
export function useTx() {
  const [state, setState] = useState<TxState>({ busy: null, error: null });
  const running = useRef(false);
  const run = useCallback(async <T>(label: string, fn: () => Promise<T>): Promise<T | undefined> => {
    if (running.current) return undefined;
    running.current = true;
    setState({ busy: label, error: null });
    try {
      const result = await fn();
      setState({ busy: null, error: null });
      return result;
    } catch (e) {
      setState({ busy: null, error: explainError(e) });
      return undefined;
    } finally {
      running.current = false;
    }
  }, []);
  return { state, run, clear: () => setState({ busy: null, error: null }) };
}
