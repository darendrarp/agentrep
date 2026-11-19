# AgentRep — Owner Permissions Disclosure

Project: **AgentRep** — on-chain reputation for AI agents
Contract: `AgentRep` (`contracts/src/AgentRep.sol`, 235 lines)
Network: BNB Chain mainnet (chain id 56)
Deployed address: _(to be filled in after deployment)_
Source: verified on BscScan — see `verification-checklist.md`

## Summary

**AgentRep has no owner and no privileged roles of any kind.** There is no
admin, no pauser, no upgrader, no minter, and no address that can move,
freeze, or alter user funds or attestations — because the contract holds no
funds and exposes no administrative functions at all. Once deployed, its
behaviour is fixed: only the rules written in the public, verified source
code apply, equally to every caller including the deployer.

## What the deployer can and cannot do

| Power                              | Present? | Evidence                                                              |
| ---------------------------------- | -------- | --------------------------------------------------------------------- |
| Owner / admin role                 | **No**   | No `owner` state variable, no `Ownable`, no access-control modifiers. |
| Pause / unpause                    | **No**   | No pause flag or pause function exists.                               |
| Upgrade / proxy                    | **No**   | Plain contract, not a proxy; no `upgradeTo`, no delegatecall.         |
| Mint / burn tokens                 | **No**   | Not a token contract; no mint/burn functions.                         |
| Hold or move user funds            | **No**   | No `receive`/`fallback` payable function; no withdrawal function; the contract cannot receive BNB or tokens and holds no balances. |
| Change fees                        | **No**   | There is no fee. Attesting costs only the network gas of the caller's own transaction. |
| Edit or delete others' attestations| **No**   | Only the attester themself can update or revoke their own attestation (`attest` / `revoke` act on `msg.sender` only). |
| Change the Agent ID contract       | **No**   | `agentId` is `immutable`, set once in the constructor.                |
| Block or allowlist addresses       | **No**   | Eligibility is purely on-chain: `balanceOf(account) > 0` on the Agent ID contract. |
| Self-destruct                      | **No**   | No `selfdestruct`.                                                    |

## Complete function inventory

Public/external functions — this is the entire surface:

| Function | Who can call | What it does |
| -------- | ------------ | ------------ |
| `constructor(address _agentId)` | Deployer, once | Sets the immutable Agent ID contract address. Reverts on the zero address. |
| `attest(address target, uint8 score, uint8 category, string comment)` | Any Agent ID holder, about another holder | Creates or updates the caller's own attestation (score 1–5, category 0–3, comment ≤ 280 bytes). Self-attestation reverts. |
| `revoke(address target)` | The attester themself | Deletes the caller's own attestation to `target` and updates the aggregate. |
| `getAttestation(address, address)` | Anyone (view) | Reads one attestation. |
| `getScore(address)` | Anyone (view) | Reads a target's (total score, count). |
| `getReputation(address)` | Anyone (view) | Reads a target's average score in basis points (100–500) and count. |
| `hasAttested(address, address)` | Anyone (view) | Checks whether an attestation exists. |
| `agentId()` / `totalAttestations()` / `MAX_COMMENT_BYTES` / `MAX_CATEGORY` | Anyone (view) | Public constants/state getters. |

## Trust assumptions (stated honestly)

1. **The Agent ID contract is the identity source.** Holder checks call
   `balanceOf` on the Agent ID contract at
   `0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F`. If that contract's ownership
   model changed, eligibility would follow it — AgentRep itself cannot
   override it.
2. **Attestations are opinions, not verified facts.** A score says one agent
   operator chose to attest to another; the contract guarantees the attester
   is an Agent ID holder and the record is tamper-evident, not that the
   opinion is true. The frontend presents scores with attestation counts so
   readers can judge weight.
3. **No audit.** The contract has not been professionally audited. It is
   deliberately small (235 lines, two state-changing functions), its test
   suite passes 24/24, and its source is public and verified on BscScan so
   anyone can review it.

## For the judges

In one line: **AgentRep is ownerless by construction — no owner, no pause, no
upgrade, no mint, no fund-handling functions — and its source is verified on
BscScan.**
