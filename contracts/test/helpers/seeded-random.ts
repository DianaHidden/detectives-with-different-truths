// Deterministic randomness for mock-mode statistics (review 001-codex-contract, finding 7).
// @fhevm/mock-utils draws FHE.rand* values with ethers.randomBytes; ethers lets a caller register the
// source. Inside `withSeededRandom` every randomBytes call returns sha256(seed || counter) bytes, so a
// run with the same seed and the same transactions is reproducible. Mock tests only: Sepolia randomness
// and key generation are untouched, and the system source is restored afterwards.
import * as crypto from "crypto";
import { randomBytes, sha256, toUtf8Bytes, getBytes, concat, toBeArray } from "ethers";

function systemRandom(length: number): Uint8Array {
  return new Uint8Array(crypto.randomBytes(length));
}

export async function withSeededRandom<T>(seed: string, run: () => Promise<T>): Promise<T> {
  let counter = 0n;
  const seedBytes = toUtf8Bytes(seed);
  randomBytes.register((length: number): Uint8Array => {
    const out = new Uint8Array(length);
    let filled = 0;
    while (filled < length) {
      counter += 1n;
      const block = getBytes(sha256(concat([seedBytes, toBeArray(counter)])));
      const take = Math.min(block.length, length - filled);
      out.set(block.subarray(0, take), filled);
      filled += take;
    }
    return out;
  });
  try {
    return await run();
  } finally {
    randomBytes.register(systemRandom);
  }
}
