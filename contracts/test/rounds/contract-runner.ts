// T012 (spec 002, US2): runs the round catalogue (transitions.cases.ts, shared with the reference machine)
// against DetectivesGameHarness. Research R7, R11, R12.
// - Each run gets a fresh Mole table on the shared harness with the case's own deadline, N and a
//   made-up case (code 0 = suspect 0, tool 0, room 0) and mole seat (constitution 1.5.0, principle I).
// - Every step is a transaction at activeAt + t. Acceptance is checked per step.
// - "Play phase": the state at the end of the steps (outcome, accusations, openings, rounds, public
//   result handles, archived count).
// - "Reveal phase" (once the game ended): mine 96 blocks, reveal, settleLeak for leak endings, then
//   compare the outcome and the newly public set.
import type { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { expect } from "chai";
import { ethers } from "hardhat";

import type { DetectivesGameHarness } from "../../types";
import { aclAddress } from "../helpers/game";
import {
  MODE,
  OUTCOME,
  ROUND,
  STATE,
  type Deployed,
  type Players,
  encrypt8,
  isPublic,
  mineToFinal,
  publicProof,
  setNextTime,
  startTable,
  wait,
} from "../helpers/table";
import type { Action, Outcome, RoundConfig, Run, RoundState, SubmissionValue } from "./types";

const OUTCOME_NAME: Readonly<Record<number, Outcome>> = {
  [OUTCOME.None]: "None",
  [OUTCOME.HonestWin]: "HonestWin",
  [OUTCOME.MoleWin]: "MoleWin",
  [OUTCOME.TechnicalDraw]: "TechnicalDraw",
};
const ROUND_NAME: Readonly<Record<number, RoundState>> = {
  [ROUND.Open]: "Open",
  [ROUND.Waiting]: "Waiting",
  [ROUND.Resolved]: "Resolved",
  [ROUND.Annulled]: "Annulled",
};
const PASS_VALUE = 200;
const ACL_ABI = ["function allow(bytes32 handle, address account)"];

export interface RunnerPlayers {
  readonly game1: Players;
  /** Three other signers, seated in the second game used by cross-game cases (RT-07). */
  readonly game2: Players;
}

function popcount(n: number): number {
  let c = 0;
  for (let b = 0; b < 8; b++) if ((n >> b) & 1) c++;
  return c;
}

function usesSecondGame(run: Run): boolean {
  return run.steps.some((s) => "game" in s.action && s.action.game !== undefined && s.action.game !== 1);
}

/** Second active game with round 1 waiting for its proof (so a cross-game proof reaches checkSignatures). */
async function secondGame(h: Deployed<DetectivesGameHarness>, p: Players): Promise<bigint> {
  const { gameId } = await startTable(h, p, MODE.Mole, {
    timer: 100_000,
    madeUpCase: { suspect: 1, tool: 1, room: 1, moleSeat: 0 },
  });
  await wait(h.contract.connect(p.detectives[0]).openRound(gameId));
  for (const seat of [0, 1, 2] as const) {
    const signer = p.detectives[seat];
    const enc = await encrypt8(h.address, signer, 5);
    await wait(h.contract.connect(signer).submit(gameId, 1, enc.handle, enc.proof));
  }
  return gameId;
}

export interface RunResult {
  readonly gameId: bigint;
}

/** Runs one catalogue run; asserts the play phase and, if the game ended, the reveal phase. */
export async function runOnContract(
  h: Deployed<DetectivesGameHarness>,
  players: RunnerPlayers,
  cfg: RoundConfig,
  run: Run,
  label: string,
): Promise<RunResult> {
  const other = usesSecondGame(run) ? await secondGame(h, players.game2) : undefined;
  const { gameId } = await startTable(h, players.game1, MODE.Mole, {
    timer: cfg.deadline,
    accusations: cfg.accusations,
    madeUpCase: { suspect: 0, tool: 0, room: 0, moleSeat: cfg.moleSeat },
  });
  if (cfg.caseCode !== 0) throw new Error("the runner sets case code 0 (catalogue default)");
  const [activeAt, deadline] = await h.contract.timingOf(gameId);
  expect(Number(deadline - activeAt), `${label}: deadline - activeAt`).to.equal(cfg.deadline);
  const acl = await aclAddress(h.address);

  const actor = (by: number): HardhatEthersSigner => {
    if (by === -1) return players.game1.outsider;
    const d = players.game1.detectives[by];
    if (d === undefined) throw new Error(`actor ${by}`);
    return d;
  };
  const target = (game: number | undefined): bigint => {
    if (game === undefined || game === 1) return gameId;
    if (other === undefined) throw new Error("second game missing");
    return other;
  };

  for (const [i, step] of run.steps.entries()) {
    const at = Number(activeAt) + step.t;
    let ok = true;
    try {
      await perform(h, acl, gameId, target, actor, step.action, at);
    } catch (error: unknown) {
      if (error instanceof Error && /no receipt|actor|second game/.test(error.message)) throw error;
      ok = false;
    }
    expect(ok, `${label}: step ${i} (t=${step.t} ${JSON.stringify(step.action)})`).to.equal(step.ok);
  }

  await checkPlay(h, gameId, acl, run, label);
  if (Number(await h.contract.stateOf(gameId)) === STATE.Ended) await checkReveal(h, gameId, acl, run, label);
  return { gameId };
}

async function perform(
  h: Deployed<DetectivesGameHarness>,
  acl: string,
  gameId: bigint,
  target: (game: number | undefined) => bigint,
  actor: (by: number) => HardhatEthersSigner,
  a: Action,
  at: number,
): Promise<void> {
  const c = h.contract;
  switch (a.kind) {
    case "open":
      await setNextTime(at);
      await wait(c.connect(actor(a.by)).openRound(target(undefined)));
      return;
    case "submit": {
      const signer = actor(a.by);
      const value = a.value === "pass" ? PASS_VALUE : (a.value as Exclude<SubmissionValue, "pass">);
      const enc = await encrypt8(h.address, signer, value);
      await setNextTime(at);
      await wait(c.connect(signer).submit(target(a.game), a.round, enc.handle, enc.proof));
      return;
    }
    case "close":
      await setNextTime(at);
      await wait(c.connect(actor(a.by)).closeRound(target(a.game), a.round));
      return;
    case "prove": {
      // The proof always comes from this game's round; `game` only names where it is sent.
      const [state] = await c.roundOf(gameId, a.round);
      let abi = "0x";
      let proof = "0x";
      if (Number(state) === ROUND.Waiting) {
        const p = await publicProof(await c.roundResultHandle(gameId, a.round));
        abi = a.valid === false ? ethers.AbiCoder.defaultAbiCoder().encode(["uint8"], [(p.clear + 1n) % 3n]) : p.abi;
        proof = p.proof;
      }
      await setNextTime(at);
      await wait(c.connect(actor(a.by)).proveRound(target(a.game), a.round, abi, proof));
      return;
    }
    case "annul":
      await setNextTime(at);
      await wait(c.connect(actor(a.by)).annulRound(target(a.game), a.round));
      return;
    case "finalize":
      await setNextTime(at);
      await wait(c.connect(actor(a.by)).finalize(gameId));
      return;
    case "leak": {
      // The seat grants its first clue to the next seat (a direct, detectable leak).
      const seat = a.by;
      if (seat === -1) throw new Error("a non-seated actor cannot leak a card");
      const clue = await c.clueHandle(gameId, seat * 4);
      const next = actor((seat + 1) % 3);
      const aclAsSeat = new ethers.Contract(acl, ACL_ABI, actor(seat));
      await setNextTime(at);
      await wait(aclAsSeat.getFunction("allow")(clue, next.address));
      return;
    }
    case "report":
      await setNextTime(at);
      await wait(c.connect(actor(a.by)).reportLeak(gameId, a.seat));
      return;
  }
}

async function checkPlay(
  h: Deployed<DetectivesGameHarness>,
  gameId: bigint,
  acl: string,
  run: Run,
  label: string,
): Promise<void> {
  const e = run.expect;
  const c = h.contract;
  const [openings, accLeft] = await c.roundsOf(gameId);
  const [leakMask] = await c.leaksOf(gameId);
  const leakEnding = Number(leakMask) !== 0;
  if (e.outcome !== undefined && !leakEnding) {
    expect(OUTCOME_NAME[Number(await c.outcomeOf(gameId))], `${label}: outcome`).to.equal(e.outcome);
  }
  if (e.outcome === "None") expect(Number(await c.stateOf(gameId)), `${label}: still Active`).to.equal(STATE.Active);
  if (e.accusationsLeft !== undefined)
    expect(Number(accLeft), `${label}: accusations left`).to.equal(e.accusationsLeft);
  if (e.openings !== undefined) expect(Number(openings), `${label}: openings`).to.equal(e.openings);
  for (const [id, want] of Object.entries(e.rounds ?? {})) {
    const [state, , , mask, clear] = await c.roundOf(gameId, Number(id));
    expect(ROUND_NAME[Number(state)], `${label}: round ${id} state`).to.equal(want.state);
    if (want.result !== undefined) expect(Number(clear), `${label}: round ${id} result`).to.equal(want.result);
    if (want.submissions !== undefined) {
      expect(popcount(Number(mask)), `${label}: round ${id} submissions`).to.equal(want.submissions);
    }
  }
  if (e.decryptable !== undefined) {
    const got: number[] = [];
    for (let id = 1; id <= Number(openings); id++) {
      const handle = await c.roundResultHandle(gameId, id);
      if (handle !== ethers.ZeroHash && (await isPublic(acl, handle))) got.push(id);
    }
    expect(got, `${label}: publicly decryptable round results`).to.deep.equal([...e.decryptable]);
  }
  if (e.archived !== undefined) {
    expect((await c.archivedTriples(gameId)).length, `${label}: archived triples`).to.equal(e.archived.length);
  }
}

async function checkReveal(
  h: Deployed<DetectivesGameHarness>,
  gameId: bigint,
  acl: string,
  run: Run,
  label: string,
): Promise<void> {
  const c = h.contract;
  const [s, t, r] = await c.caseHandles(gameId);
  const revealed = [s, t, r, await c.falseSlotHandle(gameId), await c.moleSeatHandle(gameId)];
  const archived = [...(await c.archivedTriples(gameId))];
  for (const handle of [...revealed, ...archived]) {
    expect(await isPublic(acl, handle), `${label}: public before reveal`).to.equal(false);
  }
  await expect(c.reveal(gameId), `${label}: reveal before finality`).to.be.revertedWithCustomError(c, "NotFinal");
  await mineToFinal();
  await wait(c.reveal(gameId));
  for (const handle of [...revealed, ...archived]) {
    expect(await isPublic(acl, handle), `${label}: public after reveal`).to.equal(true);
  }
  const [leakMask] = await c.leaksOf(gameId);
  if (Number(leakMask) !== 0) {
    const p = await publicProof(await c.moleSeatHandle(gameId));
    await wait(c.settleLeak(gameId, p.abi, p.proof));
  }
  if (run.expect.outcome !== undefined) {
    expect(OUTCOME_NAME[Number(await c.outcomeOf(gameId))], `${label}: final outcome`).to.equal(run.expect.outcome);
  }
}
