// Test-only preload for the child Hardhat processes of test/scripts.secrets.test.ts (review 3, P2):
// resolves the synthetic RPC host names without the system resolver, so the tests behave the same on
// every machine. "*.rpc.test" -> 127.0.0.1 (the local test server); "*.dns-fail.test" -> ENOTFOUND.
// Every other name goes to the normal resolver. Loaded with NODE_OPTIONS=--require; never in production.
"use strict";
const dns = require("dns");

const original = dns.lookup;

function resolveSynthetic(hostname) {
  if (typeof hostname !== "string") return undefined;
  if (hostname.endsWith(".rpc.test")) return { address: "127.0.0.1", family: 4 };
  if (hostname.endsWith(".dns-fail.test")) {
    const error = new Error(`getaddrinfo ENOTFOUND ${hostname}`);
    error.code = "ENOTFOUND";
    error.syscall = "getaddrinfo";
    error.hostname = hostname;
    return { error };
  }
  return undefined;
}

dns.lookup = function lookup(hostname, options, callback) {
  const cb = typeof options === "function" ? options : callback;
  const opts = typeof options === "object" && options !== null ? options : {};
  const hit = resolveSynthetic(hostname);
  if (hit === undefined) return original.apply(dns, arguments);
  process.nextTick(() => {
    if (hit.error !== undefined) cb(hit.error);
    else if (opts.all === true) cb(null, [{ address: hit.address, family: hit.family }]);
    else cb(null, hit.address, hit.family);
  });
  return {};
};
