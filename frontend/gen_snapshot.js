// Regenerates js/snapshot.js: a verified snapshot of all AgentRep
// events, built from transaction receipts (not eth_getLogs, which
// public BSC endpoints rate-limit/block).
//
// Completeness proof baked into the run:
//  - totalAttestations() == number of Attested events found, AND
//  - every (attester,target) pair's live getAttestation() equals the
//    seeding event's score/category/comment/updatedAt.
// Any later attest/update/revoke would change totalAttestations or
// some pair's updatedAt/score/exists, so equality proves no
// attestation activity exists beyond the snapshot events.
//
// Usage: node gen_snapshot.js   (requires ethers v6: npm i ethers)
const fs = require("fs");
const path = require("path");
const vm = require("vm");

let ethers;
try {
  ethers = require("ethers");
} catch {
  ethers = require("/home/hatch/workspace/fastmint/ethers.umd.min.js");
}

const CONTRACT = "0x6b97Fef2afaC3a2D1d08e1fE148151069de95813";
const SEED_FROM = 136922340;
const SEED_TO = 136922460;
const RPCS = [
  "https://bsc-rpc.publicnode.com",
  "https://bsc-dataseed.binance.org",
  "https://bsc-dataseed1.defibit.io",
];

const abiCtx = {};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "js", "abi.js"), "utf8"), abiCtx);
const iface = new ethers.Interface(abiCtx.AGENT_REP_ABI);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function rpc(method, params) {
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    for (const u of RPCS) {
      try {
        const ctl = new AbortController();
        const t = setTimeout(() => ctl.abort(), 20000);
        const r = await fetch(u, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
          signal: ctl.signal,
        });
        clearTimeout(t);
        const j = await r.json();
        if (j.result !== undefined) return j.result;
        if (j.error) throw new Error(j.error.message || "rpc error");
      } catch (e) {
        lastErr = e;
      }
    }
    await sleep(800 * (attempt + 1));
  }
  throw lastErr || new Error("all rpc failed: " + method);
}

async function call(fn, args) {
  const data = iface.encodeFunctionData(fn, args);
  const out = await rpc("eth_call", [{ to: CONTRACT, data }, "latest"]);
  return iface.decodeFunctionResult(fn, out);
}

(async () => {
  const latest = parseInt(await rpc("eth_blockNumber", []), 16);
  const total = Number((await call("totalAttestations", []))[0]);
  console.log(`latest=${latest} totalAttestations=${total}`);

  const events = [];
  for (let b = SEED_FROM; b <= SEED_TO; b++) {
    const block = await rpc("eth_getBlockByNumber", ["0x" + b.toString(16), true]);
    if (!block) continue;
    for (const t of block.transactions) {
      if (!t.to || t.to.toLowerCase() !== CONTRACT.toLowerCase()) continue;
      const receipt = await rpc("eth_getTransactionReceipt", [t.hash]);
      if (!receipt || receipt.status !== "0x1") continue;
      for (const log of receipt.logs) {
        if (log.address.toLowerCase() !== CONTRACT.toLowerCase()) continue;
        const parsed = iface.parseLog(log);
        if (!parsed) continue;
        events.push({
          name: parsed.name,
          attester: ethers.getAddress(parsed.args.attester),
          target: ethers.getAddress(parsed.args.target),
          score: parsed.args.score !== undefined ? Number(parsed.args.score) : null,
          category: parsed.args.category !== undefined ? Number(parsed.args.category) : null,
          comment: parsed.args.comment || "",
          timestamp: parsed.args.timestamp !== undefined ? Number(parsed.args.timestamp) : null,
          blockNumber: parseInt(log.blockNumber, 16),
          txHash: log.transactionHash,
        });
      }
    }
  }
  events.sort((a, b) => a.blockNumber - b.blockNumber);
  console.log(`events found: ${events.length}`);

  if (events.length !== total) throw new Error(`event count ${events.length} != totalAttestations ${total}`);
  for (const e of events) {
    if (e.name !== "Attested") throw new Error(`unexpected event type ${e.name}`);
    const [score, category, comment, updatedAt, exists] = await call("getAttestation", [e.attester, e.target]);
    const ok =
      exists === true &&
      Number(score) === e.score &&
      Number(category) === e.category &&
      comment === e.comment &&
      Number(updatedAt) === e.timestamp;
    if (!ok) throw new Error(`pair mismatch for target ${e.target}`);
  }
  console.log("completeness proof OK: live state == seeding events, no later activity");

  const snapshot = {
    throughBlock: latest,
    generatedAt: new Date().toISOString(),
    totalAttestations: total,
    events,
  };
  const out =
    "// AgentRep verified event snapshot (generated " + snapshot.generatedAt + ").\n" +
    "// Built from transaction receipts and cross-checked against live\n" +
    "// contract state (totalAttestations + per-pair getAttestation).\n" +
    "// The app scans only blocks after throughBlock live and verifies\n" +
    "// the merged count against totalAttestations() before rendering.\n" +
    "// Regenerate with: node gen_snapshot.js\n" +
    "window.AGENTREP_SNAPSHOT = " + JSON.stringify(snapshot, null, 1) + ";\n";
  fs.writeFileSync(path.join(__dirname, "js", "snapshot.js"), out);
  console.log("wrote js/snapshot.js");
})().catch((e) => { console.error("ERR", e.message); process.exit(1); });
