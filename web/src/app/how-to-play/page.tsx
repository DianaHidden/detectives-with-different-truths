import Image from "next/image";
import Link from "next/link";

export const metadata = { title: "How to play · Detectives with different truths" };

/** The rules for someone who has never played (spec 005 req. 1, 5): plain words, both modes. */
export default function HowToPlay() {
  return (
    <main className="page stack" style={{ maxWidth: 760 }}>
      <h1>How to play</h1>
      <p className="muted">
        The short version. Rare edge cases (late proofs, leaks, the last possible round) follow the full rules.
      </p>

      <section className="stack">
        <h2>The case</h2>
        <p>
          A crime happened: one of four suspects, with one of four tools, in one of four rooms. The contract draws the
          case at random and keeps it sealed, like a letter in an envelope that nobody can open, not the players and not
          us. It is opened only when the game ends.
        </p>
      </section>

      <section className="stack">
        <h2>Your clues</h2>
        <p>
          Each of the three detectives gets four clues, for example &ldquo;The tool is the rope or the bolt
          cutter&rdquo;. Only you can read yours: they are unsealed on your device. Of the twelve clues at the table,{" "}
          <strong>exactly one is false</strong>. Which one stays sealed; in Mole mode the mole knows the case and can
          spot the false clue if it is theirs.
        </p>
      </section>

      <section className="stack">
        <h2>Talk</h2>
        <p>
          Use the table chat to compare clues, ask, doubt and bluff. You may tell the truth or lie. The chat is not
          encrypted, so never paste anything secret there.
        </p>
      </section>

      <section className="stack">
        <h2>Two ways to play</h2>
        <h3>Competition (15 minutes by default)</h3>
        <p>
          Accuse at any time: pick a suspect, a tool and a room. Your guess is encrypted on your device and nobody ever
          sees it; everyone learns only whether it was right. One accusation is checked at a time; the next waits. The
          check must be proven within three minutes (the sites do this by themselves): the first correct accusation
          wins, even after the timer, but an accusation whose proof never arrives in time is cancelled and the game ends
          in a draw, and so does a correct accusation by a player put out for leaking their cards meanwhile. A wrong one
          puts you out of the game. If time runs out with no correct accusation, nobody wins.
        </p>
        <h3>Mole (25 minutes by default)</h3>
        <p>
          One of you is secretly the mole and knows the case. The two honest detectives do not know who it is. Anyone
          can open a round (at most six per game). For up to two minutes (less if the game timer ends sooner, and the
          round closes as soon as all three have submitted) each detective submits a guess or passes, in secret. With
          fewer than two submissions the round simply has no agreement; otherwise its result must be proven within three
          minutes, or the round is annulled (it uses up one of the six rounds but no accusation). If any two submissions
          agree on the right answer, the honest detectives win, even if the round finishes after the timer. If two agree
          on a wrong answer, the table uses up one of its accusations (one or two, set by the creator). The mole wins
          when the accusations are used up, when the sixth round fails, or when time is up. If the last possible round
          could not be checked in time, nobody wins.
        </p>
      </section>

      <section className="stack">
        <h2>What you need</h2>
        <ul>
          <li>Two friends, each with their own device.</li>
          <li>
            An email address to log in. A game wallet is made for you; it usually gets a little free test ETH
            automatically (once per address, within a daily limit). Nothing costs real money.
          </li>
          <li>Create a table, send each friend their own invite link, and the game starts when all three are in.</li>
        </ul>
      </section>

      <section className="stack">
        <h2>When the game ends</h2>
        <p>
          The winner is usually shown at once. About twenty minutes later the case and the false clue are revealed, once
          the blockchain can no longer undo the end of the game; keep the results page open, it does this by itself (an
          own wallet may ask you to confirm). In Mole mode the mole&apos;s seat is revealed too, and so is the wrong
          answer of every round whose wrong agreement was applied: if only two detectives submitted in that round,
          everyone then knows both of their guesses. If a Mole game ended because someone leaked their cards, the winner
          is known only after that reveal.
        </p>
      </section>

      {/* a small closing picture beside the way in: it used to fill the whole column */}
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 18, marginTop: 8 }}>
        <Image
          src="/assets/scene-reveal.png"
          alt="The case revealed on the table"
          width={1160}
          height={856}
          sizes="280px"
          style={{ width: "min(280px, 70%)", height: "auto" }}
        />
        <Link href="/" className="cta">
          Create a table
        </Link>
      </div>
    </main>
  );
}
