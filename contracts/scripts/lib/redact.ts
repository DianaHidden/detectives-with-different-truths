// Keeps secrets out of stdout and stderr (review 001-codex-contract, finding 3). Loaded by
// hardhat.config.ts before any task runs, so it covers Hardhat, plugin debug output (`--verbose`),
// scripts and error traces. Pure Node: no Hardhat import (the config cannot import Hardhat).

const MIN_SECRET_LENGTH = 6;
const MASK = "[redacted]";

/** Every form in which a secret RPC URL could be printed: whole, origin + path, path segments, query values, credentials. */
export function urlSecrets(raw: string): string[] {
  const out = new Set<string>([raw, raw.replace(/\/+$/, "")]);
  try {
    const url = new URL(raw);
    out.add(url.href);
    out.add(url.href.replace(/\/+$/, ""));
    out.add(`${url.host}${url.pathname}`);
    // A private id can sit in the host name (review 001-codex-contract-2): mask host, hostname and origin.
    out.add(url.origin);
    out.add(url.host);
    out.add(url.hostname);
    for (const segment of url.pathname.split("/")) out.add(segment);
    for (const value of url.searchParams.values()) out.add(value);
    out.add(url.username);
    out.add(url.password);
    out.add(url.search);
  } catch {
    // Not a URL: the raw string itself is redacted.
  }
  return [...out].filter((s) => s.length >= MIN_SECRET_LENGTH);
}

/** Forms of a hex private key or an API key. */
export function keySecrets(raw: string): string[] {
  const bare = raw.startsWith("0x") ? raw.slice(2) : raw;
  return [raw, bare, bare.toLowerCase(), bare.toUpperCase()].filter((s) => s.length >= MIN_SECRET_LENGTH);
}

export function redact(text: string, secrets: readonly string[]): string {
  let out = text;
  // Longest first, so a full URL is masked before its parts.
  for (const secret of [...secrets].sort((a, b) => b.length - a.length)) {
    if (out.includes(secret)) out = out.split(secret).join(MASK);
  }
  return out;
}

type Write = typeof process.stdout.write;

/** Masks the secrets in everything written to stdout and stderr from now on. */
export function installRedaction(secrets: readonly string[]): void {
  const list = secrets.filter((s) => s.length >= MIN_SECRET_LENGTH);
  if (list.length === 0) return;
  for (const stream of [process.stdout, process.stderr]) {
    const original = stream.write.bind(stream) as Write;
    const patched = (chunk: unknown, ...rest: unknown[]): boolean => {
      const text =
        typeof chunk === "string" ? chunk : chunk instanceof Uint8Array ? Buffer.from(chunk).toString("utf8") : null;
      const safe = text === null ? chunk : redact(text, list);
      return (original as (c: unknown, ...r: unknown[]) => boolean)(safe, ...rest);
    };
    stream.write = patched as Write;
  }
}

/** An error thrown by our own scripts. Its message is written by us and never contains a secret. */
export class ScriptError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScriptError";
  }
}

/** Known error codes and the fixed text printed for each (review 001-codex-contract-2). */
const KNOWN: Readonly<Record<string, string>> = {
  HH108: "cannot connect to the network",
  ENOTFOUND: "RPC host not found",
  EAI_AGAIN: "RPC host not found",
  ECONNREFUSED: "RPC connection refused",
  ECONNRESET: "RPC connection reset",
  ETIMEDOUT: "RPC timed out",
  TIMEOUT: "RPC timed out",
  "-32005": "RPC rate limit or quota exceeded",
  "429": "RPC rate limit or quota exceeded",
  INSUFFICIENT_FUNDS: "insufficient funds",
  CALL_EXCEPTION: "contract call reverted",
  NETWORK_ERROR: "RPC network error",
  SERVER_ERROR: "RPC server error",
};

/** The first known code found on the error or its causes (code, HardhatError number, cause, error, info.error, status). */
export function knownCode(error: unknown, depth = 0): string | undefined {
  if (typeof error !== "object" || error === null || depth > 4) return undefined;
  const e = error as Record<string, unknown>;
  const candidates: unknown[] = [e.code, e.status];
  if (typeof e.number === "number") candidates.push(`HH${e.number}`);
  for (const c of candidates) {
    // Only strings and numbers, and only the allow-list's own keys (not "constructor" from its
    // prototype); review 3, P3.
    if (typeof c !== "string" && typeof c !== "number") continue;
    const key = String(c);
    if (Object.hasOwn(KNOWN, key)) return key;
  }
  const info = e.info as Record<string, unknown> | undefined;
  for (const next of [e.cause, e.error, info?.error]) {
    const code = knownCode(next, depth + 1);
    if (code !== undefined) return code;
  }
  return undefined;
}

/**
 * Prints an error with an allowed code and a fixed message only: our own ScriptError message, or the fixed
 * text of a known code. Anything else prints a fixed "details withheld" line (it may carry a URL or a header).
 */
export function reportError(error: unknown): void {
  if (error instanceof ScriptError) {
    console.error(`ScriptError: ${error.message}`);
    return;
  }
  const code = knownCode(error);
  if (code !== undefined) {
    console.error(`Error [${code}]: ${KNOWN[code] ?? ""}`);
    return;
  }
  console.error("Error: script failed (details withheld, they may contain the RPC URL)");
}
