import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// The slow production-build check (tests/build). Run before committing a stage: npm run test:build.
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: { environment: "node", include: ["tests/build/**/*.test.ts"], testTimeout: 900_000 },
});
