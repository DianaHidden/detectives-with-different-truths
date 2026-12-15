// The stub's development accounts (src/auth/stub.ts). Fixed public addresses (lower case, so no checksum), no keys.
import type { Address } from "viem";

export const DEV_ACCOUNTS = [
  { name: "Alice", address: "0xa11ce00000000000000000000000000000000001" as Address },
  { name: "Bob", address: "0xb0b0000000000000000000000000000000000002" as Address },
  { name: "Carol", address: "0xca40100000000000000000000000000000000003" as Address },
  { name: "Dave (outsider)", address: "0xda7e000000000000000000000000000000000004" as Address },
] as const;

export const DEV_ACCOUNT_NAMES = DEV_ACCOUNTS.map((a) => a.name);
