// Loads the repository's root .env for integration tests, the same way next.config.ts does for the site.
import { loadEnvConfig } from "@next/env";
import path from "node:path";

loadEnvConfig(path.join(__dirname, "..", ".."), true);
