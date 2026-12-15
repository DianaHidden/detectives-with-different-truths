// T027 (spec 002, US5): the production contract fits the EIP-170 limit (research R4). The test harness
// is never deployed and may exceed it in the mock network only.
import { expect } from "chai";
import { artifacts } from "hardhat";

const LIMIT = 24_576;

describe("DetectivesGame: bytecode size (T027)", function () {
  it(`runtime bytecode is below ${LIMIT} bytes`, async function () {
    const artifact = await artifacts.readArtifact("DetectivesGame");
    const size = (artifact.deployedBytecode.length - 2) / 2;
    console.log(`      DetectivesGame runtime bytecode: ${size} bytes (limit ${LIMIT}, margin ${LIMIT - size})`);
    expect(size).to.be.lessThan(LIMIT);
  });
});
