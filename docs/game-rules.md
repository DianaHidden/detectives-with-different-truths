# Game rules (authoritative, version 1)

## Players and table

- Exactly 3 human players (detectives). Bots, stakes, tokens and an open table list are version 2.
- One player creates a table and sends two invite links, one per free seat; each link fills only its own seat and can be reissued by the creator while that seat is free. The game starts when all three are seated. A seated player may leave a table that has not started (no cards dealt, nothing revealed).
- Login through Privy (embedded wallet or own wallet). New players get a small amount of Sepolia test ETH through a gas drip.

## The case

- The case is one suspect, one tool and one room: 4 suspects x 4 tools x 4 rooms = 64 possible cases.
- The contract draws the case at random and keeps it encrypted. Nobody knows it until the game ends.

## Clues

- 12 clues in total, 4 per detective. Each detective sees only their own 4 clues.
- Exactly one clue in the whole game is false. It belongs to a random detective. Nobody knows which clue it is, including its owner.
- The clue scheme (clue types and generation) is in `docs/clue-scheme.md`. It must make the true case the only case consistent with all clues except at most one.
- No extra clues, no hints for coins. Players cannot buy information.

## Talking

- Players talk only in a free text chat. There are no structured claims or "reveal a clue" buttons.
- The chat is off-chain and not encrypted. The UI says so.
- Players may lie, trust, bluff and team up. The game does not police chat.

## Accusing

This section applies to Competition mode only. Mole mode accuses in rounds of encrypted submissions (see Modes); its accusations are never plaintext and never use this path.

- At any time, any non-eliminated player may accuse: pick a suspect, a tool and a room. The accusation is encrypted on the player's device (the same kind of input as a Mole submission); nobody else ever sees the triple, not even after the game.
- The contract compares the encrypted accusation with the hidden case and publishes only "correct" or "incorrect" after a public decryption with proof. The case stays hidden.
- One pending accusation at a time per table. While one is being resolved, new accusations wait.
- If the accuser is eliminated for a leak while their accusation is pending, it is still resolved by its proof: a wrong one changes nothing and the game goes on; a correct one ends the game in a technical draw (the leaker cannot win, and the correct triple is already known).
- A pending accusation must be resolved within 3 minutes. If the timer has run out and an accusation is still unresolved after its 3 minutes, ending the game also gives a technical draw. Its result is public from the moment it is made, so if it is cancelled after that (no proof in time), the game ends in a technical draw: otherwise anyone could repeat a triple known to be correct.

## Modes (chosen by the table creator; they differ only in the win condition)

- **Competition.** The first correct accusation wins. A wrong accusation eliminates the accuser. The game ends when someone wins, when only one player is left (that player does not win automatically; see below), or when the timer runs out.
- **Mole** (replaces Cooperative). At the start the contract secretly makes one of the three detectives the mole (each detective with probability 1/3, independent of the case and of the false clue). Only the mole learns their role, and the mole also learns the case, through their own role card. Honest detectives learn only that they are honest; they do not know who the mole is. Everyone still gets their 4 clues by the same scheme. Nobody is eliminated in this mode.
  - **Accusations per table:** N = 1 or 2, chosen by the table creator; default 2.
  - **Status:** the accusation rules below were approved by the owner on 2026-12-13 and revised after an adversarial review.
  - **Accusations per table:** N = 1 or 2, chosen by the table creator; default 2.
  - **Deadline:** the game timer; 25 minutes in Mole mode (owner confirmed 2026-12-13 after the Sepolia measurements of spike S2; to be checked again after the first Sepolia run of spec 002).
  - **Opening rounds.** Any seated detective may open a round while the game is active, the time is before the deadline, no round is open or waiting for its proof, and fewer than 6 rounds have been opened in this game. **At most 6 openings per game**; every opening counts, including a round that is later annulled. Each opening gets its own round number, bound to this game and never reused.
  - **Submitting.** While the round is open, each seat submits once: one encrypted triple (suspect, tool, room) or an encrypted pass, through the same call. A submission cannot be changed. It is bound to the game, the round and the sender's seat; anything for another game, another round or a round that is no longer open is rejected.
  - **Closing.** A round has a submission window of 2 minutes and never runs past the deadline. Its closing time C is the end of the window or the deadline, whichever comes first, or the moment the third submission is accepted. At any time t ≥ C (including the same block as the deadline when C = D), anyone may close the round; seats that did not submit count as a pass. What closing does depends only on how many submissions (passes included) were accepted and on the time: **0 or 1 submission:** the round result is 0, always, with no decryption, whenever it is closed. **2 or 3 submissions and t < G:** the contract computes the single encrypted result, makes it publicly decryptable and the round waits for its proof. **2 or 3 submissions and t ≥ G:** the round is annulled at once and its result is never made decryptable. Closing again changes nothing.
  - **Result.** For each round only one value is made public: 0 = no two submissions agree, 1 = two or three agree and the triple is correct, 2 = they agree and the triple is wrong. Result 2 uses one accusation; result 0 uses none.
  - **Proof and grace.** G = C + grace (3 minutes). While t < G, anyone may submit the decryption proof of a waiting round; only a valid proof of that round's stored result is accepted, once, and an invalid proof changes nothing. A round that was opened before the deadline keeps its right to be closed and resolved within its grace period, even if C or the proof falls on or after the deadline; until it is resolved or annulled, the game cannot end by the timer. At t ≥ G, anyone may annul a waiting round, once; a late proof is then rejected whatever the order of transactions. An annulled round has no result, uses no accusation and still counts as an opening.
  - **Every player can act alone.** Each player's client must be able to close a round and submit its proof by itself, without help from the other players.
  - **Winning.** Checked in this order when several things happen together: (1) result 1: the honest detectives win; (2) all N accusations used, or the 6th opening ended with result 0 or 2: the mole wins; (3) the 6th opening was annulled: technical draw, even before the deadline; (4) the deadline passes without a correct accusation: the mole wins, unless the technical-draw condition holds. Earlier annulled rounds never block the game: they only use an opening.
  - **The end after the deadline.** Once the deadline has passed, the action that leaves no round open or waiting for its proof (an annulment, a proof or a close) ends the game at once. If that action is a proof of result 1, the honest detectives win, as in the winning order above. Otherwise, when no result has already ended the game: technical draw if the narrow condition holds, else the mole wins. A leak before that action is penalised as usual; a leak after it changes nothing. If nothing happens after the deadline, anyone ends the game with finalize, and a leak before it is penalised as usual.
  - **Technical draw (narrow).** Nobody wins if the last possible round was annulled: the 6th opening (at any time), or a round whose wait for the proof covered the deadline (C ≤ deadline ≤ G), so that no further round could be opened.

## Leaking your cards

- Your clues and your role card are yours to read, not to hand over on-chain. A seat **leaks** if it makes one of its cards publicly decryptable, gives another seat access to it, or delegates its decryption rights for the game to another seat. Telling, showing or lying in chat is still allowed: that is the game.
- Anyone can report a leak while the game is active, and the contract checks for leaks whenever a round closes and at the end of the timer.
- Mole mode: a leak ends the game. Only the mole leaked: the honest detectives win. Only honest detectives leaked: the mole wins. Both: technical draw.
- Competition: a seat that leaked is eliminated; the others play on, and the call that detected the leak still does what its caller asked if the caller keeps the right to it. If all three leaked, nobody wins.
- What happens after a leak does not depend on who calls what next: the first action after the leak applies the penalty.
- Limits: the contract catches only direct leaks it can see at the moment of a check (a public card, access for another seat, an active delegation to another seat). It does not catch values computed from a card by a wallet with code, a delegation made and revoked between checks, or access given to addresses outside the table. The results screen lists every access grant and delegation for the game's cards, revoked ones included.

## Timer

- One shared game timer, 15 minutes by default in Competition and 25 minutes in Mole mode. Set by the creator within a small allowed range.
- Timer expiry ends the game with no winner in Competition. In Mole mode the mole wins, except that a round waiting for its proof is resolved or annulled first and the technical draw applies (see Modes). Anyone can call the finalize function after expiry.

## End of game

- When the game ends, the winner is shown at once. The case and the index of the false clue are made public (public decryption with proof) once the ending block is final (96 blocks, about 19 minutes on Sepolia), so a chain reorganisation can never undo the end after the case is out. In Mole mode the mole's seat and, for each round whose result 2 was applied, the agreed triple are made public too (nothing for rounds with result 0, result 1 or annulled rounds). Individual submissions and passes are never made public.
- Competition, everyone eliminated: no winner. One player left in competition: the game keeps going for that player until correct accusation or timer expiry (they can still win).

## Confirmed defaults

All confirmed by the owner on 2026-12-13.

- Competition: 15-minute timer, invite-link only, case reveal at the end, no winner on expiry.
- Mole: 2 accusations by default, accusation rounds with 2 matching submissions, at most 6 openings, pass by default, narrow technical draw; 25-minute deadline (= game timer), 2-minute submission window, 3-minute grace. The durations come from the Sepolia measurements of spike S2 (the project's decision log, T033) and are checked again after the first Sepolia run of spec 002.
