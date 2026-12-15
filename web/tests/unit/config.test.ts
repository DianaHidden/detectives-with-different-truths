import { describe, expect, it } from "vitest";

import { adapterKind, assertBuildAllowed } from "@/config";

describe("adapter selection (spec 003 req. 3)", () => {
  it("defaults to Sepolia; the stub only when asked", () => {
    expect(adapterKind(undefined)).toBe("sepolia");
    expect(adapterKind("")).toBe("sepolia");
    expect(adapterKind("sepolia")).toBe("sepolia");
    expect(adapterKind("stub")).toBe("stub");
  });

  it("refuses a production build with the stub, allows development", () => {
    expect(() => assertBuildAllowed({ NODE_ENV: "production", NEXT_PUBLIC_ADAPTER: "stub" })).toThrow(/stub/);
    expect(() => assertBuildAllowed({ NODE_ENV: "development", NEXT_PUBLIC_ADAPTER: "stub" })).not.toThrow();
    expect(() => assertBuildAllowed({ NODE_ENV: "production" })).not.toThrow();
  });
});
