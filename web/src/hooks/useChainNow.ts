"use client";

import { useEffect, useState } from "react";

/** Chain time that keeps ticking between polls: the last observed chain time plus local elapsed seconds. */
export function useChainNow(observedNow: number): number {
  const [now, setNow] = useState(observedNow);
  useEffect(() => {
    const base = observedNow;
    const start = Date.now();
    const update = () => setNow(base + Math.floor((Date.now() - start) / 1000));
    const t = setInterval(update, 500);
    return () => clearInterval(t);
  }, [observedNow]);
  return Math.max(now, observedNow);
}
