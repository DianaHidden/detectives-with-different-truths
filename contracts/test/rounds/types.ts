// Types shared by the round state-transition catalogue (transitions.cases.ts), the reference state
// machine (reference-machine.ts) and, in spec 002, the contract runner. Source of truth for the rules:
// docs/game-rules.md (Mole) and the Mole design notes 7.7
// (`Round`, `RoundGame`).

/** Seat 0..2 of a seated detective; -1 = an address that is not seated at this table. */
export type Actor = 0 | 1 | 2 | -1;

/** Submission: a case code 0..63, "pass", or any other byte (treated as a pass). */
export type SubmissionValue = number | "pass";

export type Action =
  | { readonly kind: "open"; readonly by: Actor }
  | {
      readonly kind: "submit";
      readonly by: Actor;
      readonly round: number;
      readonly value: SubmissionValue;
      readonly game?: number;
    }
  | { readonly kind: "close"; readonly by: Actor; readonly round: number; readonly game?: number }
  | {
      readonly kind: "prove";
      readonly by: Actor;
      readonly round: number;
      readonly valid?: boolean;
      readonly game?: number;
    }
  | { readonly kind: "annul"; readonly by: Actor; readonly round: number; readonly game?: number }
  | { readonly kind: "finalize"; readonly by: Actor }
  /** Seat `by` makes one of its cards public or grants it to another seat (research R8). */
  | { readonly kind: "leak"; readonly by: Actor }
  /** Anyone reports that `seat` leaked (contract: reportLeak). */
  | { readonly kind: "report"; readonly by: Actor; readonly seat: 0 | 1 | 2 };

/** One action at a block time, with whether it must be accepted. */
export interface Step {
  readonly t: number;
  readonly action: Action;
  readonly ok: boolean;
}

export type RoundState = "Open" | "Waiting" | "Resolved" | "Annulled";
export type Outcome = "None" | "HonestWin" | "MoleWin" | "TechnicalDraw";

/** Timing and table settings (data-model.md `RoundGame`). Times in seconds. */
export interface RoundConfig {
  readonly gameId: number;
  readonly accusations: 1 | 2;
  readonly deadline: number; // D
  readonly window: number; // T, submission window
  readonly grace: number; // grace after C
  readonly caseCode: number; // the true case, 0..63 (reference model only; no FHE here)
  readonly moleSeat: 0 | 1 | 2; // reference model only; decides the leak penalty
}

export const DEFAULT_CONFIG: RoundConfig = {
  gameId: 1,
  accusations: 2,
  deadline: 1500, // 25 minutes (test value)
  window: 180, // 3 minutes (test value)
  grace: 600, // 10 minutes (test value)
  caseCode: 0,
  moleSeat: 2,
};

export interface RoundExpect {
  readonly state: RoundState;
  readonly result?: 0 | 1 | 2;
  readonly submissions?: number;
}

/** Expected state after a run. Only the given fields are checked. */
export interface Expect {
  readonly outcome?: Outcome;
  readonly accusationsLeft?: number;
  readonly openings?: number;
  readonly rounds?: Readonly<Record<number, RoundExpect>>;
  /** Round ids whose result handle was made publicly decryptable (permanent, even if annulled later). */
  readonly decryptable?: readonly number[];
  /** Round ids whose agreed triple is archived for the end-of-game reveal (applied result 2 only). */
  readonly archived?: readonly number[];
}

export interface Run {
  readonly name?: string;
  readonly steps: readonly Step[];
  readonly expect: Expect;
}

export interface RoundCase {
  readonly id: string; // RT-xx, as in the design research
  readonly title: string;
  readonly config?: Partial<RoundConfig>;
  readonly runs: readonly Run[];
}
