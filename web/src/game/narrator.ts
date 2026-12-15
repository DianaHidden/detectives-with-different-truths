// The narrator: short lines in the table chat about what everyone at the table can already see. Every line is
// computed in each player's own browser from the public game state (GameView), never from a card, a role or a
// submission, and nothing is written to the shared chat: there is no bot account and no server involved.
// It never says who submitted or passed in a round, only that a round opened and how it ended.
import type { GameView } from "@/chain/types";

import { AccState, Mode, RoundState } from "./constants";
import { seatName } from "./names";

export interface NarratorLine {
  id: string;
  /** Chain time in milliseconds, to sort a line among the chat messages. */
  at: number;
  text: string;
}

/** A stable choice among variants, so every player reads the same line. */
function pick(variants: readonly string[], seed: string): string {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return variants[h % variants.length]!;
}

export function narrate(game: GameView): NarratorLine[] {
  if (game.activeAt === 0) return [];
  const table = game.table.tableId.toString();
  const mole = game.table.mode === Mode.Mole;
  const minutes = Math.round(game.table.timerSeconds / 60);
  const lines: NarratorLine[] = [];
  const say = (id: string, atSeconds: number, variants: readonly string[]) =>
    lines.push({ id: `n:${id}`, at: atSeconds * 1000, text: pick(variants, `${table}:${id}`) });

  say(
    "intro",
    game.activeAt,
    mole
      ? [
          `The case is sealed and the cards are dealt. One of you is the mole and already knows the answer. ${minutes} minutes.`,
          `Twelve clues, one of them false, and a mole at the table who knows the case. You have ${minutes} minutes.`,
        ]
      : [
          `The case is sealed and the cards are dealt. Twelve clues, one of them false. The first correct accusation wins. ${minutes} minutes.`,
          `Three detectives, twelve clues, one lie among them. Accuse when you are sure: a wrong guess puts you out. ${minutes} minutes.`,
        ],
  );

  for (const r of game.rounds) {
    say(`round:${r.roundId}:open`, r.openedAt, [
      `Round ${r.roundId} is open. Submit a theory or pass, in secret.`,
      `Round ${r.roundId} begins. Theories and passes stay sealed.`,
    ]);
    const after = r.closesAt + 0.5;
    if (r.state === RoundState.Annulled)
      say(`round:${r.roundId}:end`, after, [`Round ${r.roundId} was annulled: its result was not proven in time.`]);
    else if (r.state === RoundState.Waiting)
      say(`round:${r.roundId}:wait`, after, [`Round ${r.roundId} is closed. The result is being checked.`]);
    else if (r.state === RoundState.Resolved && r.result === 0)
      say(`round:${r.roundId}:end`, after, [
        `Round ${r.roundId}: no two theories matched. Nothing is lost.`,
        `Round ${r.roundId} ends without agreement. Keep talking.`,
      ]);
    else if (r.state === RoundState.Resolved && r.result === 1)
      say(`round:${r.roundId}:end`, after, [
        `Round ${r.roundId}: two theories matched, and they were right. The honest detectives win.`,
      ]);
    else if (r.state === RoundState.Resolved && r.result === 2)
      say(`round:${r.roundId}:end`, after, [
        `Round ${r.roundId}: two detectives agreed on a wrong answer. One accusation is gone.`,
        `Round ${r.roundId}: an agreement, but on the wrong case. That cost the table an accusation.`,
      ]);
  }

  for (const a of game.accusations) {
    const who = seatName(a.seat);
    say(`acc:${a.accusationId}:made`, a.madeAt, [
      `${who} makes an accusation. It is being checked against the sealed case.`,
      `${who} names a suspect, a tool and a room. Nobody else sees which.`,
    ]);
    const after = a.madeAt + 0.5;
    if (a.state === AccState.Cancelled)
      say(`acc:${a.accusationId}:end`, after, [`${who}'s accusation could not be checked in time.`]);
    else if (a.state === AccState.Resolved && a.correct === true)
      say(`acc:${a.accusationId}:end`, after, [`${who} was right. Case closed.`]);
    else if (a.state === AccState.Resolved && a.correct === false)
      say(`acc:${a.accusationId}:end`, after, [
        `${who} was wrong and is out of the game.`,
        `Wrong. ${who} leaves the investigation.`,
      ]);
  }
  return lines.sort((x, y) => x.at - y.at);
}
