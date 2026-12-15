// Review 001-codex-contract, finding 3: a secret RPC URL (it carries an API token) and the deployer key
// never reach stdout or stderr. The scripts run as real Hardhat processes with synthetic secrets (the
// real .env values are overridden; dotenv never overrides a variable that is already set), with
// --verbose so the FHEVM plugin's debug output is on.
import { expect } from "chai";
import { spawn } from "child_process";
import * as http from "http";
import type { AddressInfo } from "net";
import * as path from "path";

import { ScriptError, keySecrets, redact, reportError, urlSecrets } from "../scripts/lib/redact";

const ROOT = path.resolve(__dirname, "..");
// Deterministic host resolution in the child processes (review 3, P2): see the preload file.
const RESOLVER = path.join(__dirname, "helpers", "resolve-synthetic-hosts.cjs");

/** The parent environment without proxy settings, with the synthetic-host resolver preloaded. */
function childEnv(rpcUrl: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const name of ["http_proxy", "HTTP_PROXY", "https_proxy", "HTTPS_PROXY", "all_proxy", "ALL_PROXY"]) {
    delete env[name];
  }
  return {
    ...env,
    NO_PROXY: "*",
    no_proxy: "*",
    NODE_OPTIONS: `${env.NODE_OPTIONS ?? ""} --require ${RESOLVER}`.trim(),
    SEPOLIA_RPC_URL: rpcUrl,
    DEPLOYER_PRIVATE_KEY: `0x${KEY_HEX}`,
    DEBUG: "*",
  };
}
const TOKEN = "SyntheticRpcToken0123456789abcdef";
const QUERY = "SyntheticQuerySecret42";
const KEY_HEX = "5e".repeat(32);
const HOST = "syntheticrpchost0123abc"; // a private id in the host name (review 001-codex-contract-2)

function runScript(script: string, rpcUrl: string): Promise<{ status: number | null; output: string }> {
  return new Promise((resolve) => {
    const child = spawn("npx", ["hardhat", "run", script, "--network", "sepolia", "--verbose", "--no-compile"], {
      cwd: ROOT,
      env: childEnv(rpcUrl),
    });
    let output = "";
    child.stdout.on("data", (d: Buffer) => (output += d.toString("utf8")));
    child.stderr.on("data", (d: Buffer) => (output += d.toString("utf8")));
    const timer = setTimeout(() => child.kill("SIGKILL"), 120_000);
    child.on("close", (status) => {
      clearTimeout(timer);
      resolve({ status, output });
    });
  });
}

/** A fake Sepolia JSON-RPC endpoint on localhost: answers reads, refuses transactions. */
function fakeRpc(): Promise<http.Server> {
  const answers: Record<string, unknown> = {
    eth_chainId: "0xaa36a7",
    net_version: "11155111",
    eth_blockNumber: "0x1",
    eth_getBalance: "0x0",
    eth_gasPrice: "0x1",
    eth_maxPriorityFeePerGas: "0x1",
    eth_getTransactionCount: "0x0",
    eth_estimateGas: "0x5208",
    eth_accounts: [],
    eth_getBlockByNumber: {
      number: "0x1",
      baseFeePerGas: "0x1",
      timestamp: "0x1",
      gasLimit: "0x1c9c380",
      transactions: [],
    },
  };
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c: Buffer) => (body += c.toString("utf8")));
    req.on("end", () => {
      const reply = (call: { id: unknown; method: string }): unknown =>
        call.method in answers
          ? { jsonrpc: "2.0", id: call.id, result: answers[call.method] }
          : { jsonrpc: "2.0", id: call.id, error: { code: -32601, message: "refused by the test RPC" } };
      const parsed = JSON.parse(body) as { id: unknown; method: string } | { id: unknown; method: string }[];
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(Array.isArray(parsed) ? parsed.map(reply) : reply(parsed)));
    });
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

/**
 * An RPC endpoint on loopback that answers every request with HTTP 429. Retry-After: 6 is above
 * Hardhat's maximum retry wait, so the provider fails at once with -32005 instead of retrying with
 * backoff (review 3, P3).
 */
function rateLimitedRpc(): Promise<http.Server> {
  const server = http.createServer((_req, res) => {
    res.statusCode = 429;
    res.setHeader("Retry-After", "6");
    res.end("Too Many Requests");
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

function captureStderr(run: () => void): string {
  const original = console.error;
  let out = "";
  console.error = (...args: unknown[]): void => {
    out += `${args.map(String).join(" ")}\n`;
  };
  try {
    run();
  } finally {
    console.error = original;
  }
  return out;
}

function expectNoSecret(output: string): void {
  for (const marker of [TOKEN, QUERY, KEY_HEX, KEY_HEX.toUpperCase(), HOST]) {
    expect(output.includes(marker), `"${marker.slice(0, 12)}..." must not be printed`).to.equal(false);
  }
}

describe("scripts: secrets never reach the output (review finding 3)", function () {
  this.timeout(600_000);

  it("redact masks every printed form of the URL and the key", function () {
    const url = `https://user:${QUERY}@rpc.example.org/v3/${TOKEN}?apikey=${QUERY}`;
    const secrets = [...urlSecrets(url), ...keySecrets(`0x${KEY_HEX}`)];
    const text = [
      url,
      `rpc.example.org/v3/${TOKEN}`,
      `request to /v3/${TOKEN} failed`,
      `key ${KEY_HEX} and 0x${KEY_HEX.toUpperCase()}`,
    ].join("\n");
    expectNoSecret(redact(text, secrets));
  });

  it("unreachable RPC with a token in the URL, --verbose, DEBUG=*: check-network and deploy fail without printing it", async function () {
    const url = `http://127.0.0.1:9/v3/${TOKEN}?apikey=${QUERY}`;
    for (const script of ["scripts/check-network.ts", "scripts/deploy.ts"]) {
      const { status, output } = await runScript(script, url);
      expect(status, `${script} exit status`).to.not.equal(0);
      expect(output.length, `${script} printed something`).to.be.greaterThan(0);
      expectNoSecret(output);
    }
  });

  it("reachable RPC with a token in the URL: the debug output that names the URL is masked", async function () {
    const server = await fakeRpc();
    try {
      const port = (server.address() as AddressInfo).port;
      const url = `http://127.0.0.1:${port}/v3/${TOKEN}?apikey=${QUERY}`;
      let masked = 0;
      for (const script of ["scripts/check-network.ts", "scripts/deploy.ts", "scripts/sepolia-public-decrypt.ts"]) {
        const { output } = await runScript(script, url);
        expectNoSecret(output);
        masked += output.split("[redacted]").length - 1;
      }
      // Proves the test exercises a path that would have printed a secret.
      expect(masked, "some output named a secret and was masked").to.be.greaterThan(0);
    } finally {
      server.close();
    }
  });

  it("redact masks the host name, host and origin of the RPC URL", function () {
    const url = `https://${HOST}.rpc.example.org:8443/v3/${TOKEN}`;
    const text = `getaddrinfo ENOTFOUND ${HOST}.rpc.example.org\nhost ${HOST}.rpc.example.org:8443 origin https://${HOST}.rpc.example.org:8443`;
    expectNoSecret(redact(text, urlSecrets(url)));
  });

  it("reportError prints only allowed codes with fixed messages", function () {
    const rateLimited = Object.assign(new Error(`Too Many Requests from https://${HOST}.example.org/v3/${TOKEN}`), {
      code: -32005,
    });
    const dns = Object.assign(new Error(`getaddrinfo ENOTFOUND ${HOST}.example.org`), { code: "ENOTFOUND" });
    const wrapped = Object.assign(new Error(`request to ${HOST} failed`), { error: { code: 429 } });
    const unknown = new Error(`something about https://${HOST}.example.org/v3/${TOKEN}`);
    const out = captureStderr(() => {
      reportError(rateLimited);
      reportError(dns);
      reportError(wrapped);
      reportError(unknown);
      reportError(new ScriptError('Refusing network "mainnet": only sepolia (11155111) or localhost (31337)'));
    });
    expectNoSecret(out);
    expect(out.split("\n").filter((l) => l !== "")).to.deep.equal([
      "Error [-32005]: RPC rate limit or quota exceeded",
      "Error [ENOTFOUND]: RPC host not found",
      "Error [429]: RPC rate limit or quota exceeded",
      "Error: script failed (details withheld, they may contain the RPC URL)",
      'ScriptError: Refusing network "mainnet": only sepolia (11155111) or localhost (31337)',
    ]);
  });

  it("reportError falls back to the fixed line for prototype keys and codes that are not strings or numbers", function () {
    const badToString = {
      toString(): string {
        throw new Error(`toString leaked ${HOST}`);
      },
    };
    const out = captureStderr(() => {
      reportError({ code: "constructor" });
      reportError({ code: "__proto__" });
      reportError({ code: badToString });
      reportError({ status: badToString, error: { code: "hasOwnProperty" } });
    });
    expectNoSecret(out);
    expect(out.split("\n").filter((l) => l !== "")).to.deep.equal(
      new Array(4).fill("Error: script failed (details withheld, they may contain the RPC URL)"),
    );
  });

  it("DNS failure for a private host name: nothing of the host or token is printed", async function () {
    const url = `http://${HOST}.dns-fail.test/v3/${TOKEN}?apikey=${QUERY}`;
    for (const script of ["scripts/check-network.ts", "scripts/deploy.ts"]) {
      const { status, output } = await runScript(script, url);
      expect(status, `${script} exit status`).to.not.equal(0);
      expectNoSecret(output);
    }
  });

  it("HTTP 429 from an RPC with a private host name: nothing of the host or token is printed", async function () {
    const server = await rateLimitedRpc();
    try {
      const port = (server.address() as AddressInfo).port;
      const url = `http://${HOST}.rpc.test:${port}/v3/${TOKEN}?apikey=${QUERY}`;
      let rateLimited = 0;
      for (const script of ["scripts/check-network.ts", "scripts/deploy.ts"]) {
        const { status, output } = await runScript(script, url);
        expect(status, `${script} exit status`).to.not.equal(0);
        expectNoSecret(output);
        if (output.includes("RPC rate limit or quota exceeded")) rateLimited += 1;
      }
      // Proves the 429 path was reached: the error was printed with its fixed text only.
      expect(rateLimited, "fixed rate-limit message printed").to.equal(2);
    } finally {
      server.close();
    }
  });

  it("an invalid RPC URL is rejected at config load without printing it", async function () {
    const { status, output } = await runScript("scripts/check-network.ts", `not a url ${TOKEN}`);
    expect(status).to.not.equal(0);
    expect(output).to.include("SEPOLIA_RPC_URL is not a valid http(s) URL");
    expectNoSecret(output);
  });
});
