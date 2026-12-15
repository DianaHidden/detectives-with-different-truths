# Privacy model

Scope (constitution principle VI, version 1.5.0): the privacy guarantees cover the case, the clues, the
role cards and accusation submissions. The chat is off-chain and not encrypted.

| Data                                                      | Who can read it                                                                     | How                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The case (suspect, tool, room)                            | Nobody until the game ends; in Mole mode the mole, through their own role card only | Case handles: ACL contract only, never granted to any player. After game end: made publicly decryptable.                                                                                                                                                                                                                                                                                                                                                      |
| Clue i of detective d                                     | Detective d only (and the contract)                                                 | ACL grants decryption to the owner address only. User decryption via signed EIP-712 permit.                                                                                                                                                                                                                                                                                                                                                                   |
| Index of the false clue                                   | Nobody until the game ends                                                          | Ciphertext only. Made public at game end.                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Role card of detective i (Mole mode)                      | Detective i only (and the contract)                                                 | `select(eq(moleSeat, i), caseCode, 255)` with `caseCode = suspect * 16 + tool * 4 + room`: the case code for the mole, 255 for an honest detective. ACL: contract + detective i, the same shape for all three seats. No branch on secrets, so gas and HCU do not depend on who the mole is.                                                                                                                                                                   |
| Mole seat (Mole mode)                                     | Only the mole (through their role card) until the game ends                         | `euint8`, ACL contract only. Made public at game end.                                                                                                                                                                                                                                                                                                                                                                                                         |
| Accusation submission (Mole mode)                         | The submitting detective (and the contract)                                         | Encrypted input. The chain shows only whether two submissions match. Accused triples are made public at game end.                                                                                                                                                                                                                                                                                                                                             |
| Accusation result                                         | Everyone                                                                            | Public decryption of one `ebool`, verified with `FHE.checkSignatures`. In Mole mode the public value is the outcome of a match check (no match / match and correct / match and incorrect).                                                                                                                                                                                                                                                                    |
| Accusation triple (suspect, tool, room), Competition mode | The accusing detective (and the contract)                                           | Encrypted input (owner decision 2026-12-13, constitution 1.5.0), the same format and binding as a Mole submission: a case code 0..63, its input proof binds it to the sender, the contract and the chain, and a handle is accepted once (`Inputs.used`). The contract compares it with the case using FHE; only "correct"/"incorrect" becomes public. The triple itself is never made public, not even at the end (the case is revealed at the end as usual). |
| Chat                                                      | The chat server (Supabase) and table members                                        | Off-chain, not encrypted. UI says so.                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Who is at the table, game state, timer                    | Everyone                                                                            | Public on-chain.                                                                                                                                                                                                                                                                                                                                                                                                                                              |

## Round-based accusations in Mole mode (approved by the owner 2026-12-13)

See `docs/game-rules.md` (Mole). These rows replace the
"Accusation submission" and "Accusation result" rows above for Mole mode:

| Data                                                                                    | Who can read it                   | How                                                                                                                                                                                                                                                                                                |
| --------------------------------------------------------------------------------------- | --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Round submission or pass of seat i                                                      | Seat i (and the contract)         | Encrypted input bound to game, round number and the sender's seat; immutable; a pass is an encrypted value that matches nothing; the handle itself is never made publicly decryptable, not even at game end                                                                                        |
| Round result                                                                            | Everyone                          | One `euint8` (0 no agreement, 1 agreement and correct, 2 agreement and wrong), the only value made publicly decryptable per round; computed without branches from all pairwise equalities. With fewer than two submissions the result is 0 with no decryption at all                               |
| Agreed triple of a round                                                                | Contract only until the game ends | A separate ciphertext computed with `select` (a dummy value when there is no agreement), never a reference to a submission. Archived for the reveal only after result 2 was applied with a valid proof; made public at game end. Rounds with result 0, result 1 or annulled rounds archive nothing |
| Intermediate values (pairwise equalities, `M`, `W`, which part of a triple is wrong)    | Nobody, ever                      | Never made decryptable                                                                                                                                                                                                                                                                             |
| Who sent a submission in a round, and when                                              | Everyone (public transaction)     | Metadata. Triple and pass use the same call, fresh encryption and the same client behaviour. A seat that sends nothing before the round closes counts as a pass, but its silence is visible                                                                                                        |
| Round state (opened, closed, waiting for proof, resolved, annulled), number of openings | Everyone                          | Public on-chain                                                                                                                                                                                                                                                                                    |

**What the guarantee is, and what it is not.** The contract never makes an individual submission, a
pass, an intermediate bit or a component of a triple directly decryptable. It does not promise that
nobody can infer more from what is allowed to be public. Known inferences (all from public results,
public metadata or the players' own data; no extra decryption right is involved):

- If only two seats sent a transaction, a result 1 or 2 shows that those two agreed; after the game,
  with the archived triple of a result 2, everyone knows what both of them submitted.
- A mole who submitted a wrong triple X and sees result 0 knows that no honest player submitted X;
  result 1 shows that both honest players submitted the case. A mole who passed and sees 1 or 2 knows
  that the two honest players agreed.
- Comparing an archived wrong triple with the revealed case shows which of its parts were wrong.
- A result 0 refutes a promise of two players to submit the same triple, without showing who broke it
  (a transaction may simply have been late).
- A result can be read off-chain as soon as it is made publicly decryptable, before anyone submits its
  proof. Public decryption permission is permanent: annulling a round does not take it back. This is why
  annulled rounds count as openings (at most 6 results can ever exist).
- The mole knows the case, so it recognises its own false clue if it holds it (from earlier review).

Allowed by constitution principle I (version 1.2.0, amended 2026-12-13): the round result 0/1/2 is the one
value computed from secrets that may be public during play in Mole mode.

## The one decryption right that reaches the case before the end (Mole mode)

The mole can learn the case during play. Why: the mole must know the truth to steer the table away
from it; without it the mole has nothing to bluff with. How, without revealing who the mole is: ACL
grants take plaintext addresses and cannot depend on encrypted values, so the contract never grants a
case handle to anyone. Every detective instead gets one role card of the same shape, and only the
mole's role card carries the case code. Approved by the owner on 2026-12-13 (constitution 1.1.0,
principle I).

## Passing on access to your own card (owner decision 2026-12-13)

**What the protocol allows.** `FHE.allow` gives the owner of a card a permanent allowance. With it the
owner can call the ACL directly to grant any address, to make the card publicly decryptable, or to
delegate their user decryption to another address. A contract cannot forbid, limit or revoke this
So "only its owner can decrypt it" holds only as long as
the owner does not pass it on: two honest detectives could publicly prove their 255 and unmask the mole,
and a mole could hand the case to a helper.

**What we guarantee.** Nobody can decrypt a clue or a role card without its owner's action. The case,
the false slot and the mole seat stay contract-only until the game ends (a role card reaches the case
only for the mole). The contract never grants anything beyond the table above.

**What we catch, and the penalty.** A seat has leaked when any of its cards (its 4 clues and, in Mole
mode, its role card) is publicly decryptable, or allowed to the address of another seat at the table, or
when the seat delegated user decryption for the game contract to another seat. Anyone may report it
with `reportLeak(gameId, seat)` while the game is active; spec 002 runs the same check whenever a round
closes and in `finalize`. The check reads public ACL state only: no FHE operation and no branch on a
secret, so its gas does not depend on the mole seat.

- Mole mode: the game ends. After the reveal, `settleLeak` checks the public mole seat: only the mole
  leaked → the honest detectives win; only honest detectives leaked → the mole wins; the mole and an
  honest detective both leaked → technical draw.
- Competition: every seat that leaked is eliminated; the game goes on for the others; if all three are
  eliminated, the game ends with no winner.
- A delegation covers every handle of the game contract, so while it is active it marks the delegating
  seat as leaked in every game it plays with that delegate. Revoking it (in the ACL) ends this for
  later checks.

**Order of calls.** Every call that changes the game (open, submit, close, prove, annul, accuse,
resolve, cancel, finalize) first checks that it is valid and then applies any pending leak penalty.

- **Mole mode:** the penalty ends the game, so the call returns without its own effect.
- **Competition:** the penalty eliminates the leaking seats and, unless everyone is out, the game goes
  on; the call's own effect then still runs if its caller keeps the right to it (an eliminated seat may
  not accuse; resolve and cancel are permissionless). An accusation already pending when its accuser is
  eliminated stays pending and resolves by proof: wrong changes nothing, correct ends in a technical
  draw. A refused accuse by a just-eliminated seat does not undo the penalty already applied.
  The winner depends only on when a leak happened, never on which call comes next after it (owner
  decisions 2026-12-13;
  cases RT-90 to RT-110 and the Competition tests of spec 002).

### Limits of the guarantee (accepted residual risk, owner decision 2026-12-13)

We detect **direct, lasting leaks** that are visible in the ACL state at the moment of a check:

- a card (clue or role card) of a seat is publicly decryptable;
- a card of a seat is allowed to the address of another seat at the table;
- a seat has an **active** delegation of user decryption for the game contract to another seat.

We do **not** detect, and do not claim to:

- **Derived computations through a wallet with code** (a smart-contract wallet, or an EOA with code
  through EIP-7702). Such a seat can compute on its own card (for example "my role card equals 255") and
  publish only the derived result; the card's own ACL stays untouched. Two honest players can unmask the
  mole this way. Pinned by a test as a known limit (`contracts/test/leaks.test.ts`, "known limits").
- **A temporary delegation** made and revoked between two checks.
- **Access given to addresses outside the table** (grant, delegation, or a derived value): the ACL cannot
  be enumerated.

What keeps these risks small in version 1: players sign in with plain embedded wallets (Privy, spec 003),
not smart wallets; the results screen lists every ACL `Allowed`, `AllowedForDecryption` and
`DelegatedForUserDecryption` event (revoked delegations included) for the game's cards and players, so
the table can see who passed on what. A player can always simply show their screen; that is outside any
contract. For version 2 (stakes) this risk must be assessed again.

## Seating, finality and liveness (owner decisions 2026-12-13)

- **Multi-accounting through a forwarded invite (residual risk).** Each free seat has its own single-use invite key in its link's fragment. A person who receives one link can still forward it to a second account they control and play two hands; the contract cannot tell two accounts of one person apart.
- **Reveal after finality.** ACL events reach Zama's gateway as soon as they are in a block. The case, false slot, mole seat and archived triples are made public only when the ending block is at least 96 blocks deep (Zama "Reorgs handling"), so a reorg cannot return a game to Active after its case is out. The winner is shown at once.
- **Reorg after a Competition accusation (residual risk, owner decision 2026-12-13).** An accusation result becomes publicly decryptable when the accusation is made. If a reorg then removed that accusation, the other players would know only that someone's encrypted accusation was correct, not the triple: they gain nothing they can use.
- **Copying an accusation from the mempool.** Not possible: an encrypted accusation's input proof is bound to its sender (pinned `InputVerifier`: the proof is checked against the caller's address), so another address cannot submit the same ciphertext. Tested in spec 002.
- **Relayer dependency (known risk).** If the public decryption of the mole seat stays unavailable forever after a Mole leak, the game stays Ended without a winner.

## The site and the player's wallet (spec 003, owner decisions 2026-12-14)

- **Silent signing.** On the site, Privy embedded wallets sign game transactions and signatures (seating, submissions, accusations, the Zama user-decryption permit, the chat sign-in) without a confirmation window. A compromised site could therefore have the embedded wallet sign other Sepolia transactions without the player noticing; the wallet holds only free test ETH. Accepted for version 1 on Sepolia; revisit before stakes.
- **The Zama permit** is kept in the tab's sessionStorage for its day, so a reload does not ask again. It lets only that wallet decrypt only its own cards; it is gone when the tab closes, and is erased at logout or a change of wallet, together with the decrypted cards on screen and the chat session.
- **No network request depends on a decrypted value.** The pictures on private cards come from one fixed download made before anything is decrypted (all twelve items and both role icons, the same for every player and deal); the cards show local copies. Otherwise a server log of picture requests could reveal a player's candidates or role (an adversarial review, finding 1).
- **No server signs for a player.** A server session signer was rejected: it would see a player's submission or accusation before encryption and, in Competition, could combine it with the public "correct" result to learn the case before the end. Encrypted inputs are made only on the player's device. Every game is played from the player's Game Wallet (an ordinary Privy embedded wallet); an email or a personal wallet only logs in (owner decision 2026-12-15).
- **Seats are not people.** Each seat has a fixed detective (Lea, Max, Kai); a detective says nothing about who plays it.
- **Chat sign-in** uses Supabase Sign in with Web3; row-level security reads the address from the Web3 identity, never from user-editable metadata. The chat session lives only in the tab's memory, one per login: nothing is stored between reloads or shared between tabs, so a later player on the same browser never inherits it.

## What the contract must never do

- Emit an event that contains a clue value, a role card, the case, the false index, the mole seat or a submission.
- Grant `FHE.allow` for a clue or a role card to anyone except its owner.
- Grant `FHE.allow` on a case handle (suspect, tool, room, case code) to any address but the contract before the game ends.
- Branch, revert or spend gas differently depending on who the mole is, or on what was submitted.
- Accept a submission or a proof for another game, another round, or a round that is not in the matching state; apply a proof twice; reuse a round number.
- Make anything publicly decryptable before the game ends, except: in Competition, the accusation result; in Mole mode, the round result (0/1/2) of a round with at least two submissions, and nothing else.
- Store a plaintext copy of any secret.

## Residual leaks to document in the README honestly

- Observers can see how many accusations were made and their results (this is the game). In Mole mode they also see when submissions are made and whether two matched.
- The mole's behaviour in chat can give them away (this is the game).
- A player who shows or streams their screen gives away their role card.
- Colluding players can share clues in chat. That is the game, not a leak.
- The 13-node threshold KMS is a trust assumption of Zama's design.
- An owner can pass on access to their own card. Passing it to another seat or publishing it is detected and penalised; passing it to an outside address is visible only in ACL events (results screen).
- A player who decrypts their clue sees it on their own screen.

## Tests required (spec 001 and 002)

- Owner can decrypt own clues. Another player cannot. A non-player cannot. The deployer cannot.
- No case handle can be decrypted by anyone before game end.
- Mole: each detective decrypts their own role card only; the mole's equals the case code, honest cards equal 255; the three role-card ACL sets have the same shape; gas and HCU of game start do not depend on the mole seat; mole seat uniform over 3 and independent of the false slot.
- Mole: a submission is decryptable only by its submitter; only the match outcome is made public during play.
- ACL list equality: for each ciphertext handle, the set of allowed addresses equals the expected set.
- No secret in any event or revert reason.
- After game end, case and false index decrypt publicly and match what clues imply.
