# Testing

## Contracts (`contracts/`)

- `npx hardhat test`: privacy, solvability, fairness, rules and both modes against the mock FHE runtime, including
  the case catalogue run against a reference model.
- The clue scheme is checked exhaustively in plain code first (`tools/clue-scheme`): every case, every draw and every
  position of the false clue (`docs/clue-scheme.md`).
- `scripts/`: deployment and a Sepolia smoke game with three test accounts (chain id 11155111 checked first).

## Web (`web/`)

- First `npm ci` and `npm run prepare-assets` (copies the illustrations and generates the typed ABI and deployment
  files, which are not in git; `npm test`, `npm run dev` and `npm run build` also run it).
- `npm run check`: lint, types, unit and component tests (Vitest, jsdom) on the in-browser stub.
- `npm run check:stage`: the above, a real production build that must not contain the stub, and two Playwright games
  (Mole and Competition) with three players in three tabs.
- `npm run test:integration`: against the real Supabase project and Sepolia (drip limits, chat row-level security with
  an outsider, the Sepolia adapter in both modes). Reads the root `.env`; no process ever decrypts more than one
  player's own cards before a game ends.

## Reviews

Each feature branch was reviewed adversarially by a second model before merging.
