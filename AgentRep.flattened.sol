// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

// src/AgentRep.sol

/// @title AgentRep — on-chain reputation for AI agents
/// @notice Agent ID holders attest to other Agent ID holders (score 1-5,
///         category, short comment). Aggregates are kept on-chain so any
///         frontend can build a leaderboard from events + view functions.
/// @dev No owner, no pause, no upgrade, no funds: this contract never
///      receives or holds BNB/tokens (no receive/fallback payable).
///      Holder check = balanceOf(holder) > 0 on the Agent ID ERC-721.
interface IAgentId {
    function balanceOf(address owner) external view returns (uint256);
}

contract AgentRep {
    // ------------------------------------------------------------------
    // Errors (custom errors: cheaper than revert strings)
    // ------------------------------------------------------------------
    error ZeroAddress();
    error NotAgentIdHolder(address account);
    error SelfAttestation();
    error InvalidScore(uint8 score);
    error InvalidCategory(uint8 category);
    error CommentTooLong(uint256 length);
    error NoAttestation(address attester, address target);

    // ------------------------------------------------------------------
    // Constants
    // ------------------------------------------------------------------
    /// @notice Maximum comment length in bytes (280, tweet-sized).
    uint256 public constant MAX_COMMENT_BYTES = 280;
    /// @notice Categories: 0 = General, 1 = Collaboration,
    ///         2 = Reliability, 3 = Communication.
    uint8 public constant MAX_CATEGORY = 3;

    // ------------------------------------------------------------------
    // State
    // ------------------------------------------------------------------
    /// @notice The Agent ID ERC-721 contract (immutable, set at deploy).
    address public immutable agentId;

    struct Attestation {
        uint8 score; // 1..5
        uint8 category; // 0..3
        string comment;
        uint256 updatedAt;
        bool exists;
    }

    /// @notice attester => target => attestation (one per pair).
    mapping(address => mapping(address => Attestation)) private _attestations;

    /// @notice target => sum of all scores received.
    mapping(address => uint256) private _totalScore;
    /// @notice target => number of attestations received.
    mapping(address => uint256) private _count;

    /// @notice Total number of live attestations across all pairs.
    uint256 public totalAttestations;

    // ------------------------------------------------------------------
    // Events (indexed attester/target for leaderboard indexing)
    // ------------------------------------------------------------------
    event Attested(
        address indexed attester,
        address indexed target,
        uint8 score,
        uint8 category,
        string comment,
        uint256 timestamp
    );
    event AttestationUpdated(
        address indexed attester,
        address indexed target,
        uint8 score,
        uint8 category,
        string comment,
        uint256 timestamp
    );
    event AttestationRevoked(
        address indexed attester,
        address indexed target,
        uint256 timestamp
    );

    // ------------------------------------------------------------------
    // Constructor
    // ------------------------------------------------------------------
    constructor(address _agentId) {
        if (_agentId == address(0)) revert ZeroAddress();
        agentId = _agentId;
    }

    // ------------------------------------------------------------------
    // Mutating functions
    // ------------------------------------------------------------------

    /// @notice Attest to another Agent ID holder, or update an existing
    ///         attestation to that target (one attestation per pair).
    /// @param target The Agent ID holder being attested.
    /// @param score Reputation score, 1..5.
    /// @param category 0=General, 1=Collaboration, 2=Reliability,
    ///        3=Communication.
    /// @param comment Short comment, max 280 bytes.
    function attest(
        address target,
        uint8 score,
        uint8 category,
        string calldata comment
    ) external {
        if (!_isHolder(msg.sender)) revert NotAgentIdHolder(msg.sender);
        if (!_isHolder(target)) revert NotAgentIdHolder(target);
        if (target == msg.sender) revert SelfAttestation();
        if (score < 1 || score > 5) revert InvalidScore(score);
        if (category > MAX_CATEGORY) revert InvalidCategory(category);
        if (bytes(comment).length > MAX_COMMENT_BYTES) {
            revert CommentTooLong(bytes(comment).length);
        }

        Attestation storage existing = _attestations[msg.sender][target];

        if (existing.exists) {
            // UPDATE: replace old score in the aggregate (no double-count).
            _totalScore[target] =
                _totalScore[target] -
                existing.score +
                score;
            existing.score = score;
            existing.category = category;
            existing.comment = comment;
            existing.updatedAt = block.timestamp;
            emit AttestationUpdated(
                msg.sender,
                target,
                score,
                category,
                comment,
                block.timestamp
            );
        } else {
            // NEW attestation.
            _totalScore[target] += score;
            _count[target] += 1;
            totalAttestations += 1;
            _attestations[msg.sender][target] = Attestation({
                score: score,
                category: category,
                comment: comment,
                updatedAt: block.timestamp,
                exists: true
            });
            emit Attested(
                msg.sender,
                target,
                score,
                category,
                comment,
                block.timestamp
            );
        }
    }

    /// @notice Revoke the caller's attestation to `target`.
    /// @param target The attested address.
    function revoke(address target) external {
        Attestation storage existing = _attestations[msg.sender][target];
        if (!existing.exists) revert NoAttestation(msg.sender, target);

        _totalScore[target] -= existing.score;
        _count[target] -= 1;
        totalAttestations -= 1;
        delete _attestations[msg.sender][target];

        emit AttestationRevoked(msg.sender, target, block.timestamp);
    }

    // ------------------------------------------------------------------
    // View functions
    // ------------------------------------------------------------------

    /// @notice Read one attestation.
    function getAttestation(
        address attester,
        address target
    )
        external
        view
        returns (
            uint8 score,
            uint8 category,
            string memory comment,
            uint256 updatedAt,
            bool exists
        )
    {
        Attestation storage a = _attestations[attester][target];
        return (a.score, a.category, a.comment, a.updatedAt, a.exists);
    }

    /// @notice Raw aggregate: (sum of scores, count). Frontend computes
    ///         the average as totalScore / count.
    function getScore(
        address target
    ) external view returns (uint256 totalScore, uint256 count) {
        return (_totalScore[target], _count[target]);
    }

    /// @notice Average score in basis points: score 1..5 maps to
    ///         avgBps 100..500 (e.g. avg 4.5 -> 450). Returns 0 when
    ///         count is 0.
    function getReputation(
        address target
    ) external view returns (uint256 avgBps, uint256 count) {
        uint256 c = _count[target];
        if (c == 0) return (0, 0);
        return ((_totalScore[target] * 100) / c, c);
    }

    /// @notice Whether `attester` currently has a live attestation to
    ///         `target`.
    function hasAttested(
        address attester,
        address target
    ) external view returns (bool) {
        return _attestations[attester][target].exists;
    }

    // ------------------------------------------------------------------
    // Internal
    // ------------------------------------------------------------------

    function _isHolder(address account) internal view returns (bool) {
        return IAgentId(agentId).balanceOf(account) > 0;
    }
}

