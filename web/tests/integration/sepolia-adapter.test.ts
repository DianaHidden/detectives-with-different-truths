// Spec 003 req. 2, 8, 18, 24: the Sepolia adapter against the deployed DetectivesGame with the Node relayer SDK.
// Three fresh wallets (funded from the drip wallet, refunded at the end) seat, deal, decrypt their own cards,
// accuse with a fresh encrypted input and post the proof. Chain id 11155111 is checked before anything is sent.
import { createInstance, SepoliaConfig } from "@zama-fhe/relayer-sdk/node";
import {
  createPublicClient,
  createWalletClient,
  http,
  parseEther,
  type Address,
  type Hex,
  type PublicClient,
  type WalletClient,
} from "viem";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { deployment } from "@/chain/deployment";
import { ContractError } from "@/chain/errors";
import { SepoliaAdapter, seatsFromReceipt, type SeatSource } from "@/chain/sepolia/adapter";
import { createFhe, type Fhe, type RelayerInstance } from "@/chain/sepolia/fhe";
import { AccState, GameState, Mode, Outcome, RoundState } from "@/game/constants";
import { newInviteKey } from "@/game/invite";

const rpc = () => http(process.env.SEPOLIA_RPC_URL);
let pub: PublicClient;
let fhe: Fhe;
const players: PrivateKeyAccount[] = [0, 1, 2].map(() => privateKeyToAccount(generatePrivateKey()));
const walletOf = (a: PrivateKeyAccount): WalletClient =>
  createWalletClient({ account: a, chain: sepolia, transport: rpc() });
// Stands in for the server's seats mirror (/api/seats): it reads confirmed seating receipts.
const mirror = new Map<
  string,
  { seats: [Address | null, Address | null, Address | null]; createdBlock: bigint | null }
>();
const seatSource: SeatSource = {
  async get(tableId) {
    return mirror.get(tableId.toString()) ?? null;
  },
  async record(_tableId, tx) {
    const receipt = await pub.getTransactionReceipt({ hash: tx });
    for (const f of seatsFromReceipt(receipt, deployment.address as Address)) {
      const k = mirror.get(f.tableId.toString()) ?? { seats: [null, null, null], createdBlock: null };
      k.seats[f.seat] = f.player;
      if (f.created) k.createdBlock = f.block;
      mirror.set(f.tableId.toString(), k);
    }
  },
};
const adapterFor = (a: PrivateKeyAccount | null) =>
  new SepoliaAdapter({
    publicClient: pub,
    wallet: async () => (a === null ? null : walletOf(a)),
    fhe: async () => fhe,
    seatSource,
  });

beforeAll(async () => {
  pub = createPublicClient({ chain: sepolia, transport: rpc() }) as PublicClient;
  expect(await pub.getChainId()).toBe(11155111);
  const instance = (await createInstance({
    ...SepoliaConfig,
    network: process.env.SEPOLIA_RPC_URL!,
  })) as unknown as RelayerInstance;
  fhe = createFhe(instance, deployment.address as Address);
  const drip = createWalletClient({
    account: privateKeyToAccount(process.env.DRIP_WALLET_PRIVATE_KEY as Hex),
    chain: sepolia,
    transport: rpc(),
  });
  for (const p of players)
    await pub.waitForTransactionReceipt({
      hash: await drip.sendTransaction({ to: p.address, value: parseEther("0.01") }),
    });
});

afterAll(async () => {
  const drip = privateKeyToAccount(process.env.DRIP_WALLET_PRIVATE_KEY as Hex).address;
  for (const p of players) {
    const bal = await pub.getBalance({ address: p.address });
    const fees = await pub.estimateFeesPerGas();
    const fee = 21_000n * fees.maxFeePerGas;
    if (bal > fee * 2n) {
      const hash = await walletOf(p).sendTransaction({
        account: p,
        chain: sepolia,
        to: drip,
        value: bal - fee,
        gas: 21_000n,
        maxFeePerGas: fees.maxFeePerGas,
        maxPriorityFeePerGas: fees.maxPriorityFeePerGas,
      });
      await pub.waitForTransactionReceipt({ hash });
    }
  }
});

describe("Sepolia adapter", () => {
  let id: bigint;

  it("creates a table and seats players through their invite keys; seats are readable before the table is full", async () => {
    const [a, b, c] = players.map(adapterFor);
    const k1 = newInviteKey();
    const k2 = newInviteKey();
    id = await a!.createTable({
      mode: Mode.Competition,
      timerSeconds: 600,
      accusations: 2,
      signer1: k1.signer,
      signer2: k2.signer,
    });
    await b!.joinTable(id, 1, k1.key);
    const half = await adapterFor(null).getGame(id);
    expect(half!.table.seats).toEqual([players[0]!.address, players[1]!.address, null]);
    expect(half!.state).toBe(GameState.None);
    await expect(c!.joinTable(id, 2, k1.key)).rejects.toEqual(new ContractError("BadInvite"));
    expect(await c!.delegations(players[2]!.address, [players[0]!.address, players[1]!.address])).toEqual([]);
    await c!.joinTable(id, 2, k2.key);
    await a!.drawCase(id);
    await a!.sealClues(id);
    const g = await a!.getGame(id);
    expect(g!.state).toBe(GameState.Active);
    expect(g!.table.seats).toEqual(players.map((p) => p.address));
    expect(g!.deadline - g!.activeAt).toBe(600);
  });

  it("decrypts my own four clues with one permit", async () => {
    const mine = await adapterFor(players[1]!).decryptMyCards(id);
    expect(mine.seat).toBe(1);
    expect(mine.clues.map((c) => c.slot)).toEqual([4, 5, 6, 7]);
    for (const c of mine.clues) expect(c.mask.toString(2).replace(/0/g, "")).toHaveLength(2);
    expect(mine.roleCard).toBeNull();
  });

  it("accuses with a fresh encrypted input and anyone posts the proof", async () => {
    await adapterFor(players[0]!).accuse(id, { suspect: 0, tool: 0, room: 0 });
    const pending = await adapterFor(null).getGame(id);
    expect(pending!.accusations).toEqual([
      expect.objectContaining({ accusationId: 1, seat: 0, state: AccState.Pending, correct: null }),
    ]);
    await adapterFor(players[2]!).resolveAccusation(id, 1);
    const g = await adapterFor(null).getGame(id);
    const acc = g!.accusations[0]!;
    expect(acc.state).toBe(AccState.Resolved);
    if (acc.correct) expect(g!.winnerSeat).toBe(0);
    else expect(g!.eliminated & 1).toBe(1);
  });

  it("lists the card grants in the access log, all at the table", async () => {
    const log = await adapterFor(null).accessLog(id);
    const cards = log.filter((e) => e.kind === "Allowed");
    expect(cards.length).toBeGreaterThanOrEqual(12);
    expect(new Set(cards.map((e) => e.handleLabel)).size).toBe(12);
    expect(cards.every((e) => e.atTable)).toBe(true);
  });

  it("reads a revealed game: the case and the false slot in range", async () => {
    let revealedId: bigint | null = null;
    for (let t = 1n; t <= 5n && revealedId === null; t++) {
      const g = await adapterFor(null).getGame(t);
      if (g?.revealed) revealedId = t;
    }
    expect(revealedId).not.toBeNull();
    const g = await adapterFor(null).getGame(revealedId!);
    const r = g!.revealed!;
    expect([r.suspect, r.tool, r.room].every((v) => v >= 0 && v <= 3)).toBe(true);
    expect(r.falseSlot).toBeGreaterThanOrEqual(0);
    expect(r.falseSlot).toBeLessThan(12);
    if (g!.table.mode === Mode.Mole) expect([0, 1, 2]).toContain(r.moleSeat);
  });
});

describe("Sepolia adapter, Mole mode (spec 003 req. 15-16)", () => {
  // Constitution principle I: no process may hold the case before the end. This process controls all three test
  // wallets, so it decrypts nothing here; the round uses values chosen in advance
  //.
  it("plays a Mole round with encrypted submissions to a public result", async () => {
    const [a, b, c] = players.map(adapterFor);
    const k1 = newInviteKey();
    const k2 = newInviteKey();
    const id = await a!.createTable({
      mode: Mode.Mole,
      timerSeconds: 1500,
      accusations: 2,
      signer1: k1.signer,
      signer2: k2.signer,
    });
    await b!.joinTable(id, 1, k1.key);
    await c!.joinTable(id, 2, k2.key);
    await a!.drawCase(id);
    await a!.sealClues(id);

    // No role card is decrypted before the game ends: the mole's card is the case. Role cards are checked against the case after reveal in the contract tests and the smoke game.
    const g0 = await adapterFor(null).getGame(id);
    expect(g0!.state).toBe(GameState.Active);

    await b!.openRound(id);
    const guess = { suspect: 0, tool: 0, room: 0 } as const; // chosen in advance, not from any card
    await a!.submit(id, 1, guess);
    await b!.submit(id, 1, guess);
    await c!.submit(id, 1, "pass"); // the third submission closes the round
    let g = await adapterFor(null).getGame(id);
    expect(g!.rounds[0]!.state).toBe(RoundState.Waiting);
    expect(g!.rounds[0]!.submittedMask).toBe(7);
    await c!.proveRound(id, 1);
    g = await adapterFor(null).getGame(id);
    const result = g!.rounds[0]!.result;
    expect([0, 1, 2]).toContain(result);
    if (result === 1) expect(g!.outcome).toBe(Outcome.HonestWin);
    else expect(g!.state).toBe(GameState.Active);
    if (result === 2) expect(g!.accusationsLeft).toBe(1);
  });
});
