// "Every player acts alone" (spec 003 req. 16, 17, 22; research R6): the action any open site should take now.
// Several sites may try the same action; the losers get WrongState (or NotFinal) and ignore it.
import type { Address } from "viem";

import { ContractError } from "@/chain/errors";
import type { GameView } from "@/chain/types";

import { AccState, GameState, Mode, Outcome, RoundState } from "./constants";
import { sameAddress } from "./names";

export type AutoKind = "close" | "prove" | "annul" | "resolve" | "cancel" | "finalize" | "reveal" | "settle";

export interface AutoAction {
  kind: AutoKind;
  id: number; // round id or accusation id; 0 when not needed
  key: string; // identifies one attempt target
}

const act = (kind: AutoKind, id = 0): AutoAction => ({ kind, id, key: id === 0 ? kind : `${kind}:${id}` });

export function dueAction(g: GameView, me: Address | undefined): AutoAction | null {
  if (g.state === GameState.Ended) {
    if (g.outcome === Outcome.Abandoned) return null;
    if (g.revealed === null) return g.currentBlock >= g.revealableAt ? act("reveal") : null;
    if (g.table.mode === Mode.Mole && g.outcome === Outcome.None && g.leakMask !== 0) return act("settle");
    return null;
  }
  if (g.state !== GameState.Active || !g.table.seats.some((s) => sameAddress(s, me))) return null;

  if (g.table.mode === Mode.Mole) {
    const r = g.rounds[g.rounds.length - 1];
    if (r !== undefined && r.state === RoundState.Open) return g.now >= r.closesAt ? act("close", r.roundId) : null;
    if (r !== undefined && r.state === RoundState.Waiting) {
      return g.now < (r.graceEndsAt ?? 0) ? act("prove", r.roundId) : act("annul", r.roundId);
    }
    return g.now >= g.deadline ? act("finalize") : null;
  }

  const a = g.accusations[g.accusations.length - 1];
  if (a !== undefined && a.state === AccState.Pending) {
    return g.now < a.madeAt + g.graceSeconds ? act("resolve", a.accusationId) : act("cancel", a.accusationId);
  }
  return g.now >= g.deadline ? act("finalize") : null;
}

/**
 * The chain time (seconds) by which a time-critical action must be mined, and how much of that time to keep for
 * the relayer and the transactions. Missing it would turn a won round or a correct accusation into an annulment or
 * a cancellation:
 * - "prove" and "resolve": the end of the proof grace (one transaction after the public decryption);
 * - "close" of a round with at least two submissions: its proof is due by the same end, closesAt + grace, so the
 *   close and the proof both have to fit.
 */
export function actionDeadline(g: GameView, a: AutoAction): { at: number; reserveMs: number } | null {
  if (a.kind === "prove") {
    const at = g.rounds.find((r) => r.roundId === a.id)?.graceEndsAt;
    return at == null ? null : { at, reserveMs: 90_000 };
  }
  if (a.kind === "close") {
    const r = g.rounds.find((x) => x.roundId === a.id);
    if (r === undefined) return null;
    const submissions = [0, 1, 2].filter((s) => (r.submittedMask >> s) & 1).length;
    return submissions >= 2 ? { at: r.closesAt + g.graceSeconds, reserveMs: 150_000 } : null;
  }
  if (a.kind === "resolve") {
    const acc = g.accusations.find((x) => x.accusationId === a.id);
    return acc === undefined ? null : { at: acc.madeAt + g.graceSeconds, reserveMs: 90_000 };
  }
  return null;
}

/**
 * How long a site waits before sending a due action: the creator's site at once, the others `fallbackMs` after the
 * action became due, but never so long that a proof would miss its grace.
 */
export function fallbackWait(opts: {
  leader: boolean;
  fallbackMs: number;
  dueForMs: number;
  deadline: { at: number; reserveMs: number } | null;
  now: number;
}): number {
  if (opts.leader) return 0;
  const wait = Math.max(0, opts.fallbackMs - opts.dueForMs);
  if (opts.deadline === null) return wait;
  return Math.min(wait, Math.max(0, (opts.deadline.at - opts.now) * 1000 - opts.deadline.reserveMs));
}

export function isRace(e: unknown): boolean {
  return (
    e instanceof ContractError &&
    (e.errorName === "WrongState" || e.errorName === "NotFinal" || e.errorName === "WalletChanged")
  );
}

/** The table creator's site acts first; the other sites only after `fallbackMs`, if the action is still due. */
export function isLeader(g: GameView, me: Address | undefined): boolean {
  return sameAddress(g.table.creator, me);
}
