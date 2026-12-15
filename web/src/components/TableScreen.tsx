"use client";

// One route per table: the waiting room, the game, or the results, by the table's state.
import { GameState, Outcome } from "@/game/constants";
import { useGame } from "@/hooks/useGame";

import { GameScreen } from "./GameScreen";
import { ResultsScreen } from "./ResultsScreen";
import { Card } from "./ui/Card";
import { Spinner } from "./ui/Spinner";
import { WaitingRoom } from "./WaitingRoom";

export function TableScreen({ tableId }: { tableId: string }) {
  const { game, error } = useGame(BigInt(tableId));
  if (game === undefined && error)
    return (
      <Card>
        <h1>Can&apos;t reach the network</h1>
        <p>Log in, or try again in a moment.</p>
      </Card>
    );
  if (game === undefined) return <Spinner label="Loading the table…" />;
  if (game === null)
    return (
      <Card>
        <h1>No such table</h1>
        <p>Check the address, or ask the table creator for a link.</p>
      </Card>
    );
  if (game.state === GameState.Ended || game.outcome === Outcome.Abandoned) return <ResultsScreen game={game} />;
  if (game.state === GameState.Active) return <GameScreen game={game} />;
  return <WaitingRoom game={game} />;
}
