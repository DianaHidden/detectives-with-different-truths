// Spec 003 req. 5-6: only NEXT_PUBLIC_* variables in client code, no server modules in the client, no trackers.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const web = join(__dirname, "..", "..");
const src = join(web, "src");

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return sources(p);
    return /\.(ts|tsx)$/.test(f) ? [p] : [];
  });
}

const serverOnly = (file: string) => /[/\\](app[/\\]api|server)[/\\]/.test(file);
const clientFiles = sources(src).filter((f) => !serverOnly(f));

describe("environment boundary", () => {
  it("client code reads only NEXT_PUBLIC_* variables (and NODE_ENV)", () => {
    const bad: string[] = [];
    for (const f of clientFiles) {
      for (const m of readFileSync(f, "utf8").matchAll(/process\.env\.([A-Z0-9_]+)/g)) {
        if (!m[1]!.startsWith("NEXT_PUBLIC_") && m[1] !== "NODE_ENV") bad.push(`${relative(web, f)}: ${m[1]}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("client code imports no server-only module", () => {
    const bad = clientFiles.filter((f) =>
      /from\s+["'](server-only|node:|fs|child_process)/.test(readFileSync(f, "utf8")),
    );
    expect(bad.map((f) => relative(web, f))).toEqual([]);
  });

  it("no analytics or tracking package, no third-party script in the layout", () => {
    const pkg = JSON.parse(readFileSync(join(web, "package.json"), "utf8")) as Record<string, Record<string, string>>;
    const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
    expect(
      deps.filter((d) => /analytics|gtag|segment|mixpanel|posthog|amplitude|hotjar|sentry|datadog|plausible/i.test(d)),
    ).toEqual([]);
    const layout = readFileSync(join(src, "app", "layout.tsx"), "utf8");
    expect(layout).not.toMatch(/<script|next\/script/i);
  });
});
