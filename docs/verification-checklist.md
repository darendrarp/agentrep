# BscScan Verification Checklist — AgentRep

Contract: `AgentRep` (`contracts/src/AgentRep.sol`)
Network: BNB Chain mainnet (chain id 56)
Deployed address: _(fill in after deploy — see `../submissions/submission-draft.md`)_

> Goal: the deployed contract shows a green checkmark ("Contract Source Code
> Verified") on BscScan, with the source public and the owner-permissions
> disclosure (see `owner-permissions.md`) linked in the submission.

## 0. BscScan API key — status

**Status (checked 19 Nov 2026): NO BscScan API key is stored anywhere in the
workspace.**

How it was checked: searched all `*.env*` / `.env` files under `~/workspace`
for `BSCSCAN_API_KEY` / `ETHERSCAN_API_KEY` / `BSCSCAN_KEY` (filenames only,
no values were read or printed). The variable name appears ONLY in:

- Template/example files from other (bounty) repos, e.g.
  `~/workspace/enzyme-bounty/protocol/.env.example`,
  `~/workspace/plether-bounty/repo/.env.example`,
  `~/workspace/biconomy-bounty/repo-stx/.env.example`,
  `~/workspace/across-bounty/offchain/repos/across-token/.env.example`,
  `~/workspace/safe-bounty/repo/core/.env.sample` — these are placeholders,
  not real keys.
- `~/workspace/agentid-hackathon/contracts/README.md` — our own doc, which
  references the variable name `$BSCSCAN_API_KEY` in the deploy command only.

No real `.env` file (e.g. `~/workspace/fastmint/.env`) contains a BscScan key.

**What this means:** use Path B (manual website verification) below, unless
the user provides a BscScan API key. If the user has one, it must be supplied
as an environment variable at verification time only
(`export BSCSCAN_API_KEY="..."` in the shell) — never written into a file,
never printed, never committed.

To get a free key (user action, ~2 minutes): create an account at
bscscan.com → API Keys → add a key. The free tier is enough for one contract
verification.

## Build settings to verify with (must match the deploy build exactly)

Recorded from `contracts/foundry.toml` (pinned 19 Nov 2026):

| Setting            | Value                                              |
| ------------------ | -------------------------------------------------- |
| Compiler           | solc **0.8.24**                                    |
| Optimizer          | enabled, **200 runs**                              |
| EVM version        | default (Cancun for solc 0.8.24)                   |
| Source             | `contracts/src/AgentRep.sol` (+ `IAgentId` inline) |
| Constructor arg    | `_agentId` = `0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F` |
| Constructor (ABI-encoded) | `00000000000000000000000060b9262456de011f7d15a54cdd8c48baaa8b022f` |

Re-confirm with `forge build` output before verifying: the compiler version
printed at build time is authoritative. If `foundry.toml` changes before
deploy, update this table.

## Path A — verify with `forge` (needs a BscScan API key)

Run from `contracts/`, after a successful `--broadcast` deploy. Replace
`<DEPLOYED_ADDRESS>` with the real address.

```bash
cd ~/workspace/agentid-hackathon/contracts
export BSCSCAN_API_KEY="<key from user — shell only, never in a file>"

~/.foundry/bin/forge verify-contract <DEPLOYED_ADDRESS> src/AgentRep.sol:AgentRep \
  --chain-id 56 \
  --constructor-args $(~/.foundry/bin/cast abi-encode "constructor(address)" 0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F) \
  --etherscan-api-key "$BSCSCAN_API_KEY"
```

Notes:

- If the deploy was run with `--verify` (see `contracts/README.md`), this
  step is already done — just confirm the green checkmark on BscScan.
- If `forge verify-contract` reports the contract is already verified, that
  is success, not an error.
- If BscScan's API endpoint has moved (BscScan has been migrating to the
  Etherscan API v2 scheme), add
  `--verifier-url https://api.etherscan.io/v2/api?chainid=56`
  or check the current endpoint on bscscan.com/apis first.
- On failure, read the error: the usual causes are wrong compiler version /
  optimizer runs, or wrong constructor args. Compare against the table above.

## Path B — manual verification via the BscScan website (no API key)

1. **Flatten the source** (single file, no imports — `AgentRep.sol` has no
   external imports anyway, so the flattened file is essentially the source):

   ```bash
   cd ~/workspace/agentid-hackathon/contracts
   ~/.foundry/bin/forge flatten src/AgentRep.sol > /tmp/AgentRep.flattened.sol
   ```

   Sanity-check the flattened file: it must contain exactly one
   `// SPDX-License-Identifier: MIT` line and one `contract AgentRep`. (If
   `forge flatten` duplicates the SPDX line, keep only the first.)

2. Open `https://bscscan.com/verifyContract` (or go to the contract page →
   "Contract" tab → "Verify and Publish").
3. Fill in:
   - Contract address: `<DEPLOYED_ADDRESS>`
   - Compiler type: **Solidity (Single file)**
   - Compiler version: **v0.8.24+commit.e11b9ed9** (exact commit string as
     shown by `forge --version` / the solc build — confirm at verify time)
   - Open Source License Type: **MIT**
   - Optimization: **Yes**, runs **200**
4. Paste the flattened source, and paste the ABI-encoded constructor argument
   (`00000000000000000000000060b9262456de011f7d15a54cdd8c48baaa8b022f`)
   in "Constructor Arguments" (BscScan usually auto-detects it — verify the
   detected value matches).
5. Submit, solve the captcha, and wait for the "Successfully verified"
   confirmation. Confirm the contract page shows the source + green checkmark.

## After verification (both paths)

- [ ] BscScan contract page shows source code + green "verified" checkmark.
- [ ] "Read Contract" tab shows `agentId` =
      `0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F` and `totalAttestations` = 0.
- [ ] "Write Contract" tab lists only `attest` and `revoke` (no owner/admin
      functions) — matches `owner-permissions.md`.
- [ ] Copy the BscScan URL (`https://bscscan.com/address/<DEPLOYED_ADDRESS>#code`)
      into `../submissions/submission-draft.md` and `checklist.md`.
- [ ] Add the owner-permissions disclosure to the submission (see next
      section) and link `owner-permissions.md` from the project repo/docs.

## Owner-permissions disclosure (for the submission + repo)

- The full disclosure text lives in `owner-permissions.md` (English, written
  for the judges).
- In the submission form / repo README, state in one line:
  "AgentRep is ownerless: no owner, no pause, no upgrade, no mint, no
  fund-handling functions. Source verified on BscScan; see
  owner-permissions.md."
- Do NOT claim any audit the contract has not had. The honest statement is:
  small, single-purpose contract (~230 lines), source public and verified,
  no privileged roles by construction.
