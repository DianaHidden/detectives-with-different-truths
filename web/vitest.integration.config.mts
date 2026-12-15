import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Integration tests against the real Supabase project and Sepolia (spikes S3, S4). Reads the root .env.
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    environment: "node",
    setupFiles: ["./tests/env.ts"],
    include: ["tests/integration/**/*.test.ts"],
    testTimeout: 180_000,
    hookTimeout: 180_000,
    fileParallelism: false,
  },
});
