// The Zama relayer behind one small interface (research R5), so the Sepolia adapter runs with the browser SDK on the
// site and with the Node SDK in integration tests. Inputs are encrypted afresh on every call (spec 003 req. 18).
import type { Address, Hex } from "viem";

import type { Encryptor } from "@/chain/types";

/** The subset of the relayer SDK's FhevmInstance that we use (same in its web and node entries). */
export interface RelayerInstance {
  createEncryptedInput(
    contract: string,
    user: string,
  ): { add8(v: number | bigint): unknown; encrypt(): Promise<{ handles: Uint8Array[]; inputProof: Uint8Array }> };
  generateKeypair(): { publicKey: string; privateKey: string };
  createEIP712(
    publicKey: string,
    contracts: string[],
    start: number,
    days: number,
  ): { domain: unknown; types: Record<string, unknown>; message: unknown };
  userDecrypt(
    handles: { handle: string; contractAddress: string }[],
    privateKey: string,
    publicKey: string,
    signature: string,
    contracts: string[],
    user: string,
    start: number,
    days: number,
  ): Promise<Readonly<Record<string, bigint | boolean | string>>>;
  publicDecrypt(handles: string[]): Promise<{
    clearValues: Readonly<Record<string, bigint | boolean | string>>;
    abiEncodedClearValues: Hex;
    decryptionProof: Hex;
  }>;
}

export type SignTypedData = (typed: {
  domain: unknown;
  types: Record<string, unknown>;
  primaryType: string;
  message: unknown;
}) => Promise<Hex>;

export interface Fhe extends Encryptor {
  /** One permit (keypair + signature) per user and contract for a day, then one request for all handles. */
  /**
   * `session` (from generation()) ties the call to the login it started under: after forget() it fails with
   * Cancelled before signing, keeps no permit and decrypts nothing.
   */
  userDecrypt(
    handles: readonly Hex[],
    user: Address,
    sign: SignTypedData,
    session?: number,
  ): Promise<Record<string, bigint>>;
  publicDecrypt(handles: readonly Hex[]): Promise<{ clear: Record<string, bigint | boolean>; abi: Hex; proof: Hex }>;
  /** Drops every kept permit, in memory and in storage (logout or a change of wallet). */
  forget(): void;
  /** The current login generation; forget() moves it on. */
  generation(): number;
}

/** A decryption begun under an earlier login (before a logout or a change of wallet). */
export class Cancelled extends Error {
  constructor() {
    super("Cancelled");
    this.name = "Cancelled";
  }
}

const PERMIT_PREFIX = "detectives.permit.v1.";

const toHex = (b: Uint8Array): Hex => `0x${Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("")}`;

type Permit = { publicKey: string; privateKey: string; signature: string; start: number };

/**
 * `store` (the tab's sessionStorage on the site) keeps the signed permit across reloads of the same tab until it
 * closes, so a reload does not ask for a new signature. The permit only lets this wallet decrypt its own cards.
 */
export function createFhe(instance: RelayerInstance, contract: Address, store?: Storage): Fhe {
  const permits = new Map<string, Permit>();
  const storeKey = (user: string) => `${PERMIT_PREFIX}${contract.toLowerCase()}.${user}`;
  let generation = 0; // bumped by forget(): a permit signed before it is not kept
  const load = (user: string): Permit | undefined => {
    try {
      const raw = store?.getItem(storeKey(user));
      return raw ? (JSON.parse(raw) as Permit) : undefined;
    } catch {
      return undefined;
    }
  };
  return {
    async encrypt(value, user) {
      const input = instance.createEncryptedInput(contract, user);
      input.add8(value);
      const { handles, inputProof } = await input.encrypt();
      return { handle: toHex(handles[0]!), inputProof: toHex(inputProof) };
    },
    async userDecrypt(handles, user, sign, session = generation) {
      const live = () => {
        if (session !== generation) throw new Cancelled();
      };
      live();
      const key = user.toLowerCase();
      let permit = permits.get(key) ?? load(key);
      const now = Math.floor(Date.now() / 1000);
      if (permit === undefined || now - permit.start > 23 * 3600) {
        const kp = instance.generateKeypair();
        const eip712 = instance.createEIP712(kp.publicKey, [contract], now, 1);
        const signature = await sign({
          domain: eip712.domain,
          types: { UserDecryptRequestVerification: eip712.types.UserDecryptRequestVerification },
          primaryType: "UserDecryptRequestVerification",
          message: eip712.message,
        });
        live(); // a logout while the wallet was signing: keep nothing
        permit = { ...kp, signature: signature.replace(/^0x/, ""), start: now };
        permits.set(key, permit);
        try {
          store?.setItem(storeKey(key), JSON.stringify(permit));
        } catch {
          /* storage unavailable: keep it in memory */
        }
      }
      live();
      const out = await instance.userDecrypt(
        handles.map((h) => ({ handle: h, contractAddress: contract })),
        permit.privateKey,
        permit.publicKey,
        permit.signature,
        [contract],
        user,
        permit.start,
        1,
      );
      live();
      return Object.fromEntries(Object.entries(out).map(([h, v]) => [h.toLowerCase(), BigInt(v as bigint)]));
    },
    generation: () => generation,
    forget() {
      generation++;
      permits.clear();
      try {
        for (let i = (store?.length ?? 0) - 1; i >= 0; i--) {
          const k = store?.key(i);
          if (k?.startsWith(PERMIT_PREFIX)) store?.removeItem(k);
        }
      } catch {
        /* storage unavailable */
      }
    },
    async publicDecrypt(handles) {
      const r = await instance.publicDecrypt([...handles]);
      const clear = Object.fromEntries(
        Object.entries(r.clearValues).map(([h, v]) => [h.toLowerCase(), typeof v === "boolean" ? v : BigInt(v)]),
      );
      return { clear, abi: r.abiEncodedClearValues, proof: r.decryptionProof };
    },
  };
}
