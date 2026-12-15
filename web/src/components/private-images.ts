"use client";

// Images on private cards (clues, role card) come from one fixed download, identical for every player and
// every deal: all twelve item pictures and both role icons, fetched before anything is decrypted. The cards
// then show local object URLs, so no request leaves the browser that depends on a decrypted value
//. A card never falls back to a network URL.
import { useEffect, useState } from "react";

import { ROOMS, SUSPECTS, TOOLS } from "@/game/constants";

export const ROLE_IMAGES = { mole: "item-wax-seal.png", honest: "item-badge.png" } as const;

export const PRIVATE_IMAGES: readonly string[] = [
  ...SUSPECTS.map((i) => i.image),
  ...TOOLS.map((i) => i.image),
  ...ROOMS.map((i) => i.image),
  ROLE_IMAGES.mole,
  ROLE_IMAGES.honest,
];

export type PrivateImages = ReadonlyMap<string, string>;

/**
 * The optimized thumbnail of one private-card picture: a fixed URL (same width and quality for every picture and
 * every player), about 177 KB for the whole set instead of 17 MB of originals.
 */
export function privateImageUrl(name: string): string {
  return `/_next/image?url=${encodeURIComponent(`/assets/${name}`)}&w=256&q=75`;
}

let pending: Promise<PrivateImages> | null = null;

/** Starts (once per page) the fixed download of every private-card image and resolves to object URLs. */
export function loadPrivateImages(fetcher: typeof fetch = fetch): Promise<PrivateImages> {
  if (pending !== null) return pending;
  pending = Promise.all(
    PRIVATE_IMAGES.map(async (name) => {
      try {
        const res = await fetcher(privateImageUrl(name), { cache: "force-cache" });
        if (!res.ok) return null;
        return [name, URL.createObjectURL(await res.blob())] as const;
      } catch {
        return null; // the card shows its text without the picture
      }
    }),
  ).then((entries) => new Map(entries.filter((e): e is readonly [string, string] => e !== null)));
  return pending;
}

/** For tests only. */
export function resetPrivateImages(): void {
  pending = null;
}

export function usePrivateImages(): PrivateImages | null {
  const [images, setImages] = useState<PrivateImages | null>(null);
  useEffect(() => {
    if (typeof URL.createObjectURL !== "function") return; // no object URLs (test DOM): text only
    let live = true;
    void loadPrivateImages().then((m) => live && setImages(m));
    return () => {
      live = false;
    };
  }, []);
  return images;
}
