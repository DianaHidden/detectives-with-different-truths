// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, euint8} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title Case and clues (spec 001)
/// @author Detectives with different truths contributors
/// @notice Encrypted hidden case, 12 clues (4 per detective, exactly one false) and, in Mole mode, one
/// same-shape role card per seat. Storage and interface follow the design research
/// and the design research Sepolia testnet only.
/// @dev Branches only on public data (mode, state, slot and seat indices), never on a secret.
contract CaseAndClues is ZamaEthereumConfig {
    /// @notice Lifecycle of a game (data-model.md "State machine").
    enum GameState {
        None,
        Drawing,
        CaseDrawn,
        Active,
        Ended
    }

    /// @notice How a game ended. Set by a leak penalty in spec 001; spec 002 sets it for every ending.
    enum Outcome {
        None,
        HonestWin,
        MoleWin,
        TechnicalDraw,
        NoWinner,
        CompetitionWin,
        Abandoned
    }

    /// @notice Game mode, fixed at creation (data-model.md `Game.mode`).
    enum GameMode {
        Competition,
        Mole
    }

    /// @notice One game (data-model.md `Game`).
    /// @dev Encrypted fields: ACL contract only, except clue i (owner detectives[i / 4]) and role card i
    /// (owner detectives[i]). Mole fields are unset in Competition.
    struct Game {
        address[3] detectives;
        GameMode mode;
        GameState state;
        euint8 suspect;
        euint8 tool;
        euint8 room;
        euint8 falseSlot;
        euint8[3] perm;
        euint8[12] clues;
        euint8 moleSeat;
        euint8 caseCode;
        euint8[3] roleCards;
        uint8 nextSealStep;
        bool revealed;
        uint8 leakMask;
        uint8 eliminated;
        Outcome outcome;
    }

    /// @notice True and false masks of one category (research R1.2, data-model.md "Generation").
    /// @dev trueA1 = {s, a1}, trueA2 = {s, a2}, trueC = {s, c}; falseA = {a1, a2} (false card of role a1
    /// or a2); falseC = {c, a1} (false card of role c). 4-bit masks, one bit per value.
    struct CategoryMasks {
        euint8 trueA1;
        euint8 trueA2;
        euint8 trueC;
        euint8 falseA;
        euint8 falseC;
    }

    /// @notice A game was created. Public data only.
    /// @param gameId Game id.
    /// @param detectives Seat order of the three detectives.
    /// @param mode Game mode.
    event GameCreated(uint256 indexed gameId, address[3] detectives, GameMode mode);

    /// @notice The case was drawn (values stay encrypted).
    /// @param gameId Game id.
    event CaseDrawn(uint256 indexed gameId);

    /// @notice One sealing step finished (values stay encrypted).
    /// @param gameId Game id.
    /// @param step Step number.
    /// @param complete True when the last step finished and the game is Active.
    event CluesSealed(uint256 indexed gameId, uint8 indexed step, bool indexed complete);

    /// @notice The game ended.
    /// @param gameId Game id.
    event GameEnded(uint256 indexed gameId);

    /// @notice The case, the false slot and (Mole mode) the mole seat became publicly decryptable.
    /// @param gameId Game id.
    event CaseRevealable(uint256 indexed gameId);

    /// @notice Leaked cards were detected (research R8). Bit i of `seats` is seat i.
    /// @param gameId Game id.
    /// @param seats Seats whose leak is penalised now.
    event LeakDetected(uint256 indexed gameId, uint8 indexed seats);

    /// @notice Competition: a seat was eliminated for a leak.
    /// @param gameId Game id.
    /// @param seat The eliminated seat.
    event SeatEliminated(uint256 indexed gameId, uint8 indexed seat);

    /// @notice The outcome of a game was set.
    /// @param gameId Game id.
    /// @param outcome The outcome.
    event OutcomeSet(uint256 indexed gameId, Outcome outcome);

    /// @notice A slot index outside 0..11.
    error SlotOutOfRange();
    /// @notice A seat index outside 0..2.
    error SeatOutOfRange();
    /// @notice The detectives are not three distinct non-zero addresses.
    error InvalidDetectives();
    /// @notice The call is not allowed in the game's current state (unknown games are in None).
    error WrongState();
    /// @notice The reported seat has no undetected leak.
    error NoLeak();
    /// @notice The ending block is not final yet (reorg protection, spec 002 research R12).
    error NotFinal();

    uint8 internal constant LAST_SLOT = 11;
    uint8 internal constant LAST_SEAT = 2;
    uint8 internal constant ALL_SEATS = 7;
    /// @dev Values per category; a power of two, so randEuint8(4) is exact (research R4).
    uint8 internal constant VALUES = 4;
    /// @dev Orderings of the three wrong values per category (research R1.2).
    uint32 internal constant PERMUTATION_COUNT = 6;
    /// @dev Slots for the false clue. rem of a 32-bit draw: bias below 12 / 2^32 (research R4).
    uint32 internal constant SLOT_COUNT = 12;
    /// @dev Number of sealClues steps. One step fits the HCU limits by estimate;
    /// to be confirmed on Sepolia (T033) and split if needed.
    uint8 internal constant SEAL_STEPS = 1;
    uint8 internal constant LOW_NIBBLE = 0x0f;
    /// @dev Seats for the mole. rem of a 32-bit draw: bias below 3 / 2^32.
    uint32 internal constant SEAT_COUNT = 3;
    /// @dev Role-card value of an honest detective; the mole's card holds the case code 0..63.
    uint8 internal constant HONEST_CARD = 255;

    /// @dev Public slot categories, research R1.2: 0 suspect, 1 tool, 2 room. Detective k is the expert
    /// of category k (slots 4k and 4k + 1); slots 4k + 2 and 4k + 3 hold the other two categories.
    bytes12 internal constant SLOT_CATEGORIES = hex"000001020101000202020001";

    uint256 internal nextGameId;
    mapping(uint256 gameId => Game game) internal games;

    // ------------------------------------------------------------------------------------------
    // State-changing functions (implemented in later tasks)
    // ------------------------------------------------------------------------------------------

    /// @dev Takes the next id from the single counter (spec 002 research R13: tableId == gameId).
    function _reserveGameId() internal returns (uint256 gameId) {
        gameId = nextGameId;
        ++nextGameId;
    }

    /// @dev Initialises a game on an id reserved by `_reserveGameId`; never allocates an id itself.
    /// Spec 001's tests reach it through the harness's `createGame`; spec 002 through its tables.
    function _initGame(uint256 gameId, address[3] memory detectives, GameMode mode) internal {
        if (!_validDetectives(detectives[0], detectives[1], detectives[2])) revert InvalidDetectives();
        Game storage g = games[gameId];
        if (gameId + 1 > nextGameId || g.state != GameState.None) revert WrongState();
        g.detectives = detectives;
        g.mode = mode;
        g.state = GameState.Drawing;
        emit GameCreated(gameId, detectives, mode);
    }

    /// @dev Three distinct addresses, none zero and none this contract: the contract holds allowThis on
    /// every card, so as a seat it would look like a leak of the other seats (review 001-codex-contract-2).
    function _validDetectives(address d0, address d1, address d2) internal view returns (bool) {
        bool none = d0 == address(0) || d1 == address(0) || d2 == address(0);
        bool self = d0 == address(this) || d1 == address(this) || d2 == address(this);
        return !none && !self && d0 != d1 && d0 != d2 && d1 != d2;
    }

    /// @notice Drawing -> CaseDrawn: case, permutations, false slot and, in Mole mode, the mole seat.
    /// @dev No branch on any secret. Every stored handle gets allowThis only (contract-only).
    /// @param gameId Game id.
    function drawCase(uint256 gameId) external virtual {
        Game storage g = games[gameId];
        if (g.state != GameState.Drawing) revert WrongState();

        g.suspect = FHE.allowThis(FHE.randEuint8(VALUES));
        g.tool = FHE.allowThis(FHE.randEuint8(VALUES));
        g.room = FHE.allowThis(FHE.randEuint8(VALUES));
        for (uint256 k = 0; k < 3; ++k) {
            g.perm[k] = FHE.allowThis(FHE.asEuint8(FHE.rem(FHE.randEuint32(), PERMUTATION_COUNT)));
        }
        g.falseSlot = FHE.allowThis(FHE.asEuint8(FHE.rem(FHE.randEuint32(), SLOT_COUNT)));
        if (g.mode == GameMode.Mole) {
            g.moleSeat = FHE.allowThis(FHE.asEuint8(FHE.rem(FHE.randEuint32(), SEAT_COUNT)));
        }

        g.state = GameState.CaseDrawn;
        emit CaseDrawn(gameId);
    }

    /// @notice CaseDrawn -> ... -> Active: seals the clues (and, in Mole mode, the role cards) in steps.
    /// @dev Steps run in order; a reverted step leaves the state unchanged and can be retried. Clue i
    /// gets allowThis and allow(detectives[i / 4]) only. No branch on any secret.
    /// @param gameId Game id.
    /// @param step The next step number (0-based).
    function sealClues(uint256 gameId, uint8 step) external virtual {
        Game storage g = games[gameId];
        if (g.state != GameState.CaseDrawn || step != g.nextSealStep) revert WrongState();
        if (step == 0) _beforeFirstGrant(gameId);

        CategoryMasks[3] memory cats;
        cats[0] = _categoryMasks(g.suspect, g.perm[0]);
        cats[1] = _categoryMasks(g.tool, g.perm[1]);
        cats[2] = _categoryMasks(g.room, g.perm[2]);
        for (uint8 slot = 0; slot < SLOT_COUNT; ++slot) {
            g.clues[slot] = _sealSlot(g, cats[uint8(SLOT_CATEGORIES[slot])], slot);
        }

        g.nextSealStep = step + 1;
        bool complete = g.nextSealStep == SEAL_STEPS;
        if (complete && g.mode == GameMode.Mole) _sealRoleCards(g);
        if (complete) g.state = GameState.Active;
        emit CluesSealed(gameId, step, complete);
        if (complete) _onActive(gameId);
    }

    /// @notice Ended only, once: makes the case, the false slot and, in Mole mode, the mole seat public.
    /// @dev Never makes a clue, a permutation, the case code or a role card publicly decryptable.
    /// @param gameId Game id.
    function reveal(uint256 gameId) external virtual {
        Game storage g = games[gameId];
        if (g.state != GameState.Ended || g.revealed) revert WrongState();
        if (!_canReveal(gameId)) revert NotFinal();
        g.revealed = true;
        FHE.makePubliclyDecryptable(g.suspect);
        FHE.makePubliclyDecryptable(g.tool);
        FHE.makePubliclyDecryptable(g.room);
        FHE.makePubliclyDecryptable(g.falseSlot);
        if (g.mode == GameMode.Mole) FHE.makePubliclyDecryptable(g.moleSeat);
        _onReveal(gameId);
        emit CaseRevealable(gameId);
    }

    /// @notice Reports that a seat's cards leaked (research R8); anyone may call it while the game is
    /// Active. Mole mode: the game ends; `settleLeak` sets the winner after `reveal`. Competition: every
    /// newly leaked seat is eliminated; when all three are, the game ends with no winner.
    /// @dev Reads public ACL state only; no FHE operation, no branch on a secret, so the gas does not
    /// depend on the mole seat.
    /// @param gameId Game id.
    /// @param seat The leaking seat 0..2.
    function reportLeak(uint256 gameId, uint8 seat) external virtual {
        if (seat > LAST_SEAT) revert SeatOutOfRange();
        Game storage g = games[gameId];
        if (g.state != GameState.Active) revert WrongState();
        uint8 fresh = _detectLeaks(g) & ~g.eliminated;
        if (fresh & (uint8(1) << seat) == 0) revert NoLeak();
        _penalise(gameId, g, fresh);
    }

    /// @notice Mole mode, after a leak ended the game and `reveal` ran: verifies the public decryption of
    /// the mole seat and sets the outcome. Only the mole leaked: the honest detectives win. Only honest
    /// detectives leaked: the mole wins. The mole and an honest detective leaked: technical draw.
    /// @param gameId Game id.
    /// @param abiEncodedMoleSeat ABI-encoded clear mole seat from the relayer.
    /// @param proof KMS decryption proof from the relayer.
    function settleLeak(uint256 gameId, bytes calldata abiEncodedMoleSeat, bytes calldata proof) external virtual {
        Game storage g = games[gameId];
        if (!g.revealed || g.leakMask == 0 || g.outcome != Outcome.None) revert WrongState();
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(g.moleSeat);
        FHE.checkSignatures(handles, abiEncodedMoleSeat, proof);
        uint8 moleBit = uint8(1) << abi.decode(abiEncodedMoleSeat, (uint8));
        if (g.leakMask == moleBit) _setOutcome(gameId, g, Outcome.HonestWin);
        else if (g.leakMask & moleBit == 0) _setOutcome(gameId, g, Outcome.MoleWin);
        else _setOutcome(gameId, g, Outcome.TechnicalDraw);
    }

    /// @dev For spec 002 (review 001-codex-contract-2, high 1): every function that changes the game
    /// (open, submit, close, prove, annul, finalize) first validates its own call and then calls this;
    /// when it returns true the penalty has applied and the function returns without its own effect.
    /// So the winner depends only on when a leak happened, never on the order of the calls after it
    /// (cases RT-100 to RT-109). Same rules as `reportLeak`.
    function _checkLeaks(uint256 gameId) internal returns (bool penalised) {
        Game storage g = games[gameId];
        uint8 fresh = _detectLeaks(g) & ~g.eliminated;
        if (fresh == 0) return false;
        _penalise(gameId, g, fresh);
        return true;
    }

    /// @dev Applies the penalty for the seats in `fresh` (all public data).
    function _penalise(uint256 gameId, Game storage g, uint8 fresh) internal {
        emit LeakDetected(gameId, fresh);
        if (g.mode == GameMode.Mole) {
            g.leakMask = fresh;
            _endGame(gameId);
            return;
        }
        for (uint8 seat = 0; seat < SEAT_COUNT; ++seat) {
            if (fresh & (uint8(1) << seat) != 0) emit SeatEliminated(gameId, seat);
        }
        g.eliminated |= fresh;
        if (g.eliminated == ALL_SEATS) {
            _endGame(gameId);
            _setOutcome(gameId, g, Outcome.NoWinner);
        }
    }

    function _setOutcome(uint256 gameId, Game storage g, Outcome outcome) internal {
        g.outcome = outcome;
        emit OutcomeSet(gameId, outcome);
    }

    /// @dev Bit i set if seat i leaked: one of its cards (4 clues and, in Mole mode, its role card) is
    /// publicly decryptable or allowed to another seat, or the seat delegated user decryption for this
    /// contract to another seat. The same checks run for every seat, whatever the mole seat.
    function _detectLeaks(Game storage g) internal view returns (uint8 mask) {
        for (uint8 seat = 0; seat < SEAT_COUNT; ++seat) {
            bool leaked = _delegatedToSeat(g, seat);
            for (uint8 k = 0; k < 4; ++k) {
                leaked = _cardLeaked(g, g.clues[seat * 4 + k], seat) || leaked;
            }
            if (g.mode == GameMode.Mole) leaked = _cardLeaked(g, g.roleCards[seat], seat) || leaked;
            if (leaked) mask |= uint8(1) << seat;
        }
    }

    function _cardLeaked(Game storage g, euint8 card, uint8 owner) internal view returns (bool leaked) {
        leaked = FHE.isPubliclyDecryptable(card);
        for (uint8 other = 0; other < SEAT_COUNT; ++other) {
            if (other != owner && FHE.isAllowed(card, g.detectives[other])) leaked = true;
        }
    }

    function _delegatedToSeat(Game storage g, uint8 owner) internal view returns (bool delegated) {
        for (uint8 other = 0; other < SEAT_COUNT; ++other) {
            if (other == owner) continue;
            uint64 expiry = FHE.getDelegatedUserDecryptionExpirationDate(
                g.detectives[owner],
                g.detectives[other],
                address(this)
            );
            // Active while expiry >= block.timestamp (ACL.isHandleDelegatedForUserDecryption).
            if (uint256(expiry) + 1 > block.timestamp) delegated = true;
        }
    }

    /// @dev Active -> Ended. Spec 002 calls this when a game finishes; spec 001 only from the harness.
    function _endGame(uint256 gameId) internal {
        Game storage g = games[gameId];
        if (g.state != GameState.Active) revert WrongState();
        g.state = GameState.Ended;
        emit GameEnded(gameId);
        _onEnd(gameId);
    }

    /// @dev Hook before the first ACL grant of a game (spec 002: delegation recheck). No-op here.
    // solhint-disable-next-line no-empty-blocks
    function _beforeFirstGrant(uint256 gameId) internal virtual {}

    /// @dev Hook when sealing completes and the game becomes Active (spec 002: deadline). No-op here.
    // solhint-disable-next-line no-empty-blocks
    function _onActive(uint256 gameId) internal virtual {}

    /// @dev Hook after every ending (spec 002: ending block for the finality check). No-op here.
    // solhint-disable-next-line no-empty-blocks
    function _onEnd(uint256 gameId) internal virtual {}

    /// @dev Hook inside `reveal` (spec 002: archived agreed triples). No-op here.
    // solhint-disable-next-line no-empty-blocks
    function _onReveal(uint256 gameId) internal virtual {}

    /// @dev Whether `reveal` may run now (spec 002: only after finality, never for abandoned games).
    function _canReveal(uint256 gameId) internal view virtual returns (bool) {
        return games[gameId].state == GameState.Ended;
    }

    // ------------------------------------------------------------------------------------------
    // Clue generation (no branch on secrets)
    // ------------------------------------------------------------------------------------------

    /// @dev Mole mode: the case code (contract only) and one same-shape role card per seat, card i
    /// allowed to detectives[i] only. Same operations in the same order for every seat.
    function _sealRoleCards(Game storage g) internal {
        euint8 caseCode = FHE.add(FHE.add(FHE.shl(g.suspect, 4), FHE.shl(g.tool, 2)), g.room);
        g.caseCode = FHE.allowThis(caseCode);
        euint8 honest = FHE.asEuint8(HONEST_CARD);
        for (uint8 seat = 0; seat < SEAT_COUNT; ++seat) {
            euint8 card = FHE.select(FHE.eq(g.moleSeat, seat), caseCode, honest);
            FHE.allowThis(card);
            FHE.allow(card, g.detectives[seat]);
            g.roleCards[seat] = card;
        }
    }

    /// @dev Mask of one slot: the false card if the slot is the false slot, else the true card.
    function _sealSlot(Game storage g, CategoryMasks memory c, uint8 slot) internal returns (euint8 mask) {
        uint8 role = slot % 4; // 0: a1, 1: a2, 2 and 3: c (research R1.2)
        euint8 trueMask = role == 0 ? c.trueA1 : (role == 1 ? c.trueA2 : c.trueC);
        euint8 falseMask = role < 2 ? c.falseA : c.falseC;
        mask = FHE.select(FHE.eq(g.falseSlot, slot), falseMask, trueMask);
        FHE.allowThis(mask);
        FHE.allow(mask, g.detectives[slot / 4]);
    }

    /// @dev Masks of one category from its true value s (0..3) and permutation index p (0..5).
    /// Permutation p gives the offset index (0..2) of roles (a1, a2, c), as tools/clue-scheme PERMUTATIONS:
    /// a1 = p / 2; a2 = 1 for p in {0, 5}, 0 for p in {2, 4}, 2 for p in {1, 3}; c is the remaining one.
    function _categoryMasks(euint8 s, euint8 p) internal returns (CategoryMasks memory m) {
        euint8 truth = FHE.shl(FHE.asEuint8(1), s);
        euint8 doubled = FHE.or(truth, FHE.shl(truth, 4));
        euint8 w1 = _rotated(doubled, 1);
        euint8 w2 = _rotated(doubled, 2);
        euint8 w3 = _rotated(doubled, 3);

        euint8 a1 = FHE.select(FHE.lt(p, 2), w1, FHE.select(FHE.lt(p, 4), w2, w3));
        euint8 a2 = FHE.select(
            FHE.or(FHE.eq(p, 2), FHE.eq(p, 4)),
            w1,
            FHE.select(FHE.or(FHE.eq(p, 0), FHE.eq(p, 5)), w2, w3)
        );
        euint8 cBit = FHE.xor(FHE.xor(FHE.xor(truth, a1), a2), LOW_NIBBLE);

        m.trueA1 = FHE.or(truth, a1);
        m.trueA2 = FHE.or(truth, a2);
        m.trueC = FHE.or(truth, cBit);
        m.falseA = FHE.or(a1, a2);
        m.falseC = FHE.or(cBit, a1);
    }

    /// @dev Bit of (s + offset) mod 4 from the doubled mask (bits s and s + 4): shift, fold the high
    /// nibble onto the low one.
    function _rotated(euint8 doubled, uint8 offset) internal returns (euint8) {
        euint8 shifted = FHE.shl(doubled, offset);
        return FHE.or(FHE.and(shifted, LOW_NIBBLE), FHE.shr(shifted, 4));
    }

    // ------------------------------------------------------------------------------------------
    // Views (handles only; decryption needs ACL)
    // ------------------------------------------------------------------------------------------

    /// @notice State of a game.
    /// @param gameId Game id.
    /// @return The game state (None for an unknown id).
    function stateOf(uint256 gameId) external view returns (GameState) {
        return games[gameId].state;
    }

    /// @notice Mode of a game.
    /// @param gameId Game id.
    /// @return The game mode.
    function modeOf(uint256 gameId) external view returns (GameMode) {
        return games[gameId].mode;
    }

    /// @notice Detectives of a game, in seat order.
    /// @param gameId Game id.
    /// @return The three detective addresses.
    function detectivesOf(uint256 gameId) external view returns (address[3] memory) {
        return games[gameId].detectives;
    }

    /// @notice Handle of one clue; only its owner can decrypt it.
    /// @param gameId Game id.
    /// @param slot Slot 0..11.
    /// @return The clue handle.
    function clueHandle(uint256 gameId, uint8 slot) external view returns (euint8) {
        if (slot > LAST_SLOT) revert SlotOutOfRange();
        return games[gameId].clues[slot];
    }

    /// @notice Handles of the case; nobody can decrypt them before the game ends.
    /// @param gameId Game id.
    /// @return suspect Suspect handle.
    /// @return tool Tool handle.
    /// @return room Room handle.
    function caseHandles(uint256 gameId) external view returns (euint8 suspect, euint8 tool, euint8 room) {
        Game storage g = games[gameId];
        return (g.suspect, g.tool, g.room);
    }

    /// @notice Handle of the false slot; nobody can decrypt it before the game ends.
    /// @param gameId Game id.
    /// @return The false-slot handle.
    function falseSlotHandle(uint256 gameId) external view returns (euint8) {
        return games[gameId].falseSlot;
    }

    /// @notice Handle of a role card (Mole mode); only its seat can decrypt it.
    /// @param gameId Game id.
    /// @param seat Seat 0..2.
    /// @return The role-card handle.
    function roleCardHandle(uint256 gameId, uint8 seat) external view returns (euint8) {
        if (seat > LAST_SEAT) revert SeatOutOfRange();
        return games[gameId].roleCards[seat];
    }

    /// @notice Handle of the mole seat (Mole mode); nobody can decrypt it before the game ends.
    /// @param gameId Game id.
    /// @return The mole-seat handle.
    function moleSeatHandle(uint256 gameId) external view returns (euint8) {
        return games[gameId].moleSeat;
    }

    /// @notice Outcome of a game (None until set).
    /// @param gameId Game id.
    /// @return The outcome.
    function outcomeOf(uint256 gameId) external view returns (Outcome) {
        return games[gameId].outcome;
    }

    /// @notice Seats penalised for a leak: Mole mode, the leakers that ended the game; Competition, the
    /// eliminated seats. Bit i is seat i.
    /// @param gameId Game id.
    /// @return leakMask Mole mode leakers.
    /// @return eliminated Competition eliminated seats.
    function leaksOf(uint256 gameId) external view returns (uint8 leakMask, uint8 eliminated) {
        Game storage g = games[gameId];
        return (g.leakMask, g.eliminated);
    }

    /// @notice Seats whose cards are leaked right now (public ACL state), for clients and the UI.
    /// @param gameId Game id.
    /// @return Bit i set if seat i leaked.
    function detectLeaks(uint256 gameId) external view returns (uint8) {
        Game storage g = games[gameId];
        if (g.state != GameState.Active && g.state != GameState.Ended) return 0;
        return _detectLeaks(g);
    }

    /// @notice Public category of a slot (research R1.2).
    /// @param slot Slot 0..11.
    /// @return 0 suspect, 1 tool, 2 room.
    function slotCategory(uint8 slot) external pure returns (uint8) {
        if (slot > LAST_SLOT) revert SlotOutOfRange();
        return uint8(SLOT_CATEGORIES[slot]);
    }

    /// @notice Owner seat of a slot: slot / 4.
    /// @param slot Slot 0..11.
    /// @return Seat 0..2.
    function slotOwner(uint8 slot) external pure returns (uint8) {
        if (slot > LAST_SLOT) revert SlotOutOfRange();
        return slot / 4;
    }
}
