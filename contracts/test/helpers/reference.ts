// Reference clue generator for contract tests: the single source of truth is
// tools/clue-scheme/src/scheme.ts (proven exhaustively in spec 001, T001-T011). Contract tests compare
// the contract's decrypted clues with these functions; they never re-implement the scheme.
export {
  ALL_CASES,
  PERMUTATIONS,
  SLOTS,
  caseIndex,
  decodeMask,
  generate,
  roleValues,
  satisfies,
  valueIn,
} from "../../../tools/clue-scheme/src/scheme";
export type {
  Case,
  Category,
  Clue,
  Config,
  Permutation,
  Role,
  Slot,
  Value,
} from "../../../tools/clue-scheme/src/types";
