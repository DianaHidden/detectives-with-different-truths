// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, euint8} from "@fhevm/solidity/lib/FHE.sol";

import {DetectivesGame} from "../DetectivesGame.sol";

/// @title Test-only harness for spec 002 (never deployed to Sepolia)
/// @author Detectives with different truths contributors
/// @notice Runs the round catalogue with its own durations and deadlines, and sets a made-up case chosen
/// by the test (constitution 1.5.0, principle I: test data, not a game secret). The production contract
/// has none of these functions; a test checks that.
contract DetectivesGameHarness is DetectivesGame {
    uint64 internal constant CATALOGUE_WINDOW = 180;
    uint64 internal constant CATALOGUE_GRACE = 600;

    /// @notice Drawing -> CaseDrawn with a made-up case and mole seat chosen by the test.
    /// @dev Permutations and the false slot are drawn at random as in production; the chosen values get
    /// handles of their own (`_fresh`). Sealing (clues, role
    /// cards, ACL) then runs the unchanged spec 001 code.
    /// @param gameId Game id.
    /// @param suspect Suspect 0..3.
    /// @param tool Tool 0..3.
    /// @param room Room 0..3.
    /// @param moleSeat Mole seat 0..2 (ignored in Competition).
    function drawCaseForTest(uint256 gameId, uint8 suspect, uint8 tool, uint8 room, uint8 moleSeat) external {
        Game storage g = games[gameId];
        if (g.state != GameState.Drawing) revert WrongState();
        if (suspect > VALUES - 1 || tool > VALUES - 1 || room > VALUES - 1 || moleSeat > LAST_SEAT) {
            revert WrongState();
        }
        g.suspect = FHE.allowThis(_fresh(suspect));
        g.tool = FHE.allowThis(_fresh(tool));
        g.room = FHE.allowThis(_fresh(room));
        for (uint256 k = 0; k < 3; ++k) {
            g.perm[k] = FHE.allowThis(FHE.asEuint8(FHE.rem(FHE.randEuint32(), PERMUTATION_COUNT)));
        }
        g.falseSlot = FHE.allowThis(FHE.asEuint8(FHE.rem(FHE.randEuint32(), SLOT_COUNT)));
        if (g.mode == GameMode.Mole) g.moleSeat = FHE.allowThis(_fresh(moleSeat));
        g.state = GameState.CaseDrawn;
        emit CaseDrawn(gameId);
    }

    /// @dev The value with a handle of its own: trivial encryption is deterministic, so asEuint8(v) would
    /// share one handle across games (and a reveal of one game would make another's case look public).
    /// and(random, 0) + v keeps the value and gives a fresh handle.
    function _fresh(uint8 value) internal returns (euint8) {
        return FHE.add(FHE.and(FHE.randEuint8(), uint8(0)), value);
    }

    /// @dev Catalogue window (research R7).
    function _window() internal pure override returns (uint64) {
        return CATALOGUE_WINDOW;
    }

    /// @dev Catalogue grace (research R7).
    function _grace() internal pure override returns (uint64) {
        return CATALOGUE_GRACE;
    }

    /// @dev Any positive timer, so each catalogue case can set its own deadline (research R7).
    function _timerAllowed(GameMode, uint32 timerSeconds) internal pure override returns (bool) {
        return timerSeconds > 0;
    }
}
