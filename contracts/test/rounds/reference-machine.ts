// Reference state machine of the Mole accusation rounds (T031, spec 001 US5). Plain TypeScript, no FHE:
// it knows the case in the clear and computes round results directly, so it can only be a test oracle.
// Rules: docs/game-rules.md (Modes -> Mole) and the transition table in the Mole design notes 7.7.
// Data model: the design research `Round` (id, state, openedAt, closesAt,
// submissions, result) and `RoundGame` (accusations, accusationsLeft, openings, deadline, outcome).
import type { Action, Actor, Outcome, RoundConfig, RoundState, SubmissionValue } from "./types";

const MAX_OPENINGS = 6;
const CASE_CODES = 64;

interface Round {
  readonly id: number;
  state: RoundState;
  readonly openedAt: number;
  closesAt: number; // C
  readonly values: Map<0 | 1 | 2, number>; // normalised submissions by seat
  result?: 0 | 1 | 2;
  decryptable: boolean;
}

export interface RoundView {
  readonly state: RoundState;
  readonly result?: 0 | 1 | 2;
  readonly submissions: number;
}

export class RoundMachine {
  private readonly rounds: Round[] = [];
  private accLeft: number;
  private result: Outcome = "None";
  /** An annulled round whose wait for the proof covered the deadline (C <= D <= G). */
  private drawAtDeadline = false;
  private readonly archive: number[] = [];
  /** Seats whose cards leaked (research R8); checked by report, at every round close and in finalize. */
  private readonly leaked = new Set<0 | 1 | 2>();

  constructor(private readonly cfg: RoundConfig) {
    this.accLeft = cfg.accusations;
  }

  get outcome(): Outcome {
    return this.result;
  }

  get accusationsLeft(): number {
    return this.accLeft;
  }

  get openings(): number {
    return this.rounds.length;
  }

  get decryptable(): number[] {
    return this.rounds.filter((r) => r.decryptable).map((r) => r.id);
  }

  get archived(): number[] {
    return [...this.archive];
  }

  round(id: number): RoundView | undefined {
    const r = this.rounds[id - 1];
    return r === undefined ? undefined : { state: r.state, result: r.result, submissions: r.values.size };
  }

  /** Applies one action at block time t; returns whether it was accepted (false = reverted). */
  apply(t: number, action: Action): boolean {
    switch (action.kind) {
      case "open":
        return this.open(t, action.by);
      case "submit":
        return this.submit(t, action.by, action.round, action.value, action.game ?? this.cfg.gameId);
      case "close":
        return this.close(t, action.round, action.game ?? this.cfg.gameId);
      case "prove":
        return this.prove(t, action.round, action.valid ?? true, action.game ?? this.cfg.gameId);
      case "annul":
        return this.annul(t, action.round, action.game ?? this.cfg.gameId);
      case "finalize":
        return this.finalize(t);
      case "leak":
        if (!this.isSeat(action.by)) return false;
        this.leaked.add(action.by);
        return true;
      case "report":
        if (this.ended || !this.leaked.has(action.seat)) return false;
        this.penalise();
        return true;
    }
  }

  // ---------------------------------------------------------------------------------------------

  private get ended(): boolean {
    return this.result !== "None";
  }

  private get current(): Round | undefined {
    return this.rounds[this.rounds.length - 1];
  }

  private graceEnd(r: Round): number {
    return r.closesAt + this.cfg.grace; // G = C + grace
  }

  private isSeat(by: Actor): by is 0 | 1 | 2 {
    return by === 0 || by === 1 || by === 2;
  }

  /** The current round, if `game` and `id` name it. */
  private target(game: number, id: number): Round | undefined {
    const r = this.current;
    return game === this.cfg.gameId && r !== undefined && r.id === id ? r : undefined;
  }

  private open(t: number, by: Actor): boolean {
    if (this.ended || !this.isSeat(by) || t >= this.cfg.deadline) return false;
    const r = this.current;
    if (r !== undefined && (r.state === "Open" || r.state === "Waiting")) return false;
    if (this.rounds.length >= MAX_OPENINGS) return false;
    if (this.penalise()) return true;
    this.rounds.push({
      id: this.rounds.length + 1,
      state: "Open",
      openedAt: t,
      closesAt: Math.min(t + this.cfg.window, this.cfg.deadline),
      values: new Map(),
      decryptable: false,
    });
    return true;
  }

  private submit(t: number, by: Actor, id: number, value: SubmissionValue, game: number): boolean {
    const r = this.target(game, id);
    if (this.ended || r === undefined || !this.isSeat(by) || r.state !== "Open" || t >= r.closesAt) return false;
    if (r.values.has(by)) return false;
    if (this.penalise()) return true;
    const normalised = typeof value === "number" && value >= 0 && value < CASE_CODES ? value : CASE_CODES + by;
    r.values.set(by, normalised);
    if (r.values.size === 3) {
      r.closesAt = t; // the third submission closes the round at once
      this.doClose(t, r);
      this.endIfFinal(t);
    }
    return true;
  }

  private close(t: number, id: number, game: number): boolean {
    const r = this.target(game, id);
    if (this.ended || r === undefined || r.state !== "Open" || t < r.closesAt) return false;
    if (this.penalise()) return true;
    this.doClose(t, r);
    this.endIfFinal(t);
    return true;
  }

  /** Closing depends only on the number of submissions and the time. */
  private doClose(t: number, r: Round): void {
    if (r.values.size <= 1) {
      this.resolve(t, r, 0); // 0 or 1 submission: 0 at once, no decryption
    } else if (t < this.graceEnd(r)) {
      r.state = "Waiting";
      r.decryptable = true; // the result handle is made publicly decryptable
    } else {
      this.doAnnul(r); // too late: annulled without publishing the result
    }
  }

  private prove(t: number, id: number, valid: boolean, game: number): boolean {
    const r = this.target(game, id);
    if (this.ended || r === undefined || r.state !== "Waiting" || t >= this.graceEnd(r) || !valid) return false;
    if (this.penalise()) return true;
    this.resolve(t, r, this.computeResult(r));
    this.endIfFinal(t);
    return true;
  }

  private annul(t: number, id: number, game: number): boolean {
    const r = this.target(game, id);
    if (this.ended || r === undefined || r.state !== "Waiting" || t < this.graceEnd(r)) return false;
    if (this.penalise()) return true;
    this.doAnnul(r);
    this.endIfFinal(t);
    return true;
  }

  private finalize(t: number): boolean {
    if (this.ended || t < this.cfg.deadline) return false;
    const r = this.current;
    // Validity first (review 3, P2): a round already waiting within its grace blocks finalize, leak or not.
    if (r !== undefined && r.state === "Waiting" && t < this.graceEnd(r)) return false;
    if (this.penalise()) return true;
    let closedNow = false;
    if (r !== undefined && r.state === "Open") {
      this.doClose(t, r);
      closedNow = true;
    }
    if (r !== undefined && r.state === "Waiting") {
      if (t < this.graceEnd(r)) return closedNow; // the round keeps its right to be resolved
      this.doAnnul(r);
    }
    if (!this.ended) this.result = this.drawAtDeadline ? "TechnicalDraw" : "MoleWin";
    return true;
  }

  /**
   * Owner decision 2026-12-13 (review 002-codex-contract high 1): after the deadline, the transaction
   * that makes the result final ends the game at once (no round open or waiting, no new round possible):
   * technical draw under the narrow rule, otherwise the mole wins. A later leak changes nothing.
   */
  private endIfFinal(t: number): void {
    if (this.ended || t < this.cfg.deadline) return;
    const r = this.current;
    if (r !== undefined && (r.state === "Open" || r.state === "Waiting")) return;
    this.result = this.drawAtDeadline ? "TechnicalDraw" : "MoleWin";
  }

  /**
   * Every action that changes the game (open, submit, close, prove, annul, finalize, report) first checks
   * that it is valid, then applies any pending leak penalty instead of its own effect. So the winner
   * depends only on when a leak happened, never on the order of the calls that follow it (review
   * 001-codex-contract-2, high 1).
   *
   * Leak penalty (Mole mode): only the mole leaked -> honest win; only honest seats leaked -> mole win;
   * both -> technical draw. Returns false when nothing leaked.
   */
  private penalise(): boolean {
    if (this.leaked.size === 0) return false;
    const moleLeaked = this.leaked.has(this.cfg.moleSeat);
    if (moleLeaked && this.leaked.size === 1) this.result = "HonestWin";
    else if (!moleLeaked) this.result = "MoleWin";
    else this.result = "TechnicalDraw";
    return true;
  }

  /** The single public value of a round: 0 no agreement, 1 agreement and correct, 2 agreement and wrong. */
  private computeResult(r: Round): 0 | 1 | 2 {
    const v = [...r.values.values()];
    const counts = new Map<number, number>();
    for (const x of v) counts.set(x, (counts.get(x) ?? 0) + 1);
    const agreed = [...counts.entries()].find(([, n]) => n >= 2);
    if (agreed === undefined) return 0;
    return agreed[0] === this.cfg.caseCode ? 1 : 2;
  }

  private resolve(_t: number, r: Round, result: 0 | 1 | 2): void {
    r.state = "Resolved";
    r.result = result;
    if (result === 1) {
      this.result = "HonestWin";
      return;
    }
    if (result === 2) {
      this.accLeft -= 1;
      this.archive.push(r.id);
    }
    if (this.accLeft === 0) this.result = "MoleWin";
    else if (r.id === MAX_OPENINGS) this.result = "MoleWin"; // the 6th opening ended with 0 or 2
  }

  private doAnnul(r: Round): void {
    r.state = "Annulled";
    if (r.id === MAX_OPENINGS) {
      this.result = "TechnicalDraw"; // the 6th opening annulled: draw, even before the deadline
      return;
    }
    const d = this.cfg.deadline;
    if (r.closesAt <= d && d <= this.graceEnd(r)) this.drawAtDeadline = true;
  }
}
