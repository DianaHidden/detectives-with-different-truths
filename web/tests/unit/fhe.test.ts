// The Zama user-decryption permit is signed once and reused within its day, also after a page reload in the same tab
// (spec 003 req. 8). Inputs are always encrypted afresh (req. 18).
import type { Address, Hex } from "viem";
import { describe, expect, it, vi } from "vitest";

import { Cancelled, createFhe, type RelayerInstance } from "@/chain/sepolia/fhe";

import { MemoryStorage } from "../helpers/services";

const CONTRACT = "0xb81d21AAF6169C43880a8f4c2B5fCdd60f3cEB0d" as Address;
const ME = "0x00000000000000000000000000000000000000a1" as Address;
const H = "0x" + "11".repeat(32);

function fakeInstance() {
  let n = 0;
  const instance: RelayerInstance = {
    createEncryptedInput: () => ({
      add8: () => undefined,
      encrypt: async () => ({ handles: [new Uint8Array(32).fill(++n)], inputProof: new Uint8Array([1, 2]) }),
    }),
    generateKeypair: () => ({ publicKey: "pub", privateKey: "priv" }),
    createEIP712: () => ({ domain: {}, types: { UserDecryptRequestVerification: [] }, message: {} }),
    userDecrypt: vi.fn(async () => ({ [H]: 6n })),
    publicDecrypt: async () => ({ clearValues: {}, abiEncodedClearValues: "0x", decryptionProof: "0x" }),
  };
  return instance;
}

describe("Zama permit", () => {
  it("is signed once per day and reused after a reload in the same tab", async () => {
    const storage = new MemoryStorage();
    const sign = vi.fn(async () => "0xsig" as Hex);
    const first = createFhe(fakeInstance(), CONTRACT, storage);
    expect(await first.userDecrypt([H as Hex], ME, sign)).toEqual({ [H]: 6n });
    await first.userDecrypt([H as Hex], ME, sign);
    expect(sign).toHaveBeenCalledTimes(1);
    const afterReload = createFhe(fakeInstance(), CONTRACT, storage);
    await afterReload.userDecrypt([H as Hex], ME, sign);
    expect(sign).toHaveBeenCalledTimes(1);
  });

  it("asks again for another wallet or when the stored permit is too old", async () => {
    const storage = new MemoryStorage();
    const sign = vi.fn(async () => "0xsig" as Hex);
    await createFhe(fakeInstance(), CONTRACT, storage).userDecrypt([H as Hex], ME, sign);
    const other = "0x00000000000000000000000000000000000000b2" as Address;
    await createFhe(fakeInstance(), CONTRACT, storage).userDecrypt([H as Hex], other, sign);
    expect(sign).toHaveBeenCalledTimes(2);
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i)!;
      const v = JSON.parse(storage.getItem(k)!);
      storage.setItem(k, JSON.stringify({ ...v, start: v.start - 24 * 3600 }));
    }
    await createFhe(fakeInstance(), CONTRACT, storage).userDecrypt([H as Hex], ME, sign);
    expect(sign).toHaveBeenCalledTimes(3);
  });

  it("forgets every permit on logout, also one whose signature arrives after it", async () => {
    const storage = new MemoryStorage();
    storage.setItem("unrelated", "kept");
    const sign = vi.fn(async () => "0xsig" as Hex);
    const fhe = createFhe(fakeInstance(), CONTRACT, storage);
    await fhe.userDecrypt([H as Hex], ME, sign);
    fhe.forget();
    expect(storage.length).toBe(1);
    expect(storage.getItem("unrelated")).toBe("kept");
    await fhe.userDecrypt([H as Hex], ME, sign);
    expect(sign).toHaveBeenCalledTimes(2);

    let release: (s: Hex) => void = () => undefined;
    const slow = vi.fn(() => new Promise<Hex>((r) => (release = r)));
    fhe.forget();
    const late = fhe.userDecrypt([H as Hex], ME, slow);
    await vi.waitFor(() => expect(slow).toHaveBeenCalled());
    fhe.forget(); // logout while the wallet was still signing
    release("0xsig" as Hex);
    await expect(late).rejects.toBeInstanceOf(Cancelled);
    expect(storage.length).toBe(1);
  });

  it("cancels a decryption begun before a logout, without signing or keeping a permit (round 2)", async () => {
    const storage = new MemoryStorage();
    const sign = vi.fn(async () => "0xsig" as Hex);
    const instance = fakeInstance();
    const fhe = createFhe(instance, CONTRACT, storage);
    const session = fhe.generation(); // the adapter takes it before choosing the wallet
    fhe.forget(); // logout while the adapter was still reading the game
    await expect(fhe.userDecrypt([H as Hex], ME, sign, session)).rejects.toBeInstanceOf(Cancelled);
    expect(sign).not.toHaveBeenCalled();
    expect(instance.userDecrypt).not.toHaveBeenCalled();
    expect(storage.length).toBe(0);
  });

  it("encrypts afresh on every call", async () => {
    const fhe = createFhe(fakeInstance(), CONTRACT, new MemoryStorage());
    const a = await fhe.encrypt(64, ME);
    const b = await fhe.encrypt(64, ME);
    expect(a.handle).not.toBe(b.handle);
  });
});
