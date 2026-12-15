# Architecture

```
Browser (Next.js app, web/)
  ├─ Privy login → wallet (game wallet = Privy embedded EOA, or the player's own wallet)
  ├─ Zama relayer SDK: encrypts inputs, decrypts the player's own cards (user decryption), public decryption proofs
  ├─ viem → Sepolia RPC: reads the game, sends the player's transactions
  └─ Supabase: table chat (Realtime + row-level security), signed in with Sign in with Web3
Server routes (Vercel functions)
  ├─ /api/seats  mirrors who sits where from contract receipts and views (chat access, early seat display)
  └─ /api/drip   sends a small amount of Sepolia test ETH once per address (Privy token, daily cap)
Sepolia
  └─ DetectivesGame (contracts/): case, clues, role cards, accusations, Mole rounds, leaks, reveal
```

## Where the secrets live

- The case, the clues and the role cards exist only as FHE ciphertexts on chain. ACL rights let only a card's owner
  decrypt it (user decryption with an EIP-712 permit signed in their browser).
- Values that may become public are first made publicly decryptable by the contract; anyone then asks the relayer
  for the clear value and a decryption proof. The contract checks that proof on chain (`FHE.checkSignatures`) only
  where it acts on the value: accusation results, Mole round results and the mole seat in `settleLeak`. The case,
  the false clue and the archived triples after the end are read from the relayer and shown by the site; the
  contract does not use them, so it does not check a proof for them.
- No server holds a game secret or signs game actions for a player. The servers do hold credentials: the Privy app
  secret (to read the user's linked wallets from the Privy API; the login token itself is checked against Privy's
  public keys), the Supabase secret key (the seat mirror and the
  drip records), a private Sepolia RPC URL, and the drip wallet's key (it signs only test-ETH transfers).

## Key modules

- `contracts/contracts/DetectivesGame.sol`: the game; `CaseAndClues` logic from spec 001.
- `web/src/chain/sepolia/adapter.ts`: the `GameAdapter` for Sepolia (reads, transactions, decryption);
  `web/src/chain/stub/`: the same interface on made-up data for development and tests.
- `web/src/auth/privy.ts`: login and the active wallet (the seated wallet wins at its table; quiet mode).
- `web/src/chat/supabase.ts`: chat sessions per login, in tab memory only.
- `web/src/hooks/useAutoActions.ts`, `web/src/game/auto-actions.ts`: every player's site closes rounds, posts proofs
  and reveals by itself, the table creator's site first.
- `web/src/components/private-images.ts`: card pictures from one fixed download, so no request depends on a secret.

## Decisions
