// Plain-words texts for public results and outcomes (spec 003 req. 16, 17, 21).
import { Mode, Outcome } from "./constants";

export function roundResultText(result: 0 | 1 | 2 | null, annulled: boolean): string {
  if (annulled) return "Annulled: its proof did not arrive in time. It used no accusation.";
  if (result === 0) return "No two detectives agreed.";
  if (result === 1) return "Two detectives agreed on the right answer.";
  if (result === 2) return "Two detectives agreed on a wrong answer. One accusation used.";
  return "Waiting for the result…";
}

export function outcomeTitle(outcome: Outcome, mode: Mode, winnerName: string | null): string {
  switch (outcome) {
    case Outcome.HonestWin:
      return "The honest detectives win";
    case Outcome.MoleWin:
      return "The mole wins";
    case Outcome.CompetitionWin:
      return `${winnerName ?? "A detective"} wins`;
    case Outcome.TechnicalDraw:
      return "Technical draw";
    case Outcome.NoWinner:
      return "No winner";
    case Outcome.Abandoned:
      return "The table was abandoned";
    case Outcome.None:
      return mode === Mode.Mole ? "The game ended after a leak" : "The game has ended";
  }
}

export function outcomeReason(outcome: Outcome, mode: Mode): string {
  switch (outcome) {
    case Outcome.HonestWin:
      return "Two detectives agreed on the right case, or the mole leaked a card.";
    case Outcome.MoleWin:
      return "The honest detectives ran out of accusations, rounds or time, or an honest detective leaked a card.";
    case Outcome.CompetitionWin:
      return "The first correct accusation wins.";
    case Outcome.TechnicalDraw:
      return mode === Mode.Mole
        ? "The last possible round could not be resolved in time, or both sides leaked."
        : "A correct accusation could not count, or its proof never arrived.";
    case Outcome.NoWinner:
      return "Time ran out without a correct accusation, or everyone was out.";
    case Outcome.Abandoned:
      return "A player left before the game started. No cards were dealt and nothing will be revealed.";
    case Outcome.None:
      return "A card was leaked. Who wins is decided when the case is revealed.";
  }
}
