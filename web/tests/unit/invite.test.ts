import { recoverTypedDataAddress } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { describe, expect, it } from "vitest";

import { inviteLink, joinTypedData, newInviteKey, parseInviteFragment, signJoin } from "@/game/invite";

const CONTRACT = "0xb81d21AAF6169C43880a8f4c2B5fCdd60f3cEB0d" as const;
const PLAYER = "0x00000000000000000000000000000000000000B0" as const;

describe("invite links (spec 003 req. 11-12, research R4)", () => {
  it("puts the key only in the fragment", () => {
    const { key } = newInviteKey();
    const link = inviteLink("https://example.test", 7n, 2, key);
    const url = new URL(link);
    expect(url.pathname).toBe("/join/7/2");
    expect(url.search).toBe("");
    expect(url.hash).toBe(`#${key}`);
    expect(url.pathname).not.toContain(key.slice(2));
  });

  it("parses a fragment and refuses malformed ones", () => {
    const { key } = newInviteKey();
    expect(parseInviteFragment(`#${key}`)).toBe(key);
    for (const bad of ["", "#", "#0x12", `#${key}00`, `#${key.slice(2)}`, "#0xZZ" + key.slice(4)]) {
      expect(parseInviteFragment(bad), bad).toBeNull();
    }
  });

  it("each new key is fresh and its signer matches", () => {
    const a = newInviteKey();
    const b = newInviteKey();
    expect(a.key).not.toBe(b.key);
    expect(privateKeyToAccount(a.key).address).toBe(a.signer);
  });

  it("signs Join for this seat and player with the seat key", async () => {
    const { key, signer } = newInviteKey();
    const signature = await signJoin(key, {
      contract: CONTRACT,
      chainId: 11155111,
      tableId: 7n,
      seat: 1,
      inviteVersion: 0,
      player: PLAYER,
    });
    const recovered = await recoverTypedDataAddress({
      ...joinTypedData({
        contract: CONTRACT,
        chainId: 11155111,
        tableId: 7n,
        seat: 1,
        inviteVersion: 0,
        player: PLAYER,
      }),
      signature,
    });
    expect(recovered).toBe(signer);
  });

  it("matches the contract's EIP-712 shape", () => {
    const td = joinTypedData({
      contract: CONTRACT,
      chainId: 11155111,
      tableId: 1n,
      seat: 2,
      inviteVersion: 3,
      player: PLAYER,
    });
    expect(td.domain).toEqual({ name: "DetectivesGame", version: "1", chainId: 11155111, verifyingContract: CONTRACT });
    expect(td.types.Join).toEqual([
      { name: "tableId", type: "uint256" },
      { name: "seat", type: "uint8" },
      { name: "inviteVersion", type: "uint32" },
      { name: "player", type: "address" },
    ]);
  });
});
