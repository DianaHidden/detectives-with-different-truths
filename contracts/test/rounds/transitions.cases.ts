// The round state-transition catalogue of the design research as data.
// One entry per RT-xx case; nothing merged or dropped. Default timing (DEFAULT_CONFIG): D = 1500,
// T = 180, grace = 600, so a round opened at t = 0 has C = 180 and G = 780. The true case code is 0;
// 5, 6 and 7 are wrong triples. Spec 001 runs every case against the reference machine; spec 002 runs
// the same data against the contract.
import type { Action, Actor, RoundCase, Step, SubmissionValue } from "./types";

const WRONG = 5;
const WRONG2 = 6;
const WRONG3 = 7;
const RIGHT = 0;

const step = (t: number, action: Action, ok = true): Step => ({ t, action, ok });
const open = (t: number, by: Actor = 0, ok = true): Step => step(t, { kind: "open", by }, ok);
const sub = (t: number, by: Actor, round: number, value: SubmissionValue, ok = true, game?: number): Step =>
  step(t, game === undefined ? { kind: "submit", by, round, value } : { kind: "submit", by, round, value, game }, ok);
const close = (t: number, round: number, ok = true, by: Actor = 0): Step => step(t, { kind: "close", by, round }, ok);
const prove = (t: number, round: number, ok = true, opts: { valid?: boolean; game?: number; by?: Actor } = {}): Step =>
  step(
    t,
    {
      kind: "prove",
      by: opts.by ?? 0,
      round,
      valid: opts.valid ?? true,
      ...(opts.game === undefined ? {} : { game: opts.game }),
    },
    ok,
  );
const annul = (t: number, round: number, ok = true): Step => step(t, { kind: "annul", by: 0, round }, ok);
const finalize = (t: number, ok = true): Step => step(t, { kind: "finalize", by: 0 }, ok);
const leak = (t: number, by: Actor): Step => step(t, { kind: "leak", by });
const report = (t: number, seat: 0 | 1 | 2, ok = true, by: Actor = 0): Step =>
  step(t, { kind: "report", by, seat }, ok);

/** Round `id` opened at t0 with two submissions a and b, closed at C = t0 + 180, proven at C + 1. */
function provenRound(id: number, t0: number, a: SubmissionValue, b: SubmissionValue): Step[] {
  return [open(t0), sub(t0 + 1, 0, id, a), sub(t0 + 2, 1, id, b), close(t0 + 180, id), prove(t0 + 181, id)];
}

/** Rounds first..last with no submission, opened `spacing` apart from `start`: result 0 at C. */
function emptyRounds(first: number, last: number, spacing = 200, start = 0): Step[] {
  const out: Step[] = [];
  for (let id = first; id <= last; id++) {
    const t0 = start + spacing * (id - first);
    out.push(open(t0), close(t0 + 180, id));
  }
  return out;
}

export const CASES: readonly RoundCase[] = [
  // ---------------------------------------------------------------------------------- Opening
  {
    id: "RT-01",
    title: "a seat opens round 1",
    runs: [{ steps: [open(0)], expect: { openings: 1, rounds: { 1: { state: "Open" } } } }],
  },
  {
    id: "RT-02",
    title: "no opening at t = D",
    runs: [{ steps: [open(1500, 0, false)], expect: { openings: 0 } }],
  },
  {
    id: "RT-03",
    title: "no opening while a round is open",
    runs: [{ steps: [open(0), open(10, 1, false)], expect: { openings: 1 } }],
  },
  {
    id: "RT-04",
    title: "no opening while a round waits for its proof",
    runs: [
      {
        steps: [open(0), sub(1, 0, 1, WRONG), sub(2, 1, 1, WRONG), close(180, 1), open(181, 0, false)],
        expect: { openings: 1, rounds: { 1: { state: "Waiting" } } },
      },
    ],
  },
  {
    id: "RT-05",
    title: "no 7th opening",
    runs: [{ steps: [...emptyRounds(1, 6), open(1190, 0, false)], expect: { openings: 6, outcome: "MoleWin" } }],
  },
  {
    id: "RT-06",
    title: "round numbers are monotonic and never reused after an annulment",
    runs: [
      {
        steps: [
          open(0),
          close(180, 1),
          open(200),
          sub(201, 0, 2, WRONG),
          sub(202, 1, 2, WRONG),
          close(380, 2),
          annul(980, 2),
          open(990),
          sub(991, 0, 3, WRONG),
          sub(992, 0, 2, WRONG, false),
        ],
        expect: { openings: 3, rounds: { 2: { state: "Annulled" }, 3: { state: "Open", submissions: 1 } } },
      },
    ],
  },
  {
    id: "RT-07",
    title: "a submission or proof naming another game with the same round number is rejected",
    runs: [
      {
        steps: [
          open(0),
          sub(1, 0, 1, WRONG, false, 2),
          sub(2, 0, 1, WRONG),
          sub(3, 1, 1, WRONG),
          close(180, 1),
          prove(181, 1, false, { game: 2 }),
          prove(182, 1),
        ],
        expect: { rounds: { 1: { state: "Resolved", result: 2 } } },
      },
    ],
  },
  {
    id: "RT-08",
    title: "a non-seated address cannot open",
    runs: [{ steps: [open(0, -1, false)], expect: { openings: 0 } }],
  },

  // ---------------------------------------------------------------------------------- Submitting
  {
    id: "RT-10",
    title: "a seat submits once before C",
    runs: [{ steps: [open(0), sub(1, 0, 1, WRONG)], expect: { rounds: { 1: { state: "Open", submissions: 1 } } } }],
  },
  {
    id: "RT-11",
    title: "a second submission by the same seat is rejected",
    runs: [
      {
        steps: [open(0), sub(1, 0, 1, WRONG), sub(2, 0, 1, "pass", false), sub(3, 0, 1, RIGHT, false)],
        expect: { rounds: { 1: { state: "Open", submissions: 1 } } },
      },
    ],
  },
  {
    id: "RT-12",
    title: "no submission at t = C",
    runs: [
      { steps: [open(0), sub(180, 0, 1, WRONG, false)], expect: { rounds: { 1: { state: "Open", submissions: 0 } } } },
    ],
  },
  {
    id: "RT-13",
    title: "a non-seated address cannot submit",
    runs: [
      { steps: [open(0), sub(1, -1, 1, WRONG, false)], expect: { rounds: { 1: { state: "Open", submissions: 0 } } } },
    ],
  },
  {
    id: "RT-14",
    title: "a submission naming an old or a future round is rejected",
    runs: [
      {
        steps: [
          ...emptyRounds(1, 2),
          open(400),
          sub(401, 0, 2, WRONG, false),
          sub(402, 0, 4, WRONG, false),
          sub(403, 0, 3, WRONG),
        ],
        expect: { rounds: { 3: { state: "Open", submissions: 1 } } },
      },
    ],
  },
  {
    id: "RT-15",
    title: "the third submission closes the round at once",
    runs: [
      {
        steps: [open(0), sub(1, 0, 1, WRONG), sub(2, 1, 1, WRONG2), sub(3, 2, 1, WRONG3), sub(4, 0, 1, WRONG, false)],
        expect: { rounds: { 1: { state: "Waiting", submissions: 3 } }, decryptable: [1] },
      },
    ],
  },
  {
    id: "RT-16",
    title: "an encrypted pass is accepted and matches nothing",
    runs: [
      {
        steps: [open(0), sub(1, 0, 1, "pass"), sub(2, 1, 1, "pass"), close(180, 1), prove(181, 1)],
        expect: { rounds: { 1: { state: "Resolved", result: 0 } }, accusationsLeft: 2 },
      },
    ],
  },
  {
    id: "RT-17",
    title: "an out-of-range value counts as a pass",
    runs: [
      {
        steps: [open(0), sub(1, 0, 1, 200), sub(2, 1, 1, 200), close(180, 1), prove(181, 1)],
        expect: { rounds: { 1: { state: "Resolved", result: 0 } }, accusationsLeft: 2 },
      },
    ],
  },

  // ---------------------------------------------------------------------------------- Closing
  {
    id: "RT-20",
    title: "closing with 0 submissions gives 0 at once, nothing decryptable",
    runs: [
      { steps: [open(0), close(180, 1)], expect: { rounds: { 1: { state: "Resolved", result: 0 } }, decryptable: [] } },
    ],
  },
  {
    id: "RT-21",
    title: "closing with 1 submission gives 0 at once, nothing decryptable",
    runs: [
      {
        steps: [open(0), sub(1, 0, 1, RIGHT), close(180, 1)],
        expect: { rounds: { 1: { state: "Resolved", result: 0 } }, decryptable: [] },
      },
    ],
  },
  {
    id: "RT-22",
    title: "1 submission gives 0 whatever the time, even after G",
    runs: [
      {
        steps: [open(0), sub(1, 0, 1, WRONG), close(781, 1)],
        expect: { rounds: { 1: { state: "Resolved", result: 0 } }, decryptable: [] },
      },
    ],
  },
  {
    id: "RT-23",
    title: "two passes: waiting at C, the proof gives 0",
    runs: [
      {
        steps: [open(0), sub(1, 0, 1, "pass"), sub(2, 1, 1, "pass"), close(180, 1)],
        expect: { rounds: { 1: { state: "Waiting" } }, decryptable: [1] },
      },
      {
        name: "then proven",
        steps: [open(0), sub(1, 0, 1, "pass"), sub(2, 1, 1, "pass"), close(180, 1), prove(200, 1)],
        expect: { rounds: { 1: { state: "Resolved", result: 0 } } },
      },
    ],
  },
  {
    id: "RT-24",
    title: "2 submissions closed at G - 1: waiting",
    runs: [
      {
        steps: [open(0), sub(1, 0, 1, WRONG), sub(2, 1, 1, WRONG), close(779, 1)],
        expect: { rounds: { 1: { state: "Waiting" } }, decryptable: [1] },
      },
    ],
  },
  {
    id: "RT-25",
    title: "2 submissions closed at G: annulled, the result never decryptable",
    runs: [
      {
        steps: [open(0), sub(1, 0, 1, WRONG), sub(2, 1, 1, WRONG), close(780, 1)],
        expect: { rounds: { 1: { state: "Annulled" } }, decryptable: [], openings: 1, accusationsLeft: 2 },
      },
    ],
  },
  {
    id: "RT-26",
    title: "3 submissions close the round into waiting",
    runs: [
      {
        steps: [open(0), sub(1, 0, 1, WRONG), sub(2, 1, 1, WRONG), sub(3, 2, 1, WRONG2)],
        expect: { rounds: { 1: { state: "Waiting", submissions: 3 } } },
      },
    ],
  },
  {
    id: "RT-27",
    title: "closing again changes nothing; the grace is not restarted",
    runs: [
      {
        steps: [open(0), sub(1, 0, 1, WRONG), sub(2, 1, 1, WRONG), close(180, 1), close(300, 1, false), annul(780, 1)],
        expect: { rounds: { 1: { state: "Annulled" } } },
      },
    ],
  },
  {
    id: "RT-28",
    title: "no closing before C",
    runs: [{ steps: [open(0), close(179, 1, false)], expect: { rounds: { 1: { state: "Open" } } } }],
  },
  {
    id: "RT-29",
    title: "C = D with 2 submissions: close and finalize in the deadline's block, both orders",
    config: { deadline: 180 },
    runs: [
      {
        name: "close first",
        steps: [open(0), sub(1, 0, 1, WRONG), sub(2, 1, 1, WRONG), close(180, 1), finalize(180, false)],
        expect: { rounds: { 1: { state: "Waiting" } }, outcome: "None" },
      },
      {
        name: "finalize first",
        steps: [open(0), sub(1, 0, 1, WRONG), sub(2, 1, 1, WRONG), finalize(180), close(180, 1, false)],
        expect: { rounds: { 1: { state: "Waiting" } }, outcome: "None" },
      },
    ],
  },
  {
    id: "RT-30",
    title: "C = D with 1 submission: result 0 at D ends the game at once (mole wins); a later finalize is rejected",
    config: { deadline: 180 },
    runs: [
      {
        name: "close first",
        steps: [open(0), sub(1, 0, 1, WRONG), close(180, 1), finalize(180, false)],
        expect: { rounds: { 1: { state: "Resolved", result: 0 } }, outcome: "MoleWin" },
      },
      {
        name: "finalize first",
        steps: [open(0), sub(1, 0, 1, WRONG), finalize(180), close(180, 1, false)],
        expect: { rounds: { 1: { state: "Resolved", result: 0 } }, outcome: "MoleWin" },
      },
    ],
  },

  // ---------------------------------------------------------------------------------- Proof and annulment
  {
    id: "RT-40",
    title: "a valid proof at G - 1 resolves the round, once",
    runs: [
      {
        steps: [open(0), sub(1, 0, 1, WRONG), sub(2, 1, 1, WRONG), close(180, 1), prove(779, 1)],
        expect: { rounds: { 1: { state: "Resolved", result: 2 } }, accusationsLeft: 1 },
      },
    ],
  },
  {
    id: "RT-41",
    title: "a valid proof at G is late",
    runs: [
      {
        steps: [open(0), sub(1, 0, 1, WRONG), sub(2, 1, 1, WRONG), close(180, 1), prove(780, 1, false)],
        expect: { rounds: { 1: { state: "Waiting" } }, accusationsLeft: 2 },
      },
    ],
  },
  {
    id: "RT-42",
    title: "an invalid proof is rejected and changes nothing",
    runs: [
      {
        steps: [
          open(0),
          sub(1, 0, 1, WRONG),
          sub(2, 1, 1, WRONG),
          close(180, 1),
          prove(300, 1, false, { valid: false }),
        ],
        expect: { rounds: { 1: { state: "Waiting" } }, accusationsLeft: 2 },
      },
    ],
  },
  {
    id: "RT-43",
    title: "the same proof cannot be applied twice",
    runs: [
      {
        steps: [open(0), sub(1, 0, 1, WRONG), sub(2, 1, 1, WRONG), close(180, 1), prove(300, 1), prove(301, 1, false)],
        expect: { rounds: { 1: { state: "Resolved", result: 2 } }, accusationsLeft: 1 },
      },
    ],
  },
  {
    id: "RT-44",
    title: "a proof of an older round or of another game's round is rejected",
    runs: [
      {
        steps: [
          ...emptyRounds(1, 1),
          open(200),
          sub(201, 0, 2, WRONG),
          sub(202, 1, 2, WRONG),
          close(380, 2),
          prove(381, 1, false),
          prove(382, 2, false, { game: 2 }),
          prove(383, 2),
        ],
        expect: { rounds: { 2: { state: "Resolved", result: 2 } }, accusationsLeft: 1 },
      },
    ],
  },
  {
    id: "RT-45",
    title: "no annulment before G",
    runs: [
      {
        steps: [open(0), sub(1, 0, 1, WRONG), sub(2, 1, 1, WRONG), close(180, 1), annul(779, 1, false)],
        expect: { rounds: { 1: { state: "Waiting" } } },
      },
    ],
  },
  {
    id: "RT-46",
    title: "annulment at G uses an opening but no accusation",
    runs: [
      {
        steps: [open(0), sub(1, 0, 1, WRONG), sub(2, 1, 1, WRONG), close(180, 1), annul(780, 1)],
        expect: { rounds: { 1: { state: "Annulled" } }, openings: 1, accusationsLeft: 2, decryptable: [1] },
      },
    ],
  },
  {
    id: "RT-47",
    title: "nothing after an annulment: no second annulment, no proof",
    runs: [
      {
        steps: [
          open(0),
          sub(1, 0, 1, WRONG),
          sub(2, 1, 1, WRONG),
          close(180, 1),
          annul(780, 1),
          annul(781, 1, false),
          prove(782, 1, false),
        ],
        expect: { rounds: { 1: { state: "Annulled" } }, accusationsLeft: 2 },
      },
    ],
  },
  {
    id: "RT-48",
    title: "proof and annulment in the same block at G: annulled in both orders",
    runs: [
      {
        name: "proof first",
        steps: [open(0), sub(1, 0, 1, WRONG), sub(2, 1, 1, WRONG), close(180, 1), prove(780, 1, false), annul(780, 1)],
        expect: { rounds: { 1: { state: "Annulled" } } },
      },
      {
        name: "annulment first",
        steps: [open(0), sub(1, 0, 1, WRONG), sub(2, 1, 1, WRONG), close(180, 1), annul(780, 1), prove(780, 1, false)],
        expect: { rounds: { 1: { state: "Annulled" } } },
      },
    ],
  },
  {
    id: "RT-49",
    title: "any one seat alone can close a round and submit its proof",
    runs: ([0, 1, 2] as const).map((seat) => ({
      name: `seat ${seat}`,
      steps: [
        open(0, seat),
        sub(1, 0, 1, WRONG),
        sub(2, 1, 1, WRONG),
        close(180, 1, true, seat),
        prove(181, 1, true, { by: seat }),
      ],
      expect: { rounds: { 1: { state: "Resolved" as const, result: 2 as const } } },
    })),
  },

  // ---------------------------------------------------------------------------------- Results and priority
  {
    id: "RT-50",
    title: "result 1: the honest detectives win",
    runs: [
      {
        steps: provenRound(1, 0, RIGHT, RIGHT),
        expect: { outcome: "HonestWin", rounds: { 1: { state: "Resolved", result: 1 } } },
      },
    ],
  },
  {
    id: "RT-51",
    title: "N = 2, result 2: one accusation used, the triple archived, the game continues",
    runs: [{ steps: provenRound(1, 0, WRONG, WRONG), expect: { outcome: "None", accusationsLeft: 1, archived: [1] } }],
  },
  {
    id: "RT-52",
    title: "N = 2, second result 2: the mole wins",
    runs: [
      {
        steps: [...provenRound(1, 0, WRONG, WRONG), ...provenRound(2, 200, WRONG2, WRONG2)],
        expect: { outcome: "MoleWin", accusationsLeft: 0, archived: [1, 2] },
      },
    ],
  },
  {
    id: "RT-53",
    title: "N = 1, result 2: the mole wins",
    config: { accusations: 1 },
    runs: [
      { steps: provenRound(1, 0, WRONG, WRONG), expect: { outcome: "MoleWin", accusationsLeft: 0, archived: [1] } },
    ],
  },
  {
    id: "RT-54",
    title: "result 0 uses nothing",
    runs: [{ steps: provenRound(1, 0, WRONG, WRONG2), expect: { outcome: "None", accusationsLeft: 2, archived: [] } }],
  },
  {
    id: "RT-55",
    title: "three identical correct submissions: result 1",
    runs: [
      {
        steps: [open(0), sub(1, 0, 1, RIGHT), sub(2, 1, 1, RIGHT), sub(3, 2, 1, RIGHT), prove(4, 1)],
        expect: { outcome: "HonestWin", rounds: { 1: { state: "Resolved", result: 1 } } },
      },
    ],
  },
  {
    id: "RT-56",
    title: "three identical wrong submissions: result 2, exactly one accusation used",
    runs: [
      {
        steps: [open(0), sub(1, 0, 1, WRONG), sub(2, 1, 1, WRONG), sub(3, 2, 1, WRONG), prove(4, 1)],
        expect: { accusationsLeft: 1, rounds: { 1: { state: "Resolved", result: 2 } }, archived: [1] },
      },
    ],
  },
  {
    id: "RT-57",
    title: "one correct submission against a wrong pair: result 2",
    runs: [
      {
        steps: [open(0), sub(1, 0, 1, RIGHT), sub(2, 1, 1, WRONG), sub(3, 2, 1, WRONG), prove(4, 1)],
        expect: { accusationsLeft: 1, rounds: { 1: { state: "Resolved", result: 2 } } },
      },
    ],
  },
  {
    id: "RT-58",
    title: "an annulled round 1 does not block rounds 2 to 6",
    config: { deadline: 3000 },
    runs: [
      {
        steps: [
          open(0),
          sub(1, 0, 1, WRONG),
          sub(2, 1, 1, WRONG),
          close(180, 1),
          annul(780, 1),
          ...emptyRounds(2, 6, 200, 800),
        ],
        expect: {
          rounds: { 1: { state: "Annulled" }, 6: { state: "Resolved", result: 0 } },
          openings: 6,
          outcome: "MoleWin",
        },
      },
    ],
  },

  // ---------------------------------------------------------------------------------- The 6th opening
  {
    id: "RT-60",
    title: "6th opening with result 0 before D: the mole wins even with accusations left",
    runs: [{ steps: emptyRounds(1, 6), expect: { outcome: "MoleWin", accusationsLeft: 2, openings: 6 } }],
  },
  {
    id: "RT-61",
    title: "6th opening with result 2: the mole wins",
    runs: [
      {
        steps: [...emptyRounds(1, 5), ...provenRound(6, 1000, WRONG, WRONG)],
        expect: { outcome: "MoleWin", accusationsLeft: 1 },
      },
    ],
  },
  {
    id: "RT-62",
    title: "6th opening with result 1: honest win",
    runs: [{ steps: [...emptyRounds(1, 5), ...provenRound(6, 1000, RIGHT, RIGHT)], expect: { outcome: "HonestWin" } }],
  },
  {
    id: "RT-63",
    title: "6th opening proven after D but before G with result 1: honest win",
    runs: [
      {
        steps: [
          ...emptyRounds(1, 5, 250),
          open(1400),
          sub(1401, 0, 6, RIGHT),
          sub(1402, 1, 6, RIGHT),
          close(1500, 6),
          prove(1600, 6),
        ],
        expect: { outcome: "HonestWin" },
      },
    ],
  },
  {
    id: "RT-64",
    title: "6th opening annulled before D: technical draw",
    config: { deadline: 3000 },
    runs: [
      {
        steps: [
          ...emptyRounds(1, 5),
          open(1000),
          sub(1001, 0, 6, WRONG),
          sub(1002, 1, 6, WRONG),
          close(1180, 6),
          annul(1780, 6),
        ],
        expect: { outcome: "TechnicalDraw", rounds: { 6: { state: "Annulled" } } },
      },
    ],
  },
  {
    id: "RT-65",
    title: "6th opening whose grace ends after D, annulled at G: technical draw",
    runs: [
      {
        steps: [
          ...emptyRounds(1, 5, 250),
          open(1400),
          sub(1401, 0, 6, WRONG),
          sub(1402, 1, 6, WRONG),
          close(1500, 6),
          annul(2100, 6),
        ],
        expect: { outcome: "TechnicalDraw" },
      },
    ],
  },
  {
    id: "RT-66",
    title: "6th opening with 0 or 1 submission: result 0, the mole wins",
    runs: [
      {
        steps: [...emptyRounds(1, 5), open(1000), sub(1001, 0, 6, RIGHT), close(1180, 6)],
        expect: { outcome: "MoleWin", rounds: { 6: { state: "Resolved", result: 0 } } },
      },
    ],
  },

  // ---------------------------------------------------------------------------------- Deadline and finalize
  {
    id: "RT-70",
    title: "no finalize before D",
    runs: [{ steps: [finalize(1499, false)], expect: { outcome: "None" } }],
  },
  {
    id: "RT-71",
    title: "finalize at D with nothing pending: the mole wins",
    runs: [{ steps: [finalize(1500)], expect: { outcome: "MoleWin" } }],
  },
  {
    id: "RT-72",
    title: "finalize at D closes an open round with 2 submissions into waiting; the game goes on",
    runs: [
      {
        steps: [open(1400), sub(1401, 0, 1, WRONG), sub(1402, 1, 1, WRONG), finalize(1500)],
        expect: { outcome: "None", rounds: { 1: { state: "Waiting" } } },
      },
    ],
  },
  {
    id: "RT-73",
    title: "finalize while a round waits within its grace is rejected; the proof after D then ends the game",
    runs: [
      {
        steps: [
          open(1400),
          sub(1401, 0, 1, WRONG),
          sub(1402, 1, 1, WRONG2),
          close(1500, 1),
          finalize(1501, false),
          prove(1502, 1),
        ],
        expect: { outcome: "MoleWin", rounds: { 1: { state: "Resolved", result: 0 } } },
      },
    ],
  },
  {
    id: "RT-74",
    title: "a waiting round proven after D with result 1: honest win",
    runs: [
      {
        steps: [open(1400), sub(1401, 0, 1, RIGHT), sub(1402, 1, 1, RIGHT), close(1500, 1), prove(1501, 1)],
        expect: { outcome: "HonestWin" },
      },
    ],
  },
  {
    id: "RT-75",
    title:
      "a waiting round proven after D with result 0 or 2 ends the game at once: the mole wins; finalize is rejected",
    runs: [
      {
        name: "result 2",
        steps: [
          open(1400),
          sub(1401, 0, 1, WRONG),
          sub(1402, 1, 1, WRONG),
          close(1500, 1),
          prove(1501, 1),
          finalize(1502, false),
        ],
        expect: { outcome: "MoleWin", accusationsLeft: 1 },
      },
      {
        name: "result 0",
        steps: [
          open(1400),
          sub(1401, 0, 1, WRONG),
          sub(1402, 1, 1, WRONG2),
          close(1500, 1),
          prove(1501, 1),
          finalize(1502, false),
        ],
        expect: { outcome: "MoleWin", accusationsLeft: 2 },
      },
    ],
  },
  {
    id: "RT-76",
    title: "a round whose wait covered D, annulled at G: technical draw at once; finalize is rejected",
    runs: [
      {
        steps: [
          open(1400),
          sub(1401, 0, 1, WRONG),
          sub(1402, 1, 1, WRONG),
          close(1500, 1),
          annul(2100, 1),
          finalize(2101, false),
        ],
        expect: { outcome: "TechnicalDraw" },
      },
    ],
  },
  {
    id: "RT-77",
    title: "D = G: at D the proof is late; technical draw in both orders",
    config: { deadline: 780 },
    runs: [
      {
        name: "proof first",
        steps: [
          open(0),
          sub(1, 0, 1, RIGHT),
          sub(2, 1, 1, RIGHT),
          close(180, 1),
          prove(780, 1, false),
          annul(780, 1),
          finalize(780, false),
        ],
        expect: { outcome: "TechnicalDraw" },
      },
      {
        name: "annulment first",
        steps: [
          open(0),
          sub(1, 0, 1, RIGHT),
          sub(2, 1, 1, RIGHT),
          close(180, 1),
          annul(780, 1),
          prove(780, 1, false),
          finalize(780, false),
        ],
        expect: { outcome: "TechnicalDraw" },
      },
    ],
  },
  {
    id: "RT-78",
    title: "result 1 proven in the deadline's block wins before the deadline applies",
    runs: [
      {
        steps: [
          open(1400),
          sub(1401, 0, 1, RIGHT),
          sub(1402, 1, 1, RIGHT),
          close(1500, 1),
          prove(1500, 1),
          finalize(1500, false),
        ],
        expect: { outcome: "HonestWin" },
      },
    ],
  },
  {
    id: "RT-79",
    title: "an annulment long before D is not a technical draw",
    runs: [
      {
        steps: [
          open(0),
          sub(1, 0, 1, WRONG),
          sub(2, 1, 1, WRONG),
          close(180, 1),
          annul(780, 1),
          open(800),
          close(980, 2),
          finalize(1500),
        ],
        expect: { outcome: "MoleWin" },
      },
    ],
  },

  // ---------------------------------------------------------------------------------- End-of-game archive
  {
    id: "RT-80",
    title: "only rounds whose result 2 was applied archive their triple",
    config: { deadline: 3000 },
    runs: [
      {
        steps: [
          open(0),
          close(180, 1),
          ...provenRound(2, 200, WRONG, WRONG),
          open(400),
          sub(401, 0, 3, WRONG2),
          sub(402, 1, 3, WRONG2),
          close(580, 3),
          annul(1180, 3),
          ...provenRound(4, 1200, RIGHT, RIGHT),
        ],
        expect: { outcome: "HonestWin", archived: [2], decryptable: [2, 3, 4] },
      },
    ],
  },
  {
    id: "RT-81",
    title: "no submission or pass is ever made decryptable",
    runs: [
      {
        steps: [open(0), sub(1, 0, 1, WRONG), sub(2, 1, 1, "pass"), sub(3, 2, 1, WRONG), prove(4, 1), finalize(1500)],
        expect: { outcome: "MoleWin", decryptable: [1], archived: [1] },
      },
    ],
  },

  // ---------------------------------------------------------------------------------- Leaks (R8); mole seat 2
  {
    id: "RT-90",
    title: "an honest seat leaked and is reported: the mole wins",
    runs: [{ steps: [leak(10, 0), report(20, 0, true, 1)], expect: { outcome: "MoleWin" } }],
  },
  {
    id: "RT-91",
    title: "the mole leaked and a non-seated address reports it: the honest win",
    runs: [{ steps: [leak(10, 2), report(20, 2, true, -1)], expect: { outcome: "HonestWin" } }],
  },
  {
    id: "RT-92",
    title: "reporting a seat that did not leak is rejected; the game goes on",
    runs: [{ steps: [report(20, 1, false), open(30)], expect: { outcome: "None", openings: 1 } }],
  },
  {
    id: "RT-93",
    title: "the mole and an honest seat leaked: technical draw",
    runs: [{ steps: [leak(10, 2), leak(11, 1), report(20, 1)], expect: { outcome: "TechnicalDraw" } }],
  },
  {
    id: "RT-94",
    title: "closing a round with an honest leak applies the penalty instead of the result",
    runs: [
      {
        steps: [open(0), sub(1, 0, 1, RIGHT), sub(2, 2, 1, RIGHT), leak(3, 1), close(180, 1)],
        expect: { outcome: "MoleWin", decryptable: [] },
      },
    ],
  },
  {
    id: "RT-95",
    title: "the third submission closes the round; the mole's leak is penalised first",
    runs: [
      {
        steps: [open(0), sub(2, 0, 1, WRONG), sub(3, 1, 1, WRONG), leak(3, 2), sub(4, 2, 1, WRONG)],
        expect: { outcome: "HonestWin", decryptable: [] },
      },
    ],
  },
  {
    id: "RT-96",
    title: "finalize at D with a leak: the leak penalty comes before the deadline",
    runs: [{ steps: [leak(10, 2), finalize(1500)], expect: { outcome: "HonestWin" } }],
  },
  {
    id: "RT-97",
    title: "a report after the game ended is rejected",
    runs: [
      {
        steps: [...provenRound(1, 0, RIGHT, RIGHT), leak(200, 0), report(201, 0, false)],
        expect: { outcome: "HonestWin" },
      },
    ],
  },

  // ---------------------------------------------------------------------------------- Leak vs order of calls
  // Review 001-codex-contract-2, high 1: every action that changes the game applies a pending leak
  // penalty first, so both orders of each pair give the same winner. Mole seat 2; honest seats 0, 1.
  {
    id: "RT-100",
    title: "open vs report after an honest leak: the mole wins in both orders",
    runs: [
      {
        name: "open first",
        steps: [leak(10, 0), open(20), report(20, 0, false)],
        expect: { outcome: "MoleWin", openings: 0 },
      },
      {
        name: "report first",
        steps: [leak(10, 0), report(20, 0), open(20, 0, false)],
        expect: { outcome: "MoleWin", openings: 0 },
      },
    ],
  },
  {
    id: "RT-101",
    title: "submit vs report after the mole leaked: the honest win in both orders",
    runs: [
      {
        name: "submit first",
        steps: [open(0), leak(5, 2), sub(10, 0, 1, RIGHT), report(10, 2, false)],
        expect: { outcome: "HonestWin", rounds: { 1: { state: "Open", submissions: 0 } } },
      },
      {
        name: "report first",
        steps: [open(0), leak(5, 2), report(10, 2), sub(10, 0, 1, RIGHT, false)],
        expect: { outcome: "HonestWin", rounds: { 1: { state: "Open", submissions: 0 } } },
      },
    ],
  },
  {
    id: "RT-102",
    title: "close vs report after an honest leak, two correct submissions: the mole wins in both orders",
    runs: [
      {
        name: "close first",
        steps: [open(0), sub(1, 0, 1, RIGHT), sub(2, 2, 1, RIGHT), leak(3, 1), close(180, 1), report(180, 1, false)],
        expect: { outcome: "MoleWin", decryptable: [] },
      },
      {
        name: "report first",
        steps: [open(0), sub(1, 0, 1, RIGHT), sub(2, 2, 1, RIGHT), leak(3, 1), report(180, 1), close(180, 1, false)],
        expect: { outcome: "MoleWin", decryptable: [] },
      },
    ],
  },
  {
    id: "RT-103",
    title: "prove vs report: result 1 is waiting and an honest seat leaked: the mole wins in both orders",
    runs: [
      {
        name: "prove first",
        steps: [
          open(0),
          sub(1, 0, 1, RIGHT),
          sub(2, 1, 1, RIGHT),
          close(180, 1),
          leak(181, 0),
          prove(190, 1),
          report(190, 0, false),
        ],
        expect: { outcome: "MoleWin", rounds: { 1: { state: "Waiting" } } },
      },
      {
        name: "report first",
        steps: [
          open(0),
          sub(1, 0, 1, RIGHT),
          sub(2, 1, 1, RIGHT),
          close(180, 1),
          leak(181, 0),
          report(190, 0),
          prove(190, 1, false),
        ],
        expect: { outcome: "MoleWin", rounds: { 1: { state: "Waiting" } } },
      },
    ],
  },
  {
    id: "RT-104",
    title: "annul vs report at G after the mole leaked: the honest win in both orders",
    runs: [
      {
        name: "annul first",
        steps: [
          open(0),
          sub(1, 0, 1, WRONG),
          sub(2, 1, 1, WRONG),
          close(180, 1),
          leak(200, 2),
          annul(780, 1),
          report(780, 2, false),
        ],
        expect: { outcome: "HonestWin", rounds: { 1: { state: "Waiting" } } },
      },
      {
        name: "report first",
        steps: [
          open(0),
          sub(1, 0, 1, WRONG),
          sub(2, 1, 1, WRONG),
          close(180, 1),
          leak(200, 2),
          report(780, 2),
          annul(780, 1, false),
        ],
        expect: { outcome: "HonestWin", rounds: { 1: { state: "Waiting" } } },
      },
    ],
  },
  {
    id: "RT-105",
    title: "finalize vs report at D after the mole leaked: the honest win in both orders",
    runs: [
      {
        name: "finalize first",
        steps: [leak(10, 2), finalize(1500), report(1500, 2, false)],
        expect: { outcome: "HonestWin" },
      },
      {
        name: "report first",
        steps: [leak(10, 2), report(1500, 2), finalize(1500, false)],
        expect: { outcome: "HonestWin" },
      },
    ],
  },
  {
    id: "RT-106",
    title:
      "6th opening waiting, honest leak, annul vs report at G: the mole wins in both orders (not a technical draw)",
    config: { deadline: 3000 },
    runs: [
      {
        name: "annul first",
        steps: [
          ...emptyRounds(1, 5),
          open(1000),
          sub(1001, 0, 6, WRONG),
          sub(1002, 1, 6, WRONG),
          close(1180, 6),
          leak(1200, 0),
          annul(1780, 6),
          report(1780, 0, false),
        ],
        expect: { outcome: "MoleWin", openings: 6, rounds: { 6: { state: "Waiting" } } },
      },
      {
        name: "report first",
        steps: [
          ...emptyRounds(1, 5),
          open(1000),
          sub(1001, 0, 6, WRONG),
          sub(1002, 1, 6, WRONG),
          close(1180, 6),
          leak(1200, 0),
          report(1780, 0),
          annul(1780, 6, false),
        ],
        expect: { outcome: "MoleWin", openings: 6, rounds: { 6: { state: "Waiting" } } },
      },
    ],
  },
  {
    id: "RT-107",
    title: "6th opening with result 2 waiting, the mole leaked, prove vs report: the honest win in both orders",
    config: { deadline: 3000 },
    runs: [
      {
        name: "prove first",
        steps: [
          ...emptyRounds(1, 5),
          open(1000),
          sub(1001, 0, 6, WRONG),
          sub(1002, 1, 6, WRONG),
          close(1180, 6),
          leak(1200, 2),
          prove(1210, 6),
          report(1210, 2, false),
        ],
        expect: { outcome: "HonestWin", accusationsLeft: 2 },
      },
      {
        name: "report first",
        steps: [
          ...emptyRounds(1, 5),
          open(1000),
          sub(1001, 0, 6, WRONG),
          sub(1002, 1, 6, WRONG),
          close(1180, 6),
          leak(1200, 2),
          report(1210, 2),
          prove(1210, 6, false),
        ],
        expect: { outcome: "HonestWin", accusationsLeft: 2 },
      },
    ],
  },
  {
    id: "RT-108",
    title: "a wait that covers D (C <= D <= G), honest leak, annul vs report at G: the mole wins in both orders",
    runs: [
      {
        name: "annul first",
        steps: [
          open(1400),
          sub(1401, 0, 1, WRONG),
          sub(1402, 1, 1, WRONG),
          close(1500, 1),
          leak(1600, 1),
          annul(2100, 1),
          report(2100, 1, false),
        ],
        expect: { outcome: "MoleWin" },
      },
      {
        name: "report first",
        steps: [
          open(1400),
          sub(1401, 0, 1, WRONG),
          sub(1402, 1, 1, WRONG),
          close(1500, 1),
          leak(1600, 1),
          report(2100, 1),
          annul(2100, 1, false),
        ],
        expect: { outcome: "MoleWin" },
      },
    ],
  },
  {
    id: "RT-109",
    title: "a leak after the game was decided changes nothing, whatever is called next",
    runs: [
      {
        name: "report first",
        steps: [...provenRound(1, 0, RIGHT, RIGHT), leak(200, 2), report(1500, 2, false), finalize(1500, false)],
        expect: { outcome: "HonestWin" },
      },
      {
        name: "finalize first",
        steps: [...provenRound(1, 0, RIGHT, RIGHT), leak(200, 2), finalize(1500, false), report(1500, 2, false)],
        expect: { outcome: "HonestWin" },
      },
    ],
  },
  {
    id: "RT-110",
    title: "finalize while a round waits within its grace is rejected even after a leak (validity before the penalty)",
    runs: [
      {
        steps: [
          open(1400),
          sub(1401, 0, 1, WRONG),
          sub(1402, 1, 1, WRONG2),
          close(1500, 1),
          leak(1500, 2),
          finalize(1501, false),
        ],
        expect: { outcome: "None", rounds: { 1: { state: "Waiting" } } },
      },
    ],
  },
  // ---------------------------------------------------------------------------------- After the result is final
  // Owner decision 2026-12-13 (review 002-codex-contract high 1): after D, the transaction that makes the
  // result final ends the game; a leak after it changes nothing, whichever call comes next.
  {
    id: "RT-111",
    title: "a wait covering D annulled at G ends in a technical draw; a later honest leak changes nothing",
    runs: [
      {
        name: "report after",
        steps: [
          open(1400),
          sub(1401, 0, 1, WRONG),
          sub(1402, 1, 1, WRONG),
          close(1500, 1),
          annul(2100, 1),
          leak(2101, 0),
          report(2102, 0, false),
        ],
        expect: { outcome: "TechnicalDraw" },
      },
      {
        name: "finalize after",
        steps: [
          open(1400),
          sub(1401, 0, 1, WRONG),
          sub(1402, 1, 1, WRONG),
          close(1500, 1),
          annul(2100, 1),
          leak(2101, 0),
          finalize(2102, false),
        ],
        expect: { outcome: "TechnicalDraw" },
      },
    ],
  },
  {
    id: "RT-112",
    title: "a proof of result 2 after D ends the game (mole wins); a later leak by the mole changes nothing",
    runs: [
      {
        name: "report after",
        steps: [
          open(1400),
          sub(1401, 0, 1, WRONG),
          sub(1402, 1, 1, WRONG),
          close(1500, 1),
          prove(1501, 1),
          leak(1502, 2),
          report(1503, 2, false),
        ],
        expect: { outcome: "MoleWin", accusationsLeft: 1 },
      },
      {
        name: "finalize after",
        steps: [
          open(1400),
          sub(1401, 0, 1, WRONG),
          sub(1402, 1, 1, WRONG),
          close(1500, 1),
          prove(1501, 1),
          leak(1502, 2),
          finalize(1503, false),
        ],
        expect: { outcome: "MoleWin", accusationsLeft: 1 },
      },
    ],
  },
  {
    id: "RT-113",
    title: "closing at D with one submission ends the game (mole wins); a later leak by the mole changes nothing",
    config: { deadline: 180 },
    runs: [
      {
        name: "report after",
        steps: [open(0), sub(1, 0, 1, WRONG), close(180, 1), leak(181, 2), report(182, 2, false)],
        expect: { outcome: "MoleWin" },
      },
      {
        name: "finalize after",
        steps: [open(0), sub(1, 0, 1, WRONG), close(180, 1), leak(181, 2), finalize(182, false)],
        expect: { outcome: "MoleWin" },
      },
    ],
  },
  {
    id: "RT-114",
    title: "nothing after D: a leak before finalize is penalised as usual (no gain from leaking on purpose)",
    runs: [
      { name: "honest leak", steps: [leak(1510, 0), finalize(1520)], expect: { outcome: "MoleWin" } },
      { name: "mole leak", steps: [leak(1510, 2), finalize(1520)], expect: { outcome: "HonestWin" } },
    ],
  },
];
