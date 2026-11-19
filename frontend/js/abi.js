// AgentRep contract ABI — written from the interface spec
// (see README.md). Keep in sync with the deployed contract.

const AGENT_REP_ABI = [
  // --- Writes ---
  "function attest(address target, uint8 score, uint8 category, string comment)",
  "function revoke(address target)",

  // --- Reads ---
  "function getAttestation(address attester, address target) view returns (uint8 score, uint8 category, string comment, uint256 updatedAt, bool exists)",
  "function getScore(address target) view returns (uint256 totalScore, uint256 count)",
  "function getReputation(address target) view returns (uint256 avgBps, uint256 count)",
  "function hasAttested(address attester, address target) view returns (bool)",
  "function totalAttestations() view returns (uint256)",
  "function agentId() view returns (address)",
  "function MAX_COMMENT_BYTES() view returns (uint256)",
  "function MAX_CATEGORY() view returns (uint8)",

  // --- Custom errors (for revert decoding) ---
  "error ZeroAddress()",
  "error NotAgentIdHolder(address account)",
  "error SelfAttestation()",
  "error InvalidScore(uint8 score)",
  "error InvalidCategory(uint8 category)",
  "error CommentTooLong(uint256 length)",
  "error NoAttestation(address attester, address target)",

  // --- Events ---
  "event Attested(address indexed attester, address indexed target, uint8 score, uint8 category, string comment, uint256 timestamp)",
  "event AttestationUpdated(address indexed attester, address indexed target, uint8 score, uint8 category, string comment, uint256 timestamp)",
  "event AttestationRevoked(address indexed attester, address indexed target, uint256 timestamp)",
];

// Minimal ERC-721 read surface for the Agent ID contract
// (only what the holder check needs).
const AGENT_ID_ABI = [
  "function balanceOf(address owner) view returns (uint256)",
];

window.AGENT_REP_ABI = AGENT_REP_ABI;
window.AGENT_ID_ABI = AGENT_ID_ABI;
