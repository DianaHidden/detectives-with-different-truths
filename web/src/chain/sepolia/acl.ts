// The parts of Zama's ACL contract the site uses (research R5; checked in @fhevm/host-contracts and
// @fhevm/solidity 0.11.1 ZamaConfig for chain id 11155111).
import { parseAbi } from "viem";

export const SEPOLIA_ACL = "0xf0Ffdc93b7E186bC2f8CB3dAA75D86d1930A433D" as const;

export const aclAbi = parseAbi([
  "function getUserDecryptionDelegationExpirationDate(address delegator, address delegate, address contractAddress) view returns (uint64)",
  "function revokeDelegationForUserDecryption(address delegate, address contractAddress)",
  "function isAllowedForDecryption(bytes32 handle) view returns (bool)",
  "event Allowed(address indexed caller, address indexed account, bytes32 handle)",
  "event AllowedForDecryption(address indexed caller, bytes32[] handlesList)",
  "event DelegatedForUserDecryption(address indexed delegator, address indexed delegate, address contractAddress, uint64 delegationCounter, uint64 oldExpirationDate, uint64 newExpirationDate)",
  "event RevokedDelegationForUserDecryption(address indexed delegator, address indexed delegate, address contractAddress, uint64 delegationCounter, uint64 oldExpirationDate)",
]);
