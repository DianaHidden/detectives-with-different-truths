// T030 (spec 001, US5): every RT case of the design research, one test
// each, against the plain TypeScript reference machine (no FHE, no contract). Spec 002 runs the same
// catalogue against the contract.
import { expect } from "chai";
import * as fs from "fs";
import * as path from "path";

import { RoundMachine } from "./reference-machine";
import { CASES } from "./transitions.cases";
import { DEFAULT_CONFIG, type RoundConfig, type Run } from "./types";

const CATALOGUE = path.resolve;

function runCase(config: RoundConfig, run: Run): void {
  const machine = new RoundMachine(config);
  run.steps.forEach((s, i) => {
    const accepted = machine.apply(s.t, s.action);
    expect(accepted, `step ${i} (t=${s.t} ${JSON.stringify(s.action)})`).to.equal(s.ok);
  });
  const e = run.expect;
  if (e.outcome !== undefined) expect(machine.outcome, "outcome").to.equal(e.outcome);
  if (e.accusationsLeft !== undefined) expect(machine.accusationsLeft, "accusations left").to.equal(e.accusationsLeft);
  if (e.openings !== undefined) expect(machine.openings, "openings").to.equal(e.openings);
  if (e.decryptable !== undefined) expect(machine.decryptable, "decryptable results").to.deep.equal(e.decryptable);
  if (e.archived !== undefined) expect(machine.archived, "archived triples").to.deep.equal(e.archived);
  for (const [id, want] of Object.entries(e.rounds ?? {})) {
    const got = machine.round(Number(id));
    expect(got, `round ${id} exists`).to.not.equal(undefined);
    expect(got?.state, `round ${id} state`).to.equal(want.state);
    if (want.result !== undefined) expect(got?.result, `round ${id} result`).to.equal(want.result);
    if (want.submissions !== undefined) expect(got?.submissions, `round ${id} submissions`).to.equal(want.submissions);
  }
}

describe("Round state transitions against the reference machine (T030)", function () {
  it("the catalogue has exactly one test per case id, none missing or duplicated", function () {
    const documented = [...fs.readFileSync(CATALOGUE, "utf8").matchAll(/^\| (RT-\d+) \|/gm)].map((m) => m[1]);
    const coded = CASES.map((c) => c.id);
    expect(new Set(coded).size, "no duplicated ids in the data").to.equal(coded.length);
    expect([...coded].sort()).to.deep.equal([...documented].sort());
    expect(coded.length).to.equal(88);
  });

  for (const c of CASES) {
    it(`${c.id}: ${c.title}`, function () {
      const config: RoundConfig = { ...DEFAULT_CONFIG, ...c.config };
      for (const run of c.runs) runCase(config, run);
    });
  }
});
