import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const source = join(__dirname, "..", "..", "..", "assets", "illustrations");
const copy = join(__dirname, "..", "..", "public", "assets");

describe("illustrations (spec 003 req. 27)", () => {
  it("copies all 83 files unchanged", () => {
    const files = readdirSync(source).filter((f) => f.endsWith(".png"));
    expect(files).toHaveLength(83);
    for (const f of files) {
      expect(readFileSync(join(copy, f)).equals(readFileSync(join(source, f))), f).toBe(true);
    }
  });
});
