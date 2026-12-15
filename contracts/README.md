# Contracts: Detectives with different truths (specs 001 and 002)

Hardhat project for "Detectives with different truths", built from Zama's
[FHEVM Hardhat template](https://github.com/zama-ai/fhevm-hardhat-template) (commit `ec84e1a`, license in
`LICENSE-fhevm-hardhat-template`). Sepolia testnet only. Spec 001 (`CaseAndClues`) draws a secret case, seals 12 private
clues (one of them false) and, in Mole mode, a secret mole seat and three role cards, and detects leaked cards. Spec 002
(`DetectivesGame`, the deployed contract) adds tables with invites, Mole accusation rounds, encrypted Competition
accusations, the timer, and the reveal after finality. Interface: the design research.

Versions: `@fhevm/solidity` 0.11.1, `@fhevm/hardhat-plugin` 0.4.2, `@zama-fhe/relayer-sdk` 0.4.1,
`@openzeppelin/contracts` 5.6.1 (EIP712, ECDSA), `hardhat` 2.28.6, solc 0.8.27 (cancun, optimizer runs 200). All
dependencies are pinned to exact versions.

## Layout

| Path                                       | What                                                                                                                                                                                                                                                                                                |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `contracts/DetectivesGame.sol`             | The deployed game contract (spec 002), inherits `CaseAndClues`                                                                                                                                                                                                                                      |
| `contracts/CaseAndClues.sol`               | Spec 001: case, clues, role cards, leak detection, reveal                                                                                                                                                                                                                                           |
| `contracts/test/DetectivesGameHarness.sol` | Test harness: catalogue durations, any timer, a made-up case chosen by the test (constitution 1.5.0, principle I). Never deployed                                                                                                                                                                   |
| `contracts/test/CaseAndCluesHarness.sol`   | Test harness: lets spec 001 end a game to test the reveal. Never deployed                                                                                                                                                                                                                           |
| `contracts/test/DerivedLeakWallet.sol`     | Test only: a seat with code that publishes a value derived from its card (known detection limit)                                                                                                                                                                                                    |
| `contracts/spike/PublicDecryptProbe.sol`   | Spike S2 tooling: measures public decryption on a random byte that belongs to no game                                                                                                                                                                                                               |
| `test/`                                    | Mock-mode tests: spec 001 (generation, privacy, reveal, uniformity, role cards, leaks) and spec 002 (seating, Mole rounds, Competition, the leak rule, finality, privacy over full games, gas, size) and the round catalogue (88 cases, 110 runs) against both the reference model and the contract |
| `scripts/`                                 | `check-network.ts` (read-only preflight), `deploy.ts`, `sepolia-game.ts` (full games), `sepolia-public-decrypt.ts` (spike S2)                                                                                                                                                                       |

## Commands

```sh
npm ci
npm run lint                 # solhint, eslint, tsc, prettier
npx hardhat test             # FHEVM mock only; any other network is refused
npm run sepolia:check       # read-only: chain id, deployer, balance
npm run sepolia:deploy      # deploys DetectivesGame; writes ../deployments/sepolia.json and DetectivesGame.abi.json
npm run sepolia:game        # one full game per mode, reveal after finality, all checks
npm run sepolia:public-decrypt   # spike S2 probe
```

The deployer key and RPC URL come from `../.env` (`DEPLOYER_PRIVATE_KEY`, `SEPOLIA_RPC_URL`). It holds a throwaway
testnet key only and is never committed or printed. Every script refuses networks other than Sepolia and a local Hardhat
node, and checks the chain id before sending anything.

## Game state machine

```
createTable (seat 0) ──joinTable(1), joinTable(2)──▶ Drawing ──drawCase──▶ CaseDrawn ──sealClues(0)──▶ Active
Active ──(a public result, the deadline, a leak penalty)──▶ Ended (winner known) ──96 blocks──▶ reveal
before Active ──abandonTable──▶ Ended (Abandoned, never revealed)
```

| State     | Allowed call                                        | What happens                                                                                                                                                                                                                |
| --------- | --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Drawing   | `drawCase`                                          | Draws suspect, tool, room (`randEuint8(4)` each, exact), one permutation per category, the false slot and, in Mole mode, the mole seat (`rem(randEuint32(), 3)`). Everything stays encrypted, readable by the contract only |
| CaseDrawn | `sealClues(step)`                                   | Computes the 12 clue masks without branching on secrets and grants each clue to its owner. In Mole mode it also computes the three role cards. One step is enough (measured on Sepolia, see below)                          |
| Active    | user decryption of own clues (and own role card)    | Mole rounds or Competition accusations, `reportLeak`, `finalize` at the deadline                                                                                                                                            |
| Ended     | `reveal`, once, when `block.number > endBlock + 95` | Makes suspect, tool, room, the false slot and, in Mole mode, the mole seat and the archived agreed triples publicly decryptable                                                                                             |

Each state-changing call checks the state and reverts with a custom error that carries no data.

## Seating (spec 002)

- `createTable(mode, timer, N, signer1, signer2)` reserves the table id (= game id) and seats the creator. Timers:
  Competition 10–20 min, Mole 20–30 min; window 2 min and grace 3 min are fixed.
- Each free seat has its own single-use invite key (in the link fragment only). `joinTable(table, seat, signature)`
  checks the seat key's EIP-712 signature over (table, seat, invite version, joiner); `reissueInvite` replaces a free
  seat's key; signers are distinct and never reused at a table.
- An active user-decryption delegation between the joiner and a seated player blocks the join; `sealClues` rechecks all
  six directions before dealing; `abandonTable` leaves a table that has not started.

## Mole rounds and Competition accusations (spec 002)

- Mole: `openRound`, `submit` (encrypted code with a required input proof; a handle is accepted once), `closeRound` (one
  public result 0/1/2 or result 0 without decryption, or annulment after the grace), `proveRound`, `annulRound`. Rules:
  `docs/game-rules.md`; catalogue: the design research (88 cases, all passing against
  the contract and the reference model).
- Competition: `accuse` with an encrypted case code (the triple is never public; only correct/incorrect is),
  `resolveAccusation` within 3 minutes, `cancelAccusation` or `finalize` after that (technical draw).
- The winner is set at once; the reveal waits 96 blocks (Zama "Reorgs handling").
- After the deadline, the annulment, proof or close that leaves nothing open or waiting ends the game in the same
  transaction; a later leak changes nothing. `finalize` ends a game in which nothing happened after the deadline.

## Clues

Each detective owns 4 slots (slot `i` belongs to seat `i / 4`). Detective `k` is the expert of category `k`. Each clue
is a 4-bit mask with exactly two candidates, one of them the truth (a true clue) or neither of them the truth (the
single false clue). The layout and the proof that the scheme is solvable are in `docs/clue-scheme.md` and
`tools/clue-scheme/`. `test/generation.reveal.test.ts` checks the contract's masks against that reference generator, but
only after the game has ended.

## Role cards (Mole mode)

ACL grants take plaintext addresses and cannot depend on encrypted values, so the contract never grants a case handle to
anyone. Instead every detective gets one role card of the same shape:

```
roleCard[i] = select(moleSeat == i, caseCode, 255)    // caseCode = suspect*16 + tool*4 + room
```

Each card is granted to its owner and the contract only. The mole decrypts the case, an honest detective decrypts 255.
The same FHE operations, gas, HCU and ACL events occur for every mole seat (`test/roles.test.ts` checks this).
`caseCode`, the permutations and the role cards are never made publicly decryptable, not even at the end.

## Who can decrypt what

| Value                          | Before the game ends                         | After `reveal`                                          |
| ------------------------------ | -------------------------------------------- | ------------------------------------------------------- |
| Suspect, tool, room, case code | Contract only                                | Suspect, tool, room: everyone. Case code: contract only |
| Clue in slot `i`               | Its owner (seat `i / 4`) and the contract    | Unchanged                                               |
| False slot                     | Contract only                                | Everyone                                                |
| Mole seat                      | Contract only                                | Everyone                                                |
| Role card of seat `i`          | Its owner and the contract                   | Unchanged                                               |
| Permutations                   | Contract only                                | Contract only                                           |
| Mole submission (or pass)      | Contract only                                | Never                                                   |
| Mole round result 0/1/2        | Everyone, once the round waits for its proof | Unchanged                                               |
| Agreed triple of a result 2    | Contract only                                | Everyone                                                |
| Competition accusation code    | Contract only                                | Never                                                   |
| Competition accusation result  | Everyone, at once                            | Unchanged                                               |

The full model, including the accusation rounds, is in `docs/privacy-model.md`.

## Leak detection and penalty

An owner holds a permanent allowance on their own cards and can pass it on through the ACL (grant another address, make
a card publicly decryptable, delegate user decryption). No contract can forbid or revoke that
(the design research). The contract therefore detects it:

- `detectLeaks(gameId)` (view) and `reportLeak(gameId, seat)` (anyone, Active only) check every seat's cards: a card
  publicly decryptable, allowed to another seat's address, or a delegation to another seat for this contract. Public ACL
  state only, no FHE operation; `reportLeak` costs the same gas for every mole seat (test: 283,890 for all three).
- Mole mode: a leak ends the game; after `reveal`, `settleLeak` verifies the public mole seat and sets the outcome (mole
  only leaked: honest win; honest only: mole win; both: technical draw).
- Competition: leaking seats are eliminated; all three eliminated: no winner.
- Every game-changing call (open, submit, close, prove, annul, accuse, resolve, cancel, finalize) validates itself, then
  applies a pending leak penalty: in Mole mode the game ends and the call has no own effect; in Competition the leaker
  is eliminated and the call still runs if its caller keeps the right. The winner depends only on when the leak happened
  (cases RT-90 to RT-110, `test/game-leaks.test.ts`).
- Limits (accepted residual risk): derived values computed from a card by a wallet with code (EIP-7702 included), a
  delegation made and revoked between checks, and access for addresses outside the table are not detected
  (`docs/privacy-model.md`, "Limits of the guarantee"; pinned by a test with `contracts/test/DerivedLeakWallet.sol`).
  Clients show every ACL event for the game's cards, revoked delegations included.

## Residual leaks

Things the contract cannot hide, stated honestly:

- **Game metadata is public.** Everyone sees who created a game, its three detectives, its mode, its state and every
  transaction. In Mole mode (spec 002) they also see when each seat submits in a round and each round result (0, 1 or
  2). From these results some inferences are possible; `docs/privacy-model.md` lists them.
- **Players can talk.** Sharing clues in chat is the game. A mole can give themself away by behaviour. A player who
  shows or streams their screen gives away their clues and their role card.
- **A decrypted value is on the owner's screen.** The contract cannot control what a client does after a user
  decryption.
- **The mole knows the case.** This is the one decryption right that reaches the case before the end (constitution
  principle I). A mole who holds the false clue therefore recognises it.
- **Trust in Zama's protocol.** Confidentiality relies on the threshold KMS (13 nodes) and the coprocessors. A
  compromise of that threshold breaks every guarantee above.
- **Multi-accounting.** A player can forward their own invite link to a second account and play two hands.
- **Reorg after a Competition accusation.** Its result is public at once; others would learn only that an encrypted
  accusation was correct, not the triple.
- **Relayer dependency.** If the mole seat's public decryption is never available after a Mole leak, the game stays
  Ended without a winner.
- **Public decryption is permanent.** Once a value is made publicly decryptable, anyone can read it off-chain at once,
  before any proof is posted, and the permission cannot be taken back.

## Measurements on Sepolia (spike S2, 2026-12-13)

Contract `0x73Ab403E3d9ECD40d545fFC47Fb0Be22336A7a51` (see `../deployments/sepolia.json`).

| Call           | Gas, Competition | Gas, Mole | HCU, global           | HCU, depth | Wait        |
| -------------- | ---------------- | --------- | --------------------- | ---------- | ----------- |
| `createGame`   | 474k–572k        | 474k      | 0                     | 0          | 5.5–9.9 s   |
| `drawCase`     | 1,853k           | 2,117k    | 3,333,128 / 4,149,160 | 816,032    | 11.8–12.8 s |
| `sealClues(0)` | 6,322k           | 7,737k    | 5,412,096 / 5,982,128 | 536,032    | 11.5–12.7 s |

- The largest transaction (7.74M gas) is below half of the per-transaction gas cap (16,777,216) and the HCU stays below
  the limits (20M global, 5M depth). Sealing needs only one step.
- User decryption: about 3.4 s per request. A client should request all four clues in one call.
- Public decryption (`PublicDecryptProbe`): about 22–37 s end to end. That breaks down to `makePubliclyDecryptable`
  12–24 s, the relayer 2.3–4.4 s and `checkSignatures` 7.5–9.3 s.

## Deployed contract

The site plays `DetectivesGame` `0xb81d21AAF6169C43880a8f4c2B5fCdd60f3cEB0d` (deployed from `main` after the spec 002
reviews, 2026-12-13; `../deployments/sepolia.json`, ABI in `../deployments/DetectivesGame.abi.json`). A smoke game of
each mode on it passed; earlier deployments are listed under `previous`.

## Full games on Sepolia (spec 002, 2026-12-13)

On the earlier deployment `0xdCC73347A4bd30Cfb70a89BF4c3Bd28d042B5990` (same code before the last review fixes; gas is
the same on the current one). One game per mode to the end; after the reveal every player's 12 clues and role card
matched the revealed case.

| Call                                     | Gas (Mole / Competition) | HCU global            | HCU depth         |
| ---------------------------------------- | ------------------------ | --------------------- | ----------------- |
| `createTable`                            | 695k                     | 0                     | 0                 |
| `joinTable` (seat 1 / 2)                 | 176k / 635k–743k         | 0                     | 0                 |
| `drawCase`                               | 2,117k / 1,853k          | 4,149,160 / 3,333,128 | 816,032           |
| `sealClues`                              | 7,877k / 6,462k          | 5,982,128 / 5,412,096 | 536,032           |
| `submit` (first two / the closing third) | 919k / 1,729k            | 107,032 / 620,160     | 107,000 / 431,000 |
| `proveRound`                             | 923k                     | 0                     | 0                 |
| `accuse`                                 | 1,368k                   | 295,000               | 263,000           |
| `resolveAccusation`                      | 630k–644k                | 0                     | 0                 |
| `reveal`                                 | 771k / 531k              | 0                     | 0                 |

Client encryption of a submission about 6 s; relayer public decryption about 4.7 s; one full round (sequential, one
client) about 72 s; finality wait before the reveal about 20 minutes. The 2-minute window, 3-minute grace and 25-minute
deadline hold with wide margins (the project's decision log).
