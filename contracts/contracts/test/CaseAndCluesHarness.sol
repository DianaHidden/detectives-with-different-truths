// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {CaseAndClues} from "../CaseAndClues.sol";

/// @title Test-only harness for spec 001
/// @author Detectives with different truths contributors
/// @notice Lets spec 001 end a game before spec 002 (game flow) exists, to test the reveal.
/// Never deployed to Sepolia.
contract CaseAndCluesHarness is CaseAndClues {
    /// @notice Creates a game for three detectives (spec 001 tests; spec 002 uses tables instead).
    /// @param detectives Three distinct non-zero addresses, in seat order.
    /// @param mode Game mode.
    /// @return gameId The new game id.
    function createGame(address[3] calldata detectives, GameMode mode) external returns (uint256 gameId) {
        gameId = _reserveGameId();
        _initGame(gameId, detectives, mode);
    }

    /// @notice Active -> Ended, so spec 001 can test the reveal.
    /// @param gameId Game id.
    function endGameForTest(uint256 gameId) external {
        _endGame(gameId);
    }

    /// @notice Runs the spec 002 leak hook (round close, finalize) directly.
    /// @param gameId Game id.
    function checkLeaksForTest(uint256 gameId) external {
        _checkLeaks(gameId);
    }
}
