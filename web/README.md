# Web app: Detectives with different truths (spec 003)

Next.js App Router, TypeScript strict. Sepolia testnet only.

Every screen talks to the chain through one `GameAdapter` (`src/chain/types.ts`), with login (`src/auth/`) and chat
(`src/chat/`) behind interfaces too. Each has a **stub** for development: it plays the rules on made-up data in the
browser and shares state between tabs, so three tabs can play a whole game without any keys. The stub is never built
for production.

## Commands

```sh
npm ci
npm run dev:stub          # stub adapter, http://localhost:3000; open three tabs, pick Alice, Bob, Carol
npm run dev               # live site: Privy, Sepolia, Supabase (reads the root .env)

npm run check             # lint, types and unit/component tests: seconds, run after every change
npm run test:build        # slow (about a minute): a real production build contains no stub module
npm run e2e               # Playwright: three tabs play both modes against the stub
npm run check:stage       # all of the above, before committing a stage
npm run test:integration  # minutes, real Supabase and Sepolia: drip, chat RLS, the Sepolia adapter (milestones only)
npm run migrate           # applies ../supabase/migrations in session mode
```

`npm run prepare-assets` (run automatically before dev, build and tests) copies `../assets/illustrations/` to
`public/assets/` unchanged and generates `src/chain/abi.ts` and `src/chain/deployment.ts` from `../deployments/`.

Environment variables: `.env.example` (names only). Only `NEXT_PUBLIC_*` reach the browser.
