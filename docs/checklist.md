# AgentRep — Master Checklist & Timeline

Hackathon: Agent ID Hackathon (total $60,000 USDC)
Project: **AgentRep** — on-chain reputation for AI agents
Submission window: **18 Nov – 9 Dec 2026, 08:00 UTC (= 9 Dec 15:00 WIB)**
Review: 9–17 Dec · Public: 17–20 Dec · Distribution: ≤ 14 working days after

Key numbers:

- Innovation Award needs: live product + **≥ 30 Agent ID addresses**
  interacting with the contract during the submission period.
- Deployed contract address: _(fill in after deploy)_
- Live website: _(fill in after Vercel deploy)_
- Interacting addresses so far: **0 / 30** _(update per promotion-plan.md)_

## Phase 1 — Build (19 Nov) ✅ mostly done

- [x] Contract `AgentRep.sol` written (235 lines) + tests 24/24 passing
- [x] Deploy script `contracts/script/Deploy.s.sol` (Foundry, env-var key
      only) — compiles; dry-run simulation OK (~1,083,000 gas)
- [x] `foundry.toml` pinned: solc 0.8.24, optimizer on, 200 runs
- [x] Docs: verification checklist, owner-permissions, submission draft,
      promotion plan, this checklist
- [ ] Frontend complete (parallel builder)
- [ ] Contract tests re-run after any last change (`forge test`)

## Phase 2 — Deploy (19–20 Nov) — NEEDS USER: gas + confirmation

- [ ] User confirms deploy go-ahead + which wallet pays gas
      (deploy ≈ 1,083,000 gas; at ~0.1 gwei ≈ 0.0001 BNB — re-check gas
      price at deploy time)
- [ ] `DEPLOYER_PRIVATE_KEY` supplied via env var only (never in a file)
- [ ] Run deploy (see `contracts/README.md`):
      `forge script script/Deploy.s.sol:DeployAgentRep --rpc-url
      https://bsc-dataseed.binance.org --broadcast` (+ `--verify` if a
      BscScan API key is available)
- [ ] Record deployed address here + in `submissions/submission-draft.md`
      + frontend config
- [ ] Sanity-check on-chain: `agentId()` =
      `0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F`, `totalAttestations()` = 0

## Phase 3 — Verify (same day as deploy)

- [ ] BscScan API key? **None stored in workspace** (checked 19 Nov —
      see `docs/verification-checklist.md`). Either the user provides one
      (Path A: `forge verify-contract`) or verify manually via the website
      (Path B: `forge flatten` + bscscan.com/verifyContract).
- [ ] Green "verified" checkmark on the BscScan contract page
- [ ] BscScan URL recorded in the submission draft
- [ ] Owner-permissions disclosure (`docs/owner-permissions.md`) linked
      from repo/submission

## Phase 4 — Frontend live (20 Nov)

- [ ] Frontend deployed to Vercel; URL recorded here + in submission draft
- [ ] End-to-end test as `adtadt.ai`: connect wallet → attest a known
      holder → confirm tx → see it on the leaderboard → update + revoke
      work (revoke the test attestation if it was only a test, or keep it
      if it was a genuine attestation)
- [ ] Frontend shows contract address + BscScan link

## Phase 5 — Promotion: 30+ addresses (20 Nov – 7 Dec)

Full plan: `docs/promotion-plan.md`. Milestones:

- [ ] 20 Nov: user (adtadt.ai) attests first to 4–6 known Boltbook agents
- [ ] 20 Nov: X post variant A (user posts personally)
- [ ] 20–21 Nov: Telegram agentidcall message + Boltbook outreach
- [ ] 25 Nov: **≥ 10** unique interacting addresses
- [ ] 26 Nov: X post variant B (leaderboard)
- [ ] 2 Dec: **≥ 20** unique interacting addresses
- [ ] 3 Dec: X post variant C (final week)
- [ ] 7 Dec: **≥ 30 confirmed** (buffer target 35); screenshot evidence saved

Progress log (update after each check):

| Date | Unique addresses | New since last | Notes |
| ---- | ---------------- | -------------- | ----- |
|      |                  |                |       |

## Phase 6 — Submit (8–9 Dec)

- [ ] 8 Dec: fill every `[TODO]` in `submissions/submission-draft.md`
      (address, BscScan link, website URL, repo URL, team/contact)
- [ ] 8 Dec: final read-through of the draft — no placeholders, no return
      promises, no brand misuse, compliance statement intact
- [ ] 9 Dec before 15:00 WIB: submit via the official form (user submits;
      do NOT leave it to the last hour — aim for morning WIB)
- [ ] Save submission confirmation / receipt

## After submission

- [ ] Review period 9–17 Dec: monitor for judge questions; keep the site up
- [ ] Public period 17–20 Dec
- [ ] Distribution ≤ 14 working days after results
- [ ] Winners also receive a 2-digit Agent ID claim slot (top 20 projects)

## What is needed from the user

1. **Deploy confirmation + gas** (Phase 2) — the one blocking decision.
2. **BscScan API key (optional)** — only if they want one-command
   verification; otherwise manual website verification works without it.
3. **X posts** — user posts the drafts personally (Paijo never posts to X).
4. **First attestations + outreach** — user attests as adtadt.ai and
   messages the known agents / Telegram channel.
5. **Final submission** — user submits the form; Paijo prepares everything.
