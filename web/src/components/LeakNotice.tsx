"use client";

// Leaks (spec 003 req. 19): the site checks detectLeaks and offers to report; it never asks anyone to leak.
import { useServices } from "@/app/providers";
import type { GameView, Seat } from "@/chain/types";
import { Mode } from "@/game/constants";
import { seatName } from "@/game/names";
import { useTx } from "@/hooks/useTx";

import styles from "./forms.module.css";
import { Button } from "./ui/Button";
import { TxStatus } from "./ui/TxStatus";

export function LeakNotice({ game }: { game: GameView }) {
  const { adapter } = useServices();
  const tx = useTx();
  const seats = ([0, 1, 2] as const).filter((s) => (game.detectedLeaks >> s) & 1);
  if (seats.length === 0) return null;
  return (
    <section className={styles.notice} role="region" aria-label="Leak found">
      <strong>A card was leaked on-chain.</strong> {seats.map((s) => seatName(s)).join(" and ")} gave access to one of
      their cards. {game.table.mode === Mode.Mole ? "Reporting it ends the game." : "Reporting it puts the leaker out."}
      <div className="row" style={{ marginTop: 8 }}>
        {seats.map((s: Seat) => (
          <Button
            key={s}
            variant="secondary"
            disabled={tx.state.busy !== null}
            onClick={() => tx.run("Reporting the leak…", () => adapter.reportLeak(game.table.tableId, s))}
          >
            Report {seatName(s)}
          </Button>
        ))}
      </div>
      <TxStatus state={tx.state} />
    </section>
  );
}
