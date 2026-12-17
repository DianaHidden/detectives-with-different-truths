"use client";

// One route per table: the waiting room, the game, or the results, by the table's state.
import { useEffect, useState } from "react";

import { GameState, Outcome } from "@/game/constants";
import { useGame } from "@/hooks/useGame";

import { GameScreen } from "./GameScreen";
import { ResultsScreen } from "./ResultsScreen";
import { Card } from "./ui/Card";
import { Spinner } from "./ui/Spinner";
import { WaitingRoom } from "./WaitingRoom";

export function TableScreen({ tableId }: { tableId: string }) {
  const { game, error } = useGame(BigInt(tableId));
  // A game that starts while its waiting room is on screen first plays the deal there (the design prototypes).
  // A page opened on a game already running goes straight to the desk.
  const [seen, setSeen] = useState<GameState | undefined>(game?.state);
  const [dealing, setDealing] = useState(false);
  const [played, setPlayed] = useState(false); // once per visit: a late poll answer never replays it
  if (game && game.state !== seen) {
    setSeen(game.state);
    if (!played && (seen === GameState.Drawing || seen === GameState.CaseDrawn) && game.state === GameState.Active) {
      setDealing(true);
      setPlayed(true);
    }
  }
  useEffect(() => {
    if (!dealing) return;
    const t = setTimeout(() => setDealing(false), 5000); // the desk never waits on the animation for long
    return () => clearTimeout(t);
  }, [dealing]);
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
  // while dealing, a late poll answer with an older state changes nothing on screen
  if (dealing) return <WaitingRoom game={game} dealt onDealt={() => setDealing(false)} />;
  if (game.state === GameState.Active) return <GameScreen game={game} />;
  return <WaitingRoom game={game} />;
}
