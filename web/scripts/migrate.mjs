// Applies ../supabase/migrations/*.sql in order, once each, recorded in public.schema_migrations.
// Uses DATABASE_URL from the root .env (parsed by hand), switched from the transaction pooler (6543) to session mode (5432),
// which DDL needs. Never prints the connection string.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const here = dirname(fileURLToPath(import.meta.url));
// Read the raw line: a password may contain characters (such as #) that a dotenv parser or new URL() would cut.
const line = readFileSync(join(here, "..", "..", ".env"), "utf8")
  .split("\n")
  .find((l) => l.startsWith("DATABASE_URL="));
if (line === undefined) throw new Error("DATABASE_URL is not set in the root .env");
const raw = line
  .slice("DATABASE_URL=".length)
  .trim()
  .replace(/^(["'])(.*)\1$/, "$2");
const m = /^postgres(?:ql)?:\/\/([^:]+):(.*)@([^@/:]+):(\d+)\/([^?]*)/.exec(raw);
if (m === null) throw new Error("DATABASE_URL is not of the form postgresql://user:password@host:port/database");
const config = {
  user: decodeURIComponent(m[1]),
  password: m[2],
  host: m[3],
  port: m[4] === "6543" ? 5432 : Number(m[4]), // session mode for DDL
  database: m[5] || "postgres",
  ssl: { rejectUnauthorized: false },
};

const dir = join(here, "..", "..", "supabase", "migrations");
const client = new pg.Client(config);
await client.connect();
try {
  await client.query(
    "create table if not exists public.schema_migrations (name text primary key, applied_at timestamptz default now())",
  );
  await client.query("alter table public.schema_migrations enable row level security");
  await client.query("revoke all on public.schema_migrations from anon, authenticated");
  const done = new Set((await client.query("select name from public.schema_migrations")).rows.map((r) => r.name));
  for (const file of readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    if (done.has(file)) continue;
    await client.query("begin");
    try {
      await client.query(readFileSync(join(dir, file), "utf8"));
      await client.query("insert into public.schema_migrations (name) values ($1)", [file]);
      await client.query("commit");
      console.log(`applied ${file}`);
    } catch (e) {
      await client.query("rollback");
      throw new Error(`${file}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  console.log("migrations up to date");
} finally {
  await client.end();
}
