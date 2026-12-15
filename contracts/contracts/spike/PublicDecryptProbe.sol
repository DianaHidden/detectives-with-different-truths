// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, euint8} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title Public decryption probe (spike S2)
/// @author Detectives with different truths contributors
/// @notice Measures the three-step public decryption on Sepolia (makePubliclyDecryptable, relayer
/// public decrypt, checkSignatures) on a fresh random byte that belongs to no game. It holds no case,
/// clue, role card or accusation; the game contract is untouched. Spike tooling only.
contract PublicDecryptProbe is ZamaEthereumConfig {
    euint8 private _value;
    /// @notice Clear value, set once its KMS signatures are verified.
    uint8 public clearValue;
    /// @notice True once checkSignatures accepted the decryption proof.
    bool public verified;

    /// @notice A fresh random byte became publicly decryptable.
    /// @param handle Its handle.
    event ProbeDrawn(bytes32 indexed handle);

    /// @notice Draws a random byte unrelated to any game and makes it publicly decryptable.
    function draw() external {
        _value = FHE.randEuint8();
        FHE.allowThis(_value);
        FHE.makePubliclyDecryptable(_value);
        verified = false;
        emit ProbeDrawn(FHE.toBytes32(_value));
    }

    /// @notice Handle of the current probe value.
    /// @return The bytes32 handle.
    function handle() external view returns (bytes32) {
        return FHE.toBytes32(_value);
    }

    /// @notice Verifies the relayer's public decryption and stores the clear value.
    /// @param abiEncodedClear ABI-encoded clear value from the relayer.
    /// @param proof KMS decryption proof from the relayer.
    function finalize(bytes calldata abiEncodedClear, bytes calldata proof) external {
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(_value);
        FHE.checkSignatures(handles, abiEncodedClear, proof);
        clearValue = abi.decode(abiEncodedClear, (uint8));
        verified = true;
    }
}
