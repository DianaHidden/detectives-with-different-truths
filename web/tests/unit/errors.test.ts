import { describe, expect, it } from "vitest";

import { detectivesGameAbi } from "@/chain/abi";
import { ContractError, GENERIC_ERROR, explainError } from "@/chain/errors";

describe("contract errors in plain words (spec 003 req. 25)", () => {
  const names = detectivesGameAbi.filter((e) => e.type === "error").map((e) => e.name);

  it("every error in the ABI has its own message", () => {
    expect(names.length).toBeGreaterThan(10);
    for (const name of names) {
      const text = explainError(new ContractError(name));
      expect(text, name).not.toBe(GENERIC_ERROR);
      expect(text, name).not.toMatch(/[A-Z][a-z]+[A-Z]/); // no raw identifiers like WrongState
    }
  });

  it("unknown errors and non-contract errors get the generic message", () => {
    expect(explainError(new ContractError("Unheard"))).toBe(GENERIC_ERROR);
    expect(explainError(new Error("boom"))).toBe(GENERIC_ERROR);
    expect(explainError("x")).toBe(GENERIC_ERROR);
  });

  it("a rejected wallet request is explained", () => {
    expect(explainError(new ContractError("UserRejected"))).toMatch(/cancelled/i);
  });
});
