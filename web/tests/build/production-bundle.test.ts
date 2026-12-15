// Slow check (about a minute): a real production build. Run with `npm run test:build` before committing a stage;
// it is not part of `npm test`.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { STUB_MARKER } from "@/chain/stub/deal";

const web = join(__dirname, "..", "..");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

describe("production bundle", () => {
  it("a real production build with the stub fails, and a Sepolia build contains no stub module", () => {
    const run = (adapter: string, dist: string) =>
      execFileSync("npx", ["next", "build", "--webpack"], {
        cwd: web,
        env: { ...process.env, NODE_ENV: "production", NEXT_PUBLIC_ADAPTER: adapter, NEXT_DIST_DIR: dist },
        stdio: "pipe",
      });
    expect(() => run("stub", ".next-test-stub")).toThrow();
    const dist = join(web, ".next-test-prod");
    const tsconfig = readFileSync(join(web, "tsconfig.json"), "utf8"); // next build adds its distDir to it
    try {
      run("sepolia", ".next-test-prod");
      const hits = files(dist).filter(
        (f) => /\.(js|html|json|rsc)$/.test(f) && readFileSync(f, "utf8").includes(STUB_MARKER),
      );
      expect(hits).toEqual([]);
    } finally {
      writeFileSync(join(web, "tsconfig.json"), tsconfig);
      for (const d of [".next-test-prod", ".next-test-stub"])
        if (existsSync(join(web, d))) rmSync(join(web, d), { recursive: true });
    }
  }, 600_000);
});
