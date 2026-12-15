// Copies the owner's final illustrations, unchanged, from ../assets/illustrations to public/assets (spec 003 req. 27).
// The copy is generated and gitignored; the repository keeps one source.
import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const from = join(here, "..", "..", "assets", "illustrations");
const to = join(here, "..", "public", "assets");
mkdirSync(to, { recursive: true });
const files = readdirSync(from).filter((f) => f.endsWith(".png"));
for (const f of files) copyFileSync(join(from, f), join(to, f));
console.log(`copy-assets: ${files.length} illustrations`);
