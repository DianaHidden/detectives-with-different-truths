import { expect } from "chai";
import { ethers, fhevm } from "hardhat";

// Spike S2 probe: the three-step public decryption works end to end in mock mode, on a random byte
// that belongs to no game.
describe("PublicDecryptProbe (spike S2)", function () {
  before(function () {
    if (!fhevm.isMock) this.skip(); // the live probe runs only through scripts/sepolia-public-decrypt.ts
  });

  it("draws, publicly decrypts through the relayer API and verifies the KMS signatures", async function () {
    const probe = await (await ethers.getContractFactory("PublicDecryptProbe")).deploy();
    await (await probe.draw()).wait();
    const handle = await probe.handle();
    const result = await fhevm.publicDecrypt([handle]);
    await (await probe.finalize(result.abiEncodedClearValues, result.decryptionProof)).wait();
    expect(await probe.verified()).to.equal(true);
    const clear = result.clearValues[handle as `0x${string}`];
    expect(BigInt(await probe.clearValue())).to.equal(clear);
  });

  it("rejects a forged clear value", async function () {
    const probe = await (await ethers.getContractFactory("PublicDecryptProbe")).deploy();
    await (await probe.draw()).wait();
    const handle = await probe.handle();
    const result = await fhevm.publicDecrypt([handle]);
    const clear = BigInt(result.clearValues[handle as `0x${string}`] as bigint);
    const forged = ethers.AbiCoder.defaultAbiCoder().encode(["uint8"], [(clear + 1n) % 256n]);
    await expect(probe.finalize(forged, result.decryptionProof)).to.be.reverted;
  });
});
