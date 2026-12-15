# Detectives with different truths

A three-player deduction game where the secret is kept by cryptography, not by a trusted host. It runs on
[Zama FHEVM](https://docs.zama.org/protocol) on the Ethereum Sepolia test network.

**Play:** https://00whodunit.xyz. Free test ETH, no real money. Rules in plain words:
https://00whodunit.xyz/how-to-play

## The game in one minute

- A crime: one of 4 suspects, with one of 4 tools, in one of 4 rooms (64 possible cases).
- Three detectives each get 4 private clues ("The tool is the rope or the bolt cutter"). Exactly one of the 12 clues
  is false. Its position stays encrypted (in Mole mode the mole knows the case and can spot the false clue if it is
  theirs).
- Talk in the table chat, compare, doubt, bluff, then accuse.
- **Competition:** the first correct accusation wins; a wrong one puts you out.
- **Mole:** one detective is secretly the mole and knows the case; the honest two win if they agree on the right
  answer in a round before the accusations, the rounds or the time run out.

## How the privacy works: a sealed envelope nobody can open

The contract draws the case and keeps it **encrypted** (fully homomorphic encryption). Think of a sealed envelope that
the contract can still reason about without opening it:

- It computes each detective's clues from the sealed case, still sealed, and lets **only that detective** unseal
  their own four, in their own browser.
- **Competition:** an accusation is sealed in the accuser's browser. The contract compares it with the sealed case
  and makes public only "correct" or "incorrect"; the guessed triple is never revealed, not even after the game.
- **Mole:** the mole's role card holds the case, so the mole knows it from the start. In each round every detective
  submits a sealed guess or a pass; only the round's result is public (0 no two agree, 1 two agree and are right,
  2 two agree and are wrong). After the game the mole's seat and the agreed wrong triple of every round whose
  result 2 was applied are revealed; if only two detectives submitted in such a round, everyone then knows both of
  their guesses. (A round whose result was made decryptable but not proven in time is normally annulled: its triple is
  not archived, though its result, once decryptable, stays decryptable. A round closed too late gets no public result
  at all.)
- The case and the false clue are opened publicly about 20 minutes after the end, once the chain can no longer undo
  the ending. The site's servers never hold your clues and never sign game actions for you; encryption and
  decryption of your own cards happen in your browser. The chat is ordinary text and **not** encrypted.

Details: `docs/privacy-model.md`.

## Honest limits

- What everyone can see: how many accusations were made and their results; in Mole mode, who submitted in each round
  and when, and each round's result; after the game, what is listed above.
- Players can share or lie about their clues in chat; showing your screen gives your cards away. That is the game.
- **Silent signing:** the game wallet (a Privy embedded wallet) signs game transactions and the decryption permit
  without a confirmation window. A compromised site could therefore have it sign other Sepolia transactions without
  you noticing; it only ever holds free test ETH. Your own wallet (MetaMask etc.) still asks you each time. The
  decryption permit is kept in the browser tab for up to a day and erased at logout.
- The contract catches direct on-chain leaks of a card (publishing it, giving another seat access, delegating
  decryption to another seat) and penalises them. It does not catch a derived value published by a wallet with code,
  a delegation made and revoked between two checks, or access given to an address outside the table.
- The results screen lists the access grants and delegations it finds for the game's cards, read from the chain since
  the table was created (or a recent window when that block is unknown). A delegation made earlier may be missing.
  An empty list is not proof that nobody else has access.
- Decryption relies on Zama's relayer and threshold key management (a set of nodes that must cooperate). If the
  public decryption needed after a Mole leak is never available, that game stays without a winner.
- Two accounts of one person can sit at one table through a forwarded invite link; the contract cannot tell people
  apart.
- Test network only, not audited.

## How to play

Open the site, log in with an email (a game wallet is made for you), create a table, and send each of two friends
their own invite link. A new wallet usually gets a little free test ETH automatically, once per address and within a
daily limit; if that is used up, any public Sepolia faucet works. The game starts when all three are seated. Rules:
`docs/game-rules.md` (authoritative) or the site's "How to play" page.

## Deployed

- Site: https://00whodunit.xyz
- Contract `DetectivesGame` on Sepolia: `0xb81d21AAF6169C43880a8f4c2B5fCdd60f3cEB0d`, source verified on
  [Etherscan](https://sepolia.etherscan.io/address/0xb81d21AAF6169C43880a8f4c2B5fCdd60f3cEB0d#code)
  (`deployments/sepolia.json`).

## Run it locally

```sh
cd web
npm ci
npm run dev:stub   # no keys: three tabs on one machine play against an in-browser stand-in for the contract
npm run dev        # live: Privy login, Sepolia, Supabase chat; reads the variables listed in web/.env.example
```

Contracts: `cd contracts && npm ci && npx hardhat test` (mock FHE). More in `contracts/README.md` and
`web/README.md`.

## Documents

- Rules: `docs/game-rules.md` · Privacy: `docs/privacy-model.md` · Clue scheme: `docs/clue-scheme.md`
- Architecture: `docs/architecture.md` · Testing: `docs/testing.md`

## License

MIT (`LICENSE`).

This project is not audited, endorsed or operated by Zama.
