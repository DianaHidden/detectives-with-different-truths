// Gas drip rules (spec 003 req. 9, research R11) with fake dependencies.
import type { Address, Hex } from "viem";
import { parseEther } from "viem";
import { describe, expect, it, vi } from "vitest";

import { DripBusy, dripConfig, runDrip, WrongChain, type DripDeps } from "@/server/drip";

const ME = "0x00000000000000000000000000000000000000a1" as Address;
const DRIP = "0x00000000000000000000000000000000000000d1" as Address;
const cfg = dripConfig({ DRIP_AMOUNT_ETH: "0.002", DRIP_DAILY_CAP_ETH: "0.004" });

function deps(
  p: Partial<DripDeps> & { mine?: bigint; pool?: bigint } = {},
): DripDeps & { sent: Address[]; rows: Map<string, { amount: bigint; tx?: Hex }> } {
  const rows = new Map<string, { amount: bigint; tx?: Hex }>();
  const sent: Address[] = [];
  let holder: string | null = null;
  let n = 0;
  const signed = new Map<Hex, Address>();
  return {
    sent,
    rows,
    chainId: async () => 11155111,
    balance: async (a) => (a === DRIP ? (p.pool ?? parseEther("0.05")) : (p.mine ?? 0n)),
    dripWallet: DRIP,
    reserve: async (a, amount, cap) => {
      if (rows.has(a)) return "already";
      const total = [...rows.values()].reduce((x, y) => x + y.amount, 0n);
      if (total + amount > cap) return "cap";
      rows.set(a, { amount });
      return "reserved";
    },
    record: async (a, tx) => void rows.set(a, { ...rows.get(a)!, tx }),
    release: async (a, tx) => {
      const r = rows.get(a);
      if (r !== undefined && (r.tx === undefined || r.tx === tx)) rows.delete(a);
    },
    lease: async (h) => (holder === null || holder === h ? ((holder = h), true) : false),
    unlease: async (h) => void (holder === h && (holder = null)),
    sign: async (to) => {
      const hash = `0x${(++n).toString(16).padStart(64, "0")}` as Hex;
      signed.set(hash, to);
      return { hash, raw: hash };
    },
    broadcast: async (raw) => void sent.push(signed.get(raw)!),
    confirm: async () => true,
    pause: async () => undefined,
    ...p,
  };
}

const TX1 = `0x${"1".padStart(64, "0")}`;

describe("drip", () => {
  it("reads its amounts from the environment with safe defaults", () => {
    expect(cfg.amountWei).toBe(parseEther("0.002"));
    expect(cfg.dailyCapWei).toBe(parseEther("0.004"));
    expect(dripConfig({}).amountWei).toBeGreaterThan(0n);
  });

  it("sends once per address", async () => {
    const d = deps();
    expect(await runDrip(d, cfg, ME)).toEqual({ status: "sent", tx: TX1 });
    expect(await runDrip(d, cfg, ME)).toEqual({ status: "already" });
    expect(d.sent).toEqual([ME]);
  });

  it("is not needed for a wallet that has test ETH", async () => {
    const d = deps({ mine: parseEther("0.01") });
    expect(await runDrip(d, cfg, ME)).toEqual({ status: "not-needed" });
    expect(d.sent).toEqual([]);
  });

  it("stops at the daily cap", async () => {
    const d = deps();
    for (const n of [1, 2]) await runDrip(d, cfg, `0x${n.toString().padStart(40, "0")}` as Address);
    expect(await runDrip(d, cfg, ME)).toEqual({ status: "cap" });
  });

  it("stops when the drip wallet is low", async () => {
    const d = deps({ pool: parseEther("0.0025") });
    expect(await runDrip(d, cfg, ME)).toEqual({ status: "empty" });
  });

  it("refuses any chain but Sepolia before anything else", async () => {
    const d = deps({ chainId: async () => 1 });
    const balance = vi.spyOn(d, "balance");
    await expect(runDrip(d, cfg, ME)).rejects.toBeInstanceOf(WrongChain);
    expect(balance).not.toHaveBeenCalled();
  });

  it("gives the reservation back when nothing was signed", async () => {
    let fail = true;
    const base = deps();
    const d = {
      ...base,
      sign: async (to: Address, a: bigint) => (fail ? Promise.reject(new Error("rpc down")) : base.sign(to, a)),
    };
    await expect(runDrip(d, cfg, ME)).rejects.toThrow("rpc down");
    expect(d.rows.has(ME)).toBe(false);
    fail = false;
    expect((await runDrip(d, cfg, ME)).status).toBe("sent");
    expect(d.sent).toEqual([ME]);
  });

  it("keeps the reservation whenever a broadcast was attempted, even if it reports an error", async () => {
    const base = deps();
    const d = {
      ...base,
      broadcast: async (raw: Hex) => {
        await base.broadcast(raw);
        throw new Error("response lost");
      },
    };
    await expect(runDrip(d, cfg, ME)).rejects.toThrow("response lost");
    expect(await runDrip(d, cfg, ME)).toEqual({ status: "already" });
    expect(d.sent).toEqual([ME]);
  });

  it("gives the reservation back by its hash when recording fails, even if the hash was stored (lost response)", async () => {
    const base = deps();
    let fail = true;
    const d = {
      ...base,
      record: async (a: Address, tx: Hex) => {
        await base.record(a, tx); // stored, but the answer is lost
        if (fail) throw new Error("db timeout");
      },
    };
    await expect(runDrip(d, cfg, ME)).rejects.toThrow("db timeout");
    expect(d.sent).toEqual([]);
    expect(d.rows.has(ME)).toBe(false);
    fail = false;
    expect((await runDrip(d, cfg, ME)).status).toBe("sent");
  });

  it("counts the lease from before asking for it, so a late answer cannot stretch it (round 3)", async () => {
    let t = 0;
    const base = deps();
    const d = {
      ...base,
      clock: () => t,
      lease: async (h: string) => {
        t += 42_000; // the database granted the lease at once, the answer arrived 42 s later
        return base.lease(h);
      },
    };
    await expect(runDrip(d, cfg, ME)).rejects.toBeInstanceOf(DripBusy);
    expect(d.sent).toEqual([]);
  });

  it("does not broadcast after stalling long enough for the lease to lapse", async () => {
    let t = 0;
    const base = deps();
    const d = {
      ...base,
      clock: () => t,
      sign: async (to: Address, a: bigint) => {
        t += 31_000; // the process stalled
        return base.sign(to, a);
      },
    };
    await expect(runDrip(d, cfg, ME)).rejects.toBeInstanceOf(DripBusy);
    expect(d.sent).toEqual([]);
    expect(d.rows.has(ME)).toBe(false);
  });

  it("keeps the reservation of a transfer that failed on chain", async () => {
    const d = deps({ confirm: async () => false });
    await expect(runDrip(d, cfg, ME)).rejects.toThrow("did not succeed");
    expect(await runDrip(d, cfg, ME)).toEqual({ status: "already" });
  });

  it("sends one transfer at a time", async () => {
    const d = deps();
    let inside = 0;
    let most = 0;
    const slow: DripDeps = {
      ...d,
      pause: () => new Promise((r) => setTimeout(r, 2)),
      sign: async (to, amount) => {
        inside++;
        most = Math.max(most, inside);
        await new Promise((r) => setTimeout(r, 5));
        return d.sign(to, amount);
      },
      broadcast: async (raw) => {
        await d.broadcast(raw);
        inside--;
      },
    };
    const B = "0x00000000000000000000000000000000000000b2" as Address;
    const results = await Promise.all([runDrip(slow, cfg, ME), runDrip(slow, cfg, B)]);
    expect(results.map((r) => r.status)).toEqual(["sent", "sent"]);
    expect(most).toBe(1);
  });

  it("gives up and gives the reservation back while another transfer holds the wallet", async () => {
    const d = deps({ lease: async () => false });
    await expect(runDrip(d, cfg, ME)).rejects.toBeInstanceOf(DripBusy);
    expect(d.rows.has(ME)).toBe(false);
  });
});
