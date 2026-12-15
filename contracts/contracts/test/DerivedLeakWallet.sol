// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, ebool, euint8} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title Test-only wallet with code that sits at a seat (known limit of leak detection)
/// @author Detectives with different truths contributors
/// @notice A seat whose address has code can compute on its own card and publish only the derived
/// result (here "my card is 255"), leaving the card's own ACL untouched. detectLeaks does not see it.
/// This documents the accepted residual risk (docs/privacy-model.md, "Limits of the guarantee").
/// Never deployed to Sepolia.
contract DerivedLeakWallet is ZamaEthereumConfig {
    /// @notice The derived handle made public.
    /// @param handle The published ebool handle.
    event DerivedPublished(bytes32 indexed handle);

    /// @notice Publishes eq(card, 255) for a card this wallet owns.
    /// @param card Handle of the wallet's own role card.
    function publishIsHonest(bytes32 card) external {
        ebool honest = FHE.eq(euint8.wrap(card), uint8(255));
        FHE.makePubliclyDecryptable(honest);
        emit DerivedPublished(ebool.unwrap(honest));
    }
}
