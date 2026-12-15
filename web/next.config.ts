import { loadEnvConfig } from "@next/env";
import type { NextConfig } from "next";
import path from "node:path";

import { assertBuildAllowed } from "./src/config";

// The site reads the repository's root .env. Only
// NEXT_PUBLIC_* variables are inlined into browser code; everything else stays on the server.
const repoRoot = path.join(__dirname, "..");
loadEnvConfig(repoRoot, process.env.NODE_ENV !== "production", undefined, true); // forceReload: Next already loaded web/ (empty)

assertBuildAllowed(process.env);

// Next inlines only the public variables it saw itself, so the root ones are passed on explicitly. Never anything
// without the NEXT_PUBLIC_ prefix (tests/unit/env-boundary.test.ts).
const publicEnv = Object.fromEntries(
  Object.entries(process.env).filter(
    (e): e is [string, string] => e[0].startsWith("NEXT_PUBLIC_") && e[1] !== undefined,
  ),
);

const nextConfig: NextConfig = {
  reactStrictMode: true,
  env: publicEnv,
  poweredByHeader: false,
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  // The build type-checks the app only; tests import ../tools, which is not uploaded to Vercel.
  typescript: { tsconfigPath: "tsconfig.build.json" },
  turbopack: { root: repoRoot },
};

export default nextConfig;
