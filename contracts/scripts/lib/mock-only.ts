// Review 001-codex-contract, finding 5: the test suite runs only in the in-process FHEVM mock. It deploys
// contracts and plays up to 1,200 games, so on a live network it would spend test ETH outside the spike
// scripts. hardhat.config.ts runs this as a Mocha root hook for every test run, whatever files are
// selected. Live checks are the explicit `sepolia:*` npm scripts, never `hardhat test --network ...`.
export function assertMockOnly(isMock: boolean, networkName: string): void {
  if (!isMock || networkName !== "hardhat") {
    throw new Error(`Tests run only in the FHEVM mock (network "hardhat"), not on "${networkName}"`);
  }
}
