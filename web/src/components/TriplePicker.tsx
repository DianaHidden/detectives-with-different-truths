"use client";

import type { Triple } from "@/chain/types";
import { ROOMS, SUSPECTS, TOOLS, type Value } from "@/game/constants";

import styles from "./game.module.css";
import motion from "./motion.module.css";
import { usePrivateImages } from "./private-images";

export type PartialTriple = { suspect?: Value; tool?: Value; room?: Value };

export function complete(t: PartialTriple): Triple | null {
  return t.suspect === undefined || t.tool === undefined || t.room === undefined
    ? null
    : { suspect: t.suspect, tool: t.tool, room: t.room };
}

const GROUPS = [
  { key: "suspect", label: "Who", items: SUSPECTS },
  { key: "tool", label: "With what", items: TOOLS },
  { key: "room", label: "Where", items: ROOMS },
] as const;

/**
 * Suspect, tool and room as native radio groups (keyboard: Tab between groups, arrows inside). The pictures are the
 * local copies of the fixed card set: opening the editor makes no request, so the network cannot tell a player who
 * builds a theory from one who passes.
 */
export function TriplePicker({
  value,
  onChange,
  name,
  hints,
}: {
  value: PartialTriple;
  onChange: (t: PartialTriple) => void;
  name: string;
  /** A reminder per group (what my own clues say), shown beside its label. */
  hints?: readonly string[];
}) {
  const images = usePrivateImages();
  return (
    <div className={styles.picker}>
      {GROUPS.map((g, i) => (
        <fieldset key={g.key} className={styles.pickerGroup}>
          <legend>
            {g.label}
            {hints?.[i] ? <span className={styles.pickerHint}> {hints[i]}</span> : null}
          </legend>
          <div className={styles.options}>
            {g.items.map((item, v) => (
              <label key={item.name} className={styles.option}>
                <input
                  type="radio"
                  name={`${name}-${g.key}`}
                  checked={value[g.key] === v}
                  onChange={() => onChange({ ...value, [g.key]: v as Value })}
                />
                {images?.get(item.image) === undefined ? null : (
                  // eslint-disable-next-line @next/next/no-img-element -- a local object URL from the fixed set
                  <img
                    className={g.key === "room" ? motion.diorama : g.key === "suspect" ? motion.idle : undefined}
                    style={
                      g.key === "suspect" ? ({ "--idle-delay": `${v * 0.45}s` } as React.CSSProperties) : undefined
                    }
                    src={images.get(item.image)}
                    alt=""
                  />
                )}
                {item.name}
              </label>
            ))}
          </div>
        </fieldset>
      ))}
    </div>
  );
}
