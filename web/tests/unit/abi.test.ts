import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { detectivesGameAbi } from "@/chain/abi";
import { deployment } from "@/chain/deployment";

const deployments = join(__dirname, "..", "..", "..", "deployments");

describe("typed ABI and deployment (spec 003 req. 2)", () => {
  it("equals deployments/DetectivesGame.abi.json", () => {
    const json: unknown = JSON.parse(readFileSync(join(deployments, "DetectivesGame.abi.json"), "utf8"));
    expect(detectivesGameAbi).toEqual(json);
  });
  it("points at the Sepolia address in deployments/sepolia.json", () => {
    const record = JSON.parse(readFileSync(join(deployments, "sepolia.json"), "utf8")) as {
      address: string;
      chainId: number;
    };
    expect(deployment.address).toBe(record.address);
    expect(deployment.chainId).toBe(11155111);
  });
});
