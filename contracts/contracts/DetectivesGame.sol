// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, ebool, euint8, externalEuint8} from "@fhevm/solidity/lib/FHE.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";

import {CaseAndClues} from "./CaseAndClues.sol";

/// @title Detectives with different truths: game flow (spec 002)
/// @author Detectives with different truths contributors
/// @notice Tables with per-seat invites, Mole accusation rounds, encrypted Competition accusations, the
/// leak rule in every game-changing call, the timer, and the reveal after finality. Builds on spec 001's
/// CaseAndClues (case, clues, role cards, leak detection). Sepolia testnet only.
/// @dev Interface: the design research Storage: data-model.md.
/// Branches only on public data, never on a secret.
contract DetectivesGame is CaseAndClues, EIP712 {
    /// @notice State of a Mole round (data-model.md `Round.state`).
    enum RoundState {
        None,
        Open,
        Waiting,
        Resolved,
        Annulled
    }

    /// @notice State of a Competition accusation (data-model.md `Accusation.state`).
    enum AccState {
        None,
        Pending,
        Resolved,
        Cancelled
    }

    /// @notice A table before and after it becomes a game (data-model.md `Table`). tableId == gameId.
    // solhint-disable-next-line gas-struct-packing
    struct Table {
        address creator;
        GameMode mode;
        uint32 timerSeconds;
        uint8 accusations;
        uint8 seatedMask;
        address[3] seats;
        address[3] inviteSigner;
        uint32[3] inviteVersion;
    }

    /// @notice One Mole round (data-model.md `Round`).
    struct Round {
        RoundState state;
        uint64 openedAt;
        uint64 closesAt;
        uint8 submittedMask;
        uint8 clearResult;
        euint8[3] codes;
        euint8 result;
        euint8 agreedCandidate;
    }

    /// @notice Mole round bookkeeping of a game (data-model.md `RoundGame`).
    struct RoundGame {
        uint8 accusationsLeft;
        uint8 openings;
        bool drawAtDeadline;
        euint8[] archived;
        mapping(uint8 roundId => Round round) rounds;
    }

    /// @notice One Competition accusation (data-model.md `Accusation`).
    // solhint-disable-next-line gas-struct-packing
    struct Accusation {
        uint8 seat;
        AccState state;
        bool clearCorrect;
        uint64 madeAt;
        euint8 code;
        ebool correct;
    }

    /// @notice Timing and Competition bookkeeping of a game (data-model.md `Game` additions).
    struct Timing {
        uint64 activeAt;
        uint64 deadline;
        uint64 endBlock;
        uint8 winnerSeat;
        uint16 accusationCount;
        uint16 pendingId;
    }

    // ------------------------------------------------------------------------------------------
    // Events (public data only)
    // ------------------------------------------------------------------------------------------

    /// @notice A table was created; the creator sits at seat 0.
    /// @param tableId Table (and game) id.
    /// @param creator Creator address.
    /// @param mode Game mode.
    /// @param timerSeconds Game timer.
    /// @param accusations Mole N (0 in Competition).
    event TableCreated(
        uint256 indexed tableId,
        address indexed creator,
        GameMode mode,
        uint32 timerSeconds,
        uint8 accusations
    );
    /// @notice A player took a seat.
    /// @param tableId Table id.
    /// @param seat Seat 1 or 2.
    /// @param player Player address.
    event PlayerJoined(uint256 indexed tableId, uint8 indexed seat, address indexed player);
    /// @notice The creator replaced a free seat's invite key.
    /// @param tableId Table id.
    /// @param seat Seat 1 or 2.
    /// @param inviteVersion New invite version of that seat.
    event InviteReissued(uint256 indexed tableId, uint8 indexed seat, uint32 indexed inviteVersion);
    /// @notice A seated player left a table that had not started.
    /// @param tableId Table id.
    /// @param seat Seat that left.
    event TableAbandoned(uint256 indexed tableId, uint8 indexed seat);
    /// @notice A Mole round was opened.
    /// @param gameId Game id.
    /// @param roundId Round number.
    event RoundOpened(uint256 indexed gameId, uint8 indexed roundId);
    /// @notice A seat submitted (triple or pass, indistinguishable).
    /// @param gameId Game id.
    /// @param roundId Round number.
    /// @param seat Seat.
    event Submitted(uint256 indexed gameId, uint8 indexed roundId, uint8 indexed seat);
    /// @notice A round was closed.
    /// @param gameId Game id.
    /// @param roundId Round number.
    /// @param submissions Number of submissions (passes included).
    event RoundClosed(uint256 indexed gameId, uint8 indexed roundId, uint8 indexed submissions);
    /// @notice A round result was applied (0 no agreement, 1 correct, 2 wrong).
    /// @param gameId Game id.
    /// @param roundId Round number.
    /// @param result The result.
    event RoundResolved(uint256 indexed gameId, uint8 indexed roundId, uint8 indexed result);
    /// @notice A round was annulled.
    /// @param gameId Game id.
    /// @param roundId Round number.
    event RoundAnnulled(uint256 indexed gameId, uint8 indexed roundId);
    /// @notice A Competition accusation was made (the accused code stays encrypted).
    /// @param gameId Game id.
    /// @param accusationId Accusation id.
    /// @param seat Accusing seat.
    event Accused(uint256 indexed gameId, uint16 indexed accusationId, uint8 indexed seat);
    /// @notice A Competition accusation was resolved.
    /// @param gameId Game id.
    /// @param accusationId Accusation id.
    /// @param correct Whether it was correct.
    event AccusationResolved(uint256 indexed gameId, uint16 indexed accusationId, bool indexed correct);
    /// @notice A Competition accusation was cancelled after its grace.
    /// @param gameId Game id.
    /// @param accusationId Accusation id.
    event AccusationCancelled(uint256 indexed gameId, uint16 indexed accusationId);

    // ------------------------------------------------------------------------------------------
    // Errors (no data)
    // ------------------------------------------------------------------------------------------

    /// @notice The caller is not seated at this table, or is eliminated.
    error NotSeated();
    /// @notice The invite signature, seat or signer is not valid.
    error BadInvite();
    /// @notice A user-decryption delegation is active between two players of the table.
    error ActiveDelegation();
    /// @notice The timer is outside the mode's allowed range.
    error BadTimer();
    /// @notice N is not 1 or 2 in Mole mode.
    error BadAccusations();
    /// @notice An encrypted input came without an input proof.
    error EmptyInputProof();
    /// @notice This encrypted input was already used.
    error InputReused();
    /// @notice The call belongs to the other mode.
    error WrongMode();

    // ------------------------------------------------------------------------------------------
    // Constants and storage
    // ------------------------------------------------------------------------------------------

    uint32 internal constant COMPETITION_MIN = 600;
    uint32 internal constant COMPETITION_MAX = 1200;
    uint32 internal constant MOLE_MIN = 1200;
    uint32 internal constant MOLE_MAX = 1800;
    uint64 internal constant WINDOW_SECONDS = 120;
    uint64 internal constant GRACE_SECONDS = 180;
    uint8 internal constant MAX_OPENINGS = 6;
    /// @dev Zama "Reorgs handling": reveal only when block.number > endBlock + 95 (research R12).
    uint64 internal constant FINALITY_BLOCKS = 95;
    uint8 internal constant CASE_CODES = 64;
    uint8 internal constant NO_AGREEMENT = 255;
    // EIP-712 type string; its length is fixed by the standard.
    bytes32 internal constant JOIN_TYPEHASH = // solhint-disable-next-line gas-small-strings
    keccak256("Join(uint256 tableId,uint8 seat,uint32 inviteVersion,address player)");

    mapping(uint256 tableId => Table table) internal tables;
    mapping(uint256 gameId => RoundGame roundGame) internal roundGames;
    mapping(uint256 gameId => Timing timing) internal timings;
    mapping(uint256 gameId => mapping(uint16 accusationId => Accusation accusation)) internal accusationRecords;
    /// @dev data-model.md `Inputs.used`: every accepted input handle, contract-wide (research R1).
    mapping(bytes32 handle => bool used) internal usedInputs;
    /// @dev Invite signers ever set at a table, so none can be reused (research R5).
    mapping(uint256 tableId => mapping(address signer => bool used)) internal usedSigners;

    constructor() EIP712("DetectivesGame", "1") {}

    // ------------------------------------------------------------------------------------------
    // Seating
    // ------------------------------------------------------------------------------------------

    /// @notice Creates a table; the creator sits at seat 0. tableId == gameId (research R13).
    /// @param mode Game mode.
    /// @param timerSeconds Game timer within the mode's range.
    /// @param accusations Mole N (1 or 2); ignored in Competition.
    /// @param inviteSigner1 Public address of seat 1's invite key.
    /// @param inviteSigner2 Public address of seat 2's invite key.
    /// @return tableId The table (and game) id.
    function createTable(
        GameMode mode,
        uint32 timerSeconds,
        uint8 accusations,
        address inviteSigner1,
        address inviteSigner2
    ) external virtual returns (uint256 tableId) {
        if (!_timerAllowed(mode, timerSeconds)) revert BadTimer();
        if (mode == GameMode.Mole && (accusations == 0 || accusations > 2)) revert BadAccusations();
        if (inviteSigner1 == address(0) || inviteSigner2 == address(0) || inviteSigner1 == inviteSigner2) {
            revert BadInvite();
        }
        tableId = _reserveGameId();
        Table storage t = tables[tableId];
        t.creator = msg.sender;
        t.mode = mode;
        t.timerSeconds = timerSeconds;
        t.accusations = mode == GameMode.Mole ? accusations : 0;
        t.seats[0] = msg.sender;
        t.seatedMask = 1;
        t.inviteSigner[1] = inviteSigner1;
        t.inviteSigner[2] = inviteSigner2;
        usedSigners[tableId][inviteSigner1] = true;
        usedSigners[tableId][inviteSigner2] = true;
        emit TableCreated(tableId, msg.sender, mode, timerSeconds, t.accusations);
    }

    /// @notice Takes seat 1 or 2 with that seat's invite signature over (table, seat, version, sender).
    /// @param tableId Table id.
    /// @param seat Seat 1 or 2.
    /// @param inviteSignature EIP-712 signature of the seat's invite key.
    function joinTable(uint256 tableId, uint8 seat, bytes calldata inviteSignature) external virtual {
        Table storage t = tables[tableId];
        if (!_seatOpen(tableId, t, seat) || _isSeated(t, msg.sender) || msg.sender == address(this)) {
            revert BadInvite();
        }
        bytes32 digest = _hashTypedDataV4(
            keccak256(abi.encode(JOIN_TYPEHASH, tableId, seat, t.inviteVersion[seat], msg.sender))
        );
        (address signer, ECDSA.RecoverError err, ) = ECDSA.tryRecover(digest, inviteSignature);
        if (err != ECDSA.RecoverError.NoError || signer != t.inviteSigner[seat]) revert BadInvite();
        for (uint8 other = 0; other < SEAT_COUNT; ++other) {
            if (t.seatedMask & (uint8(1) << other) == 0) continue;
            if (_delegationBetween(msg.sender, t.seats[other])) revert ActiveDelegation();
        }
        t.seats[seat] = msg.sender;
        t.seatedMask |= uint8(1) << seat;
        emit PlayerJoined(tableId, seat, msg.sender);
        if (t.seatedMask == ALL_SEATS) {
            _initGame(tableId, t.seats, t.mode);
            roundGames[tableId].accusationsLeft = t.accusations;
        }
    }

    /// @notice The creator replaces a free seat's invite key (old key and signatures stop working).
    /// @param tableId Table id.
    /// @param seat Seat 1 or 2.
    /// @param newInviteSigner New invite key's public address.
    function reissueInvite(uint256 tableId, uint8 seat, address newInviteSigner) external virtual {
        Table storage t = tables[tableId];
        if (msg.sender != t.creator || !_seatOpen(tableId, t, seat)) revert BadInvite();
        if (newInviteSigner == address(0) || usedSigners[tableId][newInviteSigner]) revert BadInvite();
        usedSigners[tableId][newInviteSigner] = true;
        t.inviteSigner[seat] = newInviteSigner;
        uint32 version = t.inviteVersion[seat] + 1;
        t.inviteVersion[seat] = version;
        emit InviteReissued(tableId, seat, version);
    }

    /// @notice A seated player leaves a table that has not started (no reveal ever).
    /// @param tableId Table id.
    function abandonTable(uint256 tableId) external virtual {
        Table storage t = tables[tableId];
        uint8 seat = _seatOf(t, msg.sender);
        Game storage g = games[tableId];
        GameState state = g.state;
        if (state != GameState.None && state != GameState.Drawing && state != GameState.CaseDrawn) {
            revert WrongState();
        }
        g.state = GameState.Ended;
        emit TableAbandoned(tableId, seat);
        emit GameEnded(tableId);
        _setOutcome(tableId, g, Outcome.Abandoned);
    }

    // ------------------------------------------------------------------------------------------
    // Mole rounds
    // ------------------------------------------------------------------------------------------

    /// @notice Opens the next round.
    /// @param gameId Game id.
    /// @return roundId The new round number.
    function openRound(uint256 gameId) external virtual returns (uint8 roundId) {
        Game storage g = _activeGame(gameId, GameMode.Mole);
        _seatIn(g, msg.sender);
        RoundGame storage rg = roundGames[gameId];
        RoundState current = rg.rounds[rg.openings].state;
        if (block.timestamp + 1 > timings[gameId].deadline) revert WrongState();
        if (current == RoundState.Open || current == RoundState.Waiting || rg.openings == MAX_OPENINGS) {
            revert WrongState();
        }
        if (_checkLeaks(gameId)) return 0; // leak rule: penalty instead of the call's own effect
        roundId = rg.openings + 1;
        rg.openings = roundId;
        Round storage r = rg.rounds[roundId];
        r.state = RoundState.Open;
        r.openedAt = uint64(block.timestamp);
        uint64 closes = uint64(block.timestamp) + _window();
        uint64 deadline = timings[gameId].deadline;
        r.closesAt = closes < deadline ? closes : deadline;
        emit RoundOpened(gameId, roundId);
    }

    /// @notice Submits an encrypted case code (or anything else, a pass) for the open round.
    /// @param gameId Game id.
    /// @param roundId Round number.
    /// @param code Encrypted case code.
    /// @param inputProof Input proof (required).
    function submit(uint256 gameId, uint8 roundId, externalEuint8 code, bytes calldata inputProof) external virtual {
        Game storage g = _activeGame(gameId, GameMode.Mole);
        uint8 seat = _seatIn(g, msg.sender);
        Round storage r = _currentRound(gameId, roundId, RoundState.Open);
        if (block.timestamp + 1 > r.closesAt || r.submittedMask & (uint8(1) << seat) != 0) revert WrongState();
        // Validity includes the input proof (review 002-codex-contract medium): verified before any penalty.
        euint8 x = _verifyInput(code, inputProof);
        if (_checkLeaks(gameId)) return;
        _markUsed(code);
        // Normalise without branching: a code 0..63 stays, anything else (a pass) becomes 64 + seat.
        euint8 normalised = FHE.select(FHE.lt(x, CASE_CODES), x, FHE.asEuint8(CASE_CODES + seat));
        r.codes[seat] = FHE.allowThis(normalised);
        r.submittedMask |= uint8(1) << seat;
        emit Submitted(gameId, roundId, seat);
        if (r.submittedMask == ALL_SEATS) {
            r.closesAt = uint64(block.timestamp); // the third submission closes the round at once
            _doClose(gameId, roundId, r);
            _endIfFinal(gameId);
        }
    }

    /// @notice Closes a round at or after its closing time.
    /// @param gameId Game id.
    /// @param roundId Round number.
    function closeRound(uint256 gameId, uint8 roundId) external virtual {
        _activeGame(gameId, GameMode.Mole);
        Round storage r = _currentRound(gameId, roundId, RoundState.Open);
        if (block.timestamp < r.closesAt) revert WrongState();
        if (_checkLeaks(gameId)) return;
        _doClose(gameId, roundId, r);
        _endIfFinal(gameId);
    }

    /// @notice Applies a waiting round's result with its public decryption proof.
    /// @param gameId Game id.
    /// @param roundId Round number.
    /// @param abiEncodedResult ABI-encoded clear result.
    /// @param proof KMS decryption proof.
    function proveRound(
        uint256 gameId,
        uint8 roundId,
        bytes calldata abiEncodedResult,
        bytes calldata proof
    ) external virtual {
        _activeGame(gameId, GameMode.Mole);
        Round storage r = _currentRound(gameId, roundId, RoundState.Waiting);
        if (block.timestamp + 1 > r.closesAt + _grace()) revert WrongState();
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(r.result);
        FHE.checkSignatures(handles, abiEncodedResult, proof);
        if (_checkLeaks(gameId)) return;
        _resolve(gameId, roundId, r, abi.decode(abiEncodedResult, (uint8)));
        _endIfFinal(gameId);
    }

    /// @notice Annuls a waiting round after its grace.
    /// @param gameId Game id.
    /// @param roundId Round number.
    function annulRound(uint256 gameId, uint8 roundId) external virtual {
        _activeGame(gameId, GameMode.Mole);
        Round storage r = _currentRound(gameId, roundId, RoundState.Waiting);
        if (block.timestamp < r.closesAt + _grace()) revert WrongState();
        if (_checkLeaks(gameId)) return;
        _annul(gameId, roundId, r);
        _endIfFinal(gameId);
    }

    // ------------------------------------------------------------------------------------------
    // Competition accusations
    // ------------------------------------------------------------------------------------------

    /// @notice Accuses with an encrypted case code; only "correct"/"incorrect" becomes public.
    /// @param gameId Game id.
    /// @param code_ Encrypted case code.
    /// @param inputProof Input proof (required).
    /// @return accusationId The accusation id.
    function accuse(
        uint256 gameId,
        externalEuint8 code_,
        bytes calldata inputProof
    ) external virtual returns (uint16 accusationId) {
        Game storage g = _activeGame(gameId, GameMode.Competition);
        uint8 seat = _seatIn(g, msg.sender);
        Timing storage tm = timings[gameId];
        if (g.eliminated & (uint8(1) << seat) != 0) revert NotSeated();
        if (block.timestamp + 1 > tm.deadline || tm.pendingId != 0) revert WrongState();
        euint8 verified = _verifyInput(code_, inputProof);
        // Competition leak rule: the penalty eliminates leakers; the call still runs if the caller keeps
        // the right to accuse (owner decision, review 002-codex-plan high 1). No revert, so the penalty stays.
        _checkLeaks(gameId);
        if (g.state != GameState.Active || g.eliminated & (uint8(1) << seat) != 0) return 0;
        _markUsed(code_);
        euint8 code = FHE.allowThis(verified);
        euint8 truth = FHE.add(FHE.add(FHE.shl(g.suspect, 4), FHE.shl(g.tool, 2)), g.room);
        ebool correct = FHE.allowThis(FHE.eq(code, truth));
        FHE.makePubliclyDecryptable(correct);
        accusationId = tm.accusationCount + 1;
        tm.accusationCount = accusationId;
        tm.pendingId = accusationId;
        Accusation storage a = accusationRecords[gameId][accusationId];
        a.seat = seat;
        a.state = AccState.Pending;
        a.madeAt = uint64(block.timestamp);
        a.code = code;
        a.correct = correct;
        emit Accused(gameId, accusationId, seat);
    }

    /// @notice Applies a pending accusation's result with its public decryption proof.
    /// @param gameId Game id.
    /// @param accusationId Accusation id.
    /// @param abiEncodedResult ABI-encoded clear result.
    /// @param proof KMS decryption proof.
    function resolveAccusation(
        uint256 gameId,
        uint16 accusationId,
        bytes calldata abiEncodedResult,
        bytes calldata proof
    ) external virtual {
        _activeGame(gameId, GameMode.Competition);
        Accusation storage a = _pending(gameId, accusationId);
        if (block.timestamp + 1 > a.madeAt + _grace()) revert WrongState();
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(a.correct);
        FHE.checkSignatures(handles, abiEncodedResult, proof);
        _checkLeaks(gameId);
        if (games[gameId].state != GameState.Active) return;
        bool correct = abi.decode(abiEncodedResult, (bool));
        a.state = AccState.Resolved;
        a.clearCorrect = correct;
        timings[gameId].pendingId = 0;
        emit AccusationResolved(gameId, accusationId, correct);
        _applyAccusation(gameId, a.seat, correct);
        // After D nothing else can win: the proof that leaves nothing pending ends the game at once.
        if (games[gameId].state == GameState.Active && block.timestamp + 1 > timings[gameId].deadline) {
            _finish(gameId, Outcome.NoWinner);
        }
    }

    /// @notice Cancels a pending accusation after its grace: technical draw.
    /// @param gameId Game id.
    /// @param accusationId Accusation id.
    function cancelAccusation(uint256 gameId, uint16 accusationId) external virtual {
        _activeGame(gameId, GameMode.Competition);
        Accusation storage a = _pending(gameId, accusationId);
        if (block.timestamp < a.madeAt + _grace()) revert WrongState();
        _checkLeaks(gameId);
        if (games[gameId].state != GameState.Active) return;
        _cancel(gameId, accusationId, a);
    }

    // ------------------------------------------------------------------------------------------
    // End of game
    // ------------------------------------------------------------------------------------------

    /// @notice Ends the game at or after its deadline once nothing still has the right to be resolved.
    /// @param gameId Game id.
    function finalize(uint256 gameId) external virtual {
        Game storage g = games[gameId];
        if (g.state != GameState.Active || block.timestamp < timings[gameId].deadline) revert WrongState();
        if (g.mode == GameMode.Mole) _finalizeMole(gameId);
        else _finalizeCompetition(gameId);
    }

    // ------------------------------------------------------------------------------------------
    // Views (public data and handles only)
    // ------------------------------------------------------------------------------------------

    /// @notice Public data of a table.
    /// @param tableId Table id.
    /// @return creator Creator.
    /// @return mode Mode.
    /// @return timerSeconds Timer.
    /// @return maxAccusations Mole N.
    /// @return inviteSigner Invite signers per seat ([0] unused).
    /// @return inviteVersion Invite versions per seat ([0] unused).
    /// @return seatedMask Bit i: seat i taken.
    function tableOf(
        uint256 tableId
    )
        external
        view
        returns (
            address creator,
            GameMode mode,
            uint32 timerSeconds,
            uint8 maxAccusations,
            address[3] memory inviteSigner,
            uint32[3] memory inviteVersion,
            uint8 seatedMask
        )
    {
        Table storage t = tables[tableId];
        return (t.creator, t.mode, t.timerSeconds, t.accusations, t.inviteSigner, t.inviteVersion, t.seatedMask);
    }

    /// @notice Timing of a game.
    /// @param gameId Game id.
    /// @return activeAt Block time when the game became Active.
    /// @return deadline Deadline D.
    /// @return endBlock Block number of the ending (0 while running).
    function timingOf(uint256 gameId) external view returns (uint64 activeAt, uint64 deadline, uint64 endBlock) {
        Timing storage t = timings[gameId];
        return (t.activeAt, t.deadline, t.endBlock);
    }

    /// @notice First block at which `reveal` is accepted (0 while the game runs).
    /// @param gameId Game id.
    /// @return blockNumber endBlock + 96.
    function revealableAt(uint256 gameId) external view returns (uint64 blockNumber) {
        uint64 end = timings[gameId].endBlock;
        return end == 0 ? 0 : end + FINALITY_BLOCKS + 1;
    }

    /// @notice Public data of a Mole round.
    /// @param gameId Game id.
    /// @param roundId Round number.
    /// @return state Round state.
    /// @return openedAt Opening time.
    /// @return closesAt Closing time C.
    /// @return submittedMask Bit i: seat i submitted.
    /// @return clearResult Applied result (valid when Resolved).
    function roundOf(
        uint256 gameId,
        uint8 roundId
    )
        external
        view
        returns (RoundState state, uint64 openedAt, uint64 closesAt, uint8 submittedMask, uint8 clearResult)
    {
        Round storage r = roundGames[gameId].rounds[roundId];
        return (r.state, r.openedAt, r.closesAt, r.submittedMask, r.clearResult);
    }

    /// @notice Handle of a round's result (publicly decryptable once the round waits for its proof).
    /// @param gameId Game id.
    /// @param roundId Round number.
    /// @return The result handle.
    function roundResultHandle(uint256 gameId, uint8 roundId) external view returns (euint8) {
        return roundGames[gameId].rounds[roundId].result;
    }

    /// @notice Mole round bookkeeping.
    /// @param gameId Game id.
    /// @return openings Rounds opened (annulled included).
    /// @return accusationsLeft Accusations left.
    /// @return drawAtDeadline Whether a wait that covered the deadline was annulled.
    function roundsOf(
        uint256 gameId
    ) external view returns (uint8 openings, uint8 accusationsLeft, bool drawAtDeadline) {
        RoundGame storage rg = roundGames[gameId];
        return (rg.openings, rg.accusationsLeft, rg.drawAtDeadline);
    }

    /// @notice Archived agreed triples (applied results 2); publicly decryptable after reveal.
    /// @param gameId Game id.
    /// @return The archived handles.
    function archivedTriples(uint256 gameId) external view returns (euint8[] memory) {
        return roundGames[gameId].archived;
    }

    /// @notice Public data of a Competition accusation (the accused code is never public).
    /// @param gameId Game id.
    /// @param accusationId Accusation id.
    /// @return seat Accusing seat.
    /// @return madeAt Time it was made.
    /// @return state State.
    /// @return correct Applied result (valid when Resolved).
    function accusationOf(
        uint256 gameId,
        uint16 accusationId
    ) external view returns (uint8 seat, uint64 madeAt, AccState state, bool correct) {
        Accusation storage a = accusationRecords[gameId][accusationId];
        return (a.seat, a.madeAt, a.state, a.clearCorrect);
    }

    /// @notice Handle of an accusation's result (publicly decryptable at once).
    /// @param gameId Game id.
    /// @param accusationId Accusation id.
    /// @return The result handle.
    function accusationResultHandle(uint256 gameId, uint16 accusationId) external view returns (ebool) {
        return accusationRecords[gameId][accusationId].correct;
    }

    /// @notice Competition winner seat (valid when the outcome is CompetitionWin).
    /// @param gameId Game id.
    /// @return The winner seat.
    function winnerSeatOf(uint256 gameId) external view returns (uint8) {
        return timings[gameId].winnerSeat;
    }

    // ------------------------------------------------------------------------------------------
    // Mole round internals
    // ------------------------------------------------------------------------------------------

    /// @dev Closing depends only on the number of submissions (public) and the time.
    function _doClose(uint256 gameId, uint8 roundId, Round storage r) internal {
        uint8 submissions = _popcount(r.submittedMask);
        emit RoundClosed(gameId, roundId, submissions);
        if (submissions < 2) {
            _resolve(gameId, roundId, r, 0); // 0 or 1 submission: result 0 at once, no decryption
        } else if (block.timestamp < r.closesAt + _grace()) {
            _computeResult(gameId, r);
            r.state = RoundState.Waiting;
        } else {
            _annul(gameId, roundId, r); // too late: annulled without publishing
        }
    }

    /// @dev One public result and a contract-only archive candidate, no branch on any secret
    /// (research R2). Missing seats get their sentinel 64 + seat.
    function _computeResult(uint256 gameId, Round storage r) internal {
        euint8[3] memory x;
        for (uint8 seat = 0; seat < SEAT_COUNT; ++seat) {
            x[seat] = r.submittedMask & (uint8(1) << seat) != 0 ? r.codes[seat] : FHE.asEuint8(CASE_CODES + seat);
        }
        ebool m0 = FHE.or(FHE.eq(x[0], x[1]), FHE.eq(x[0], x[2]));
        ebool agreement = FHE.or(m0, FHE.eq(x[1], x[2]));
        euint8 agreed = FHE.select(m0, x[0], x[1]);
        ebool right = FHE.and(agreement, FHE.eq(agreed, games[gameId].caseCode));
        euint8 result = FHE.select(agreement, FHE.select(right, FHE.asEuint8(1), FHE.asEuint8(2)), FHE.asEuint8(0));
        r.result = FHE.allowThis(result);
        FHE.makePubliclyDecryptable(result);
        r.agreedCandidate = FHE.allowThis(FHE.select(agreement, agreed, FHE.asEuint8(NO_AGREEMENT)));
    }

    /// @dev Applies a result and the winning order (spec requirement 15).
    function _resolve(uint256 gameId, uint8 roundId, Round storage r, uint8 result) internal {
        if (result > 2) revert WrongState();
        RoundGame storage rg = roundGames[gameId];
        r.state = RoundState.Resolved;
        r.clearResult = result;
        emit RoundResolved(gameId, roundId, result);
        if (result == 1) {
            _finish(gameId, Outcome.HonestWin);
            return;
        }
        if (result == 2) {
            --rg.accusationsLeft;
            rg.archived.push(r.agreedCandidate);
        }
        if (rg.accusationsLeft == 0 || roundId == MAX_OPENINGS) _finish(gameId, Outcome.MoleWin);
    }

    function _annul(uint256 gameId, uint8 roundId, Round storage r) internal {
        r.state = RoundState.Annulled;
        emit RoundAnnulled(gameId, roundId);
        if (roundId == MAX_OPENINGS) {
            _finish(gameId, Outcome.TechnicalDraw); // the 6th opening annulled: draw, even before D
            return;
        }
        uint64 deadline = timings[gameId].deadline;
        if (r.closesAt < deadline + 1 && deadline < r.closesAt + _grace() + 1) {
            roundGames[gameId].drawAtDeadline = true;
        }
    }

    /// @dev Mole finalize: validity first (a waiting round within its grace blocks it), then close,
    /// resolve or annul the current round, then end by the deadline.
    function _finalizeMole(uint256 gameId) internal {
        RoundGame storage rg = roundGames[gameId];
        uint8 roundId = rg.openings;
        Round storage r = rg.rounds[roundId];
        if (r.state == RoundState.Waiting && block.timestamp < r.closesAt + _grace()) revert WrongState();
        if (_checkLeaks(gameId)) return;
        if (r.state == RoundState.Open) _doClose(gameId, roundId, r);
        if (r.state == RoundState.Waiting) {
            if (block.timestamp < r.closesAt + _grace()) return; // the round keeps its right to be resolved
            _annul(gameId, roundId, r);
        }
        if (games[gameId].state == GameState.Active) {
            _finish(gameId, rg.drawAtDeadline ? Outcome.TechnicalDraw : Outcome.MoleWin);
        }
    }

    /// @dev Owner decision 2026-12-13 (review 002-codex-contract high 1): after the deadline, the transaction
    /// that leaves no round open or waiting makes the result final and ends the game at once, so a later
    /// leak changes nothing. Technical draw under the narrow rule, otherwise the mole wins.
    function _endIfFinal(uint256 gameId) internal {
        if (games[gameId].state != GameState.Active || block.timestamp < timings[gameId].deadline) return;
        RoundGame storage rg = roundGames[gameId];
        RoundState state = rg.rounds[rg.openings].state;
        if (state == RoundState.Open || state == RoundState.Waiting) return;
        _finish(gameId, rg.drawAtDeadline ? Outcome.TechnicalDraw : Outcome.MoleWin);
    }

    /// @dev Competition finalize: a pending accusation within its grace blocks it; one past its grace is
    /// cancelled (technical draw, as `cancelAccusation`); otherwise no winner.
    function _finalizeCompetition(uint256 gameId) internal {
        uint16 pendingId = timings[gameId].pendingId;
        if (pendingId != 0) {
            Accusation storage a = accusationRecords[gameId][pendingId];
            if (block.timestamp < a.madeAt + _grace()) revert WrongState();
            _checkLeaks(gameId);
            if (games[gameId].state == GameState.Active) _cancel(gameId, pendingId, a);
            return;
        }
        _checkLeaks(gameId);
        if (games[gameId].state == GameState.Active) _finish(gameId, Outcome.NoWinner);
    }

    /// @dev The game's pending accusation, which must be `accusationId`.
    function _pending(uint256 gameId, uint16 accusationId) internal view returns (Accusation storage a) {
        if (accusationId == 0 || timings[gameId].pendingId != accusationId) revert WrongState();
        a = accusationRecords[gameId][accusationId];
    }

    /// @dev Cancels a pending accusation past its grace. Its result is already public, so the game ends in
    /// a technical draw (owner decision, review 002-codex-plan high 2).
    function _cancel(uint256 gameId, uint16 accusationId, Accusation storage a) internal {
        a.state = AccState.Cancelled;
        timings[gameId].pendingId = 0;
        emit AccusationCancelled(gameId, accusationId);
        _finish(gameId, Outcome.TechnicalDraw);
    }

    /// @dev Applies a resolved accusation. An accuser eliminated by a leak while pending: a correct one
    /// ends in a technical draw, a wrong one changes nothing (spec requirement 22).
    function _applyAccusation(uint256 gameId, uint8 seat, bool correct) internal {
        Game storage g = games[gameId];
        bool alreadyOut = g.eliminated & (uint8(1) << seat) != 0;
        if (alreadyOut) {
            if (correct) _finish(gameId, Outcome.TechnicalDraw);
            return;
        }
        if (correct) {
            timings[gameId].winnerSeat = seat;
            _finish(gameId, Outcome.CompetitionWin);
            return;
        }
        g.eliminated |= uint8(1) << seat;
        emit SeatEliminated(gameId, seat);
        if (g.eliminated == ALL_SEATS) _finish(gameId, Outcome.NoWinner);
    }

    /// @dev Ends the game with a public outcome (the ending block is recorded by `_onEnd`).
    function _finish(uint256 gameId, Outcome outcome) internal {
        _endGame(gameId);
        _setOutcome(gameId, games[gameId], outcome);
    }

    // ------------------------------------------------------------------------------------------
    // Shared helpers
    // ------------------------------------------------------------------------------------------

    /// @dev The game is Active and in `mode`.
    function _activeGame(uint256 gameId, GameMode mode) internal view returns (Game storage g) {
        g = games[gameId];
        if (g.state != GameState.Active) revert WrongState();
        if (g.mode != mode) revert WrongMode();
    }

    /// @dev Seat of `who` in an initialised game; reverts NotSeated.
    function _seatIn(Game storage g, address who) internal view returns (uint8) {
        for (uint8 seat = 0; seat < SEAT_COUNT; ++seat) {
            if (g.detectives[seat] == who) return seat;
        }
        revert NotSeated();
    }

    /// @dev `roundId` is the game's current round and in `state`.
    function _currentRound(uint256 gameId, uint8 roundId, RoundState state) internal view returns (Round storage r) {
        RoundGame storage rg = roundGames[gameId];
        if (roundId == 0 || roundId != rg.openings) revert WrongState();
        r = rg.rounds[roundId];
        if (r.state != state) revert WrongState();
    }

    /// @dev Validation of an encrypted input: proof required, handle never used before, and the input
    /// proof verified (bound to the sender, this contract and the chain). Nothing is recorded yet.
    function _verifyInput(externalEuint8 code, bytes calldata inputProof) internal returns (euint8) {
        if (inputProof.length == 0) revert EmptyInputProof();
        if (usedInputs[externalEuint8.unwrap(code)]) revert InputReused();
        return FHE.fromExternal(code, inputProof);
    }

    /// @dev Records an input handle once its action is accepted (research R1).
    function _markUsed(externalEuint8 code) internal {
        usedInputs[externalEuint8.unwrap(code)] = true;
    }

    function _popcount(uint8 mask) internal pure returns (uint8 n) {
        for (uint8 b = 0; b < SEAT_COUNT; ++b) {
            if (mask & (uint8(1) << b) != 0) ++n;
        }
    }

    // ------------------------------------------------------------------------------------------
    // Seating helpers and spec 001 hooks
    // ------------------------------------------------------------------------------------------

    /// @dev A table exists, has not become a game, and `seat` (1 or 2) is free.
    function _seatOpen(uint256 tableId, Table storage t, uint8 seat) internal view returns (bool) {
        if (t.creator == address(0) || games[tableId].state != GameState.None) return false;
        if (seat != 1 && seat != 2) return false;
        return t.seatedMask & (uint8(1) << seat) == 0;
    }

    function _isSeated(Table storage t, address who) internal view returns (bool) {
        for (uint8 seat = 0; seat < SEAT_COUNT; ++seat) {
            if (t.seatedMask & (uint8(1) << seat) != 0 && t.seats[seat] == who) return true;
        }
        return false;
    }

    /// @dev Seat of `who`; reverts NotSeated if `who` is not at the table.
    function _seatOf(Table storage t, address who) internal view returns (uint8) {
        for (uint8 seat = 0; seat < SEAT_COUNT; ++seat) {
            if (t.seatedMask & (uint8(1) << seat) != 0 && t.seats[seat] == who) return seat;
        }
        revert NotSeated();
    }

    /// @dev An active user-decryption delegation for this contract between a and b, either direction
    /// (same activity condition as spec 001 `_delegatedToSeat`; research R6).
    function _delegationBetween(address a, address b) internal view returns (bool) {
        return _delegationActive(a, b) || _delegationActive(b, a);
    }

    function _delegationActive(address delegator, address delegate) internal view returns (bool) {
        uint64 expiry = FHE.getDelegatedUserDecryptionExpirationDate(delegator, delegate, address(this));
        return uint256(expiry) + 1 > block.timestamp;
    }

    /// @dev Before the first ACL grant: all six directions between the three players (research R6).
    function _beforeFirstGrant(uint256 gameId) internal view override {
        address[3] storage d = games[gameId].detectives;
        if (_delegationBetween(d[0], d[1]) || _delegationBetween(d[0], d[2]) || _delegationBetween(d[1], d[2])) {
            revert ActiveDelegation();
        }
    }

    /// @dev Sealing completed: the deadline starts (data-model.md `Game.activeAt`, `Game.deadline`).
    function _onActive(uint256 gameId) internal override {
        Timing storage tm = timings[gameId];
        tm.activeAt = uint64(block.timestamp);
        tm.deadline = uint64(block.timestamp) + tables[gameId].timerSeconds;
    }

    /// @dev Every ending records its block for the finality check (research R12).
    function _onEnd(uint256 gameId) internal override {
        timings[gameId].endBlock = uint64(block.number);
    }

    /// @dev Mole mode: the archived agreed triples (applied results 2 only) become public with the case.
    function _onReveal(uint256 gameId) internal override {
        euint8[] storage archived = roundGames[gameId].archived;
        for (uint256 i = 0; i < archived.length; ++i) {
            FHE.makePubliclyDecryptable(archived[i]);
        }
    }

    /// @dev Reveal only after the ending block is final (block.number > endBlock + 95), never for an
    /// abandoned table (research R12).
    function _canReveal(uint256 gameId) internal view override returns (bool) {
        Game storage g = games[gameId];
        if (g.state != GameState.Ended || g.outcome == Outcome.Abandoned) return false;
        return block.number > timings[gameId].endBlock + FINALITY_BLOCKS;
    }

    // ------------------------------------------------------------------------------------------
    // Durations (overridden in the test harness for the round catalogue)
    // ------------------------------------------------------------------------------------------

    /// @dev Mole submission window.
    function _window() internal view virtual returns (uint64) {
        return WINDOW_SECONDS;
    }

    /// @dev Grace for a waiting round or a pending accusation.
    function _grace() internal view virtual returns (uint64) {
        return GRACE_SECONDS;
    }

    /// @dev Whether a timer is allowed for the mode (the harness accepts any).
    function _timerAllowed(GameMode mode, uint32 timerSeconds) internal view virtual returns (bool) {
        (uint32 low, uint32 high) = mode == GameMode.Mole ? (MOLE_MIN, MOLE_MAX) : (COMPETITION_MIN, COMPETITION_MAX);
        return timerSeconds + 1 > low && timerSeconds < high + 1;
    }
}
