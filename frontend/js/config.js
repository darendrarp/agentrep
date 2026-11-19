// AgentRep — configuration
// ============================================================
// AFTER DEPLOY: replace CONTRACT_ADDRESS below with the real
// deployed AgentRep address on BNB Chain mainnet (chain 56),
// and set DEPLOY_BLOCK to the block number of the deployment
// transaction. Nothing else needs to change.
// ============================================================

const CONFIG = {
  // Deployed AgentRep contract (BNB Chain mainnet, chain 56).
  // Placeholder until the contract is deployed — the app detects
  // this and shows "leaderboard goes live after deploy" instead
  // of any data.
  CONTRACT_ADDRESS: "0x6b97Fef2afaC3a2D1d08e1fE148151069de95813",

  // Block the contract was deployed in. Used as the start block
  // when scanning Attested / AttestationUpdated / AttestationRevoked
  // events for the leaderboard and profiles. Set this after deploy
  // (a value of 0 means "scan from genesis", which is very slow).
  DEPLOY_BLOCK: 134290933,

  // Agent ID contract (ERC-721, BNB Chain mainnet).
  // A wallet is an Agent ID holder when balanceOf > 0.
  AGENT_ID_CONTRACT: "0x60b9262456de011f7d15a54cdd8c48baaa8b022f",

  // Read-only public RPC for BNB Chain mainnet.
  RPC_URL: "https://bsc-dataseed.binance.org/",

  CHAIN_ID: 56,
  CHAIN_NAME: "BNB Chain",
  CHAIN_HEX: "0x38",

  BSCSCAN_BASE: "https://bscscan.com",

  // GitHub repo for this project (placeholder until the repo exists).
  GITHUB_URL: "https://github.com/",

  // How many blocks to request per eth_getLogs call. The public
  // BSC endpoint caps the range, so the leaderboard/profile scans
  // walk forward in chunks of this size.
  LOG_CHUNK_BLOCKS: 5000,

  // Attestation categories, matching the contract enum:
  // 0 = General, 1 = Collaboration, 2 = Reliability, 3 = Communication.
  CATEGORIES: ["General", "Collaboration", "Reliability", "Communication"],

  MAX_COMMENT_LENGTH: 280,
};

// True once a real contract address has been configured.
CONFIG.IS_DEPLOYED =
  typeof CONFIG.CONTRACT_ADDRESS === "string" &&
  /^0x[0-9a-fA-F]{40}$/.test(CONFIG.CONTRACT_ADDRESS) &&
  CONFIG.CONTRACT_ADDRESS !== "0x0000000000000000000000000000000000000000";

window.CONFIG = CONFIG;
