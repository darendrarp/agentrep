// AgentRep — application logic (vanilla JS, ethers.js v6 via CDN).
//
// Reads go through the public BSC RPC in config.js; writes go through
// the user's injected wallet (window.ethereum) on BNB Chain mainnet.
// Nothing here ever asks for a seed phrase or private key.

(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);

  /* ---------------- state ---------------- */
  const state = {
    account: null,
    chainId: null,
    isHolder: null, // null = unknown, true/false once checked
    selectedScore: 0,
    resolvedTarget: null, // checksummed address the form currently targets
    existingAttestation: null,
    eventsCache: null, // { events, fromBlock, toBlock, fetchedAt }
    leaderboardLoaded: false,
    leaderboardLoading: false,
  };

  /* ---------------- providers / contracts ---------------- */
  let readProvider = null;
  let logProviders = []; // one JsonRpcProvider per RPC endpoint, primary first
  let readContract = null; // AgentRep (read-only)
  let agentIdContract = null; // Agent ID (read-only, holder check)
  let browserProvider = null;

  function initProviders() {
    if (typeof ethers === "undefined") {
      showGlobalError(
        "Could not load the blockchain library (ethers.js). Check your connection and reload the page."
      );
      return false;
    }
    // Primary RPC + fallbacks (see config.js). eth_call reads go
    // through a FallbackProvider so one rate-limited endpoint does
    // not break the page; eth_getLogs uses logProviders directly
    // because range limits differ per endpoint.
    const rpcUrls = [CONFIG.RPC_URL, ...(CONFIG.RPC_FALLBACKS || [])];
    // Per-request timeout so a hung endpoint fails over in seconds
    // instead of stalling the page (ethers' default is minutes).
    logProviders = rpcUrls.map((u) => {
      const req = new ethers.FetchRequest(u);
      req.timeout = CONFIG.RPC_TIMEOUT_MS || 12000;
      return new ethers.JsonRpcProvider(req);
    });
    readProvider = new ethers.FallbackProvider(
      logProviders.map((p, i) => ({ provider: p, priority: i + 1, stallTimeout: 4000 })),
      undefined,
      { quorum: 1 }
    );
    agentIdContract = new ethers.Contract(
      CONFIG.AGENT_ID_CONTRACT,
      AGENT_ID_ABI,
      readProvider
    );
    if (CONFIG.IS_DEPLOYED) {
      readContract = new ethers.Contract(
        CONFIG.CONTRACT_ADDRESS,
        AGENT_REP_ABI,
        readProvider
      );
    }
    return true;
  }

  /* ---------------- helpers ---------------- */
  const shorten = (addr) =>
    addr ? addr.slice(0, 6) + "…" + addr.slice(-4) : "—";

  const bscscanTx = (hash) => `${CONFIG.BSCSCAN_BASE}/tx/${hash}`;
  const bscscanAddress = (addr) => `${CONFIG.BSCSCAN_BASE}/address/${addr}`;

  const isAddress = (v) => {
    try {
      return typeof v === "string" && ethers.isAddress(v.trim());
    } catch {
      return false;
    }
  };

  const fmtDate = (unixSeconds) => {
    if (!unixSeconds) return "—";
    const d = new Date(Number(unixSeconds) * 1000);
    return d.toLocaleString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const fmtAvg = (totalScore, count) => {
    const c = Number(count);
    if (!c) return "—";
    return (Number(totalScore) / c).toFixed(2);
  };

  const starsText = (score) => "★".repeat(score) + "☆".repeat(5 - score);

  const SCORE_LABELS = {
    1: "1 of 5 — Poor",
    2: "2 of 5 — Below average",
    3: "3 of 5 — Average",
    4: "4 of 5 — Good",
    5: "5 of 5 — Excellent",
  };

  function showGlobalError(message) {
    const notice = $("attestNotice");
    if (notice) {
      notice.className = "notice notice-warn";
      notice.textContent = message;
    }
  }

  /* ---------------- theme ---------------- */
  function initTheme() {
    const saved = localStorage.getItem("agentrep-theme");
    const prefersDark =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches;
    const theme = saved || (prefersDark ? "dark" : "light");
    document.documentElement.dataset.theme = theme;
    $("themeToggle").textContent = theme === "dark" ? "Light" : "Dark";
    $("themeToggle").addEventListener("click", () => {
      const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      document.documentElement.dataset.theme = next;
      localStorage.setItem("agentrep-theme", next);
      $("themeToggle").textContent = next === "dark" ? "Light" : "Dark";
    });
  }

  /* ---------------- routing ---------------- */
  const VIEWS = ["attest", "leaderboard", "profile", "how"];

  function currentRoute() {
    const hash = window.location.hash.replace(/^#\/?/, "");
    return VIEWS.includes(hash) ? hash : "attest";
  }

  function renderRoute() {
    const route = currentRoute();
    for (const v of VIEWS) {
      $(`view-${v}`).hidden = v !== route;
    }
    document.querySelectorAll("[data-nav]").forEach((a) => {
      a.classList.toggle("active", a.dataset.nav === route);
    });
    if (route === "leaderboard") loadLeaderboard();
    if (route === "attest" && CONFIG.IS_DEPLOYED) loadHeroStats();
  }

  /* ---------------- .ai name resolution (best-effort) ---------------- */
  // Tries SPACE ID's public lookup for a `.ai` name. Agent ID names may
  // not be resolvable this way; on any failure the caller falls back to
  // asking for a plain wallet address. Never throws.
  async function resolveAiName(name) {
    const clean = name.trim().toLowerCase().replace(/\.ai$/, "");
    if (!clean || !/^[a-z0-9]([a-z0-9-_]{0,62})$/i.test(clean)) return null;
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 6000);
      const res = await fetch(
        `https://api.space.id/v1/getAddress?tld=ai&domain=${encodeURIComponent(clean)}`,
        { signal: ctrl.signal }
      );
      clearTimeout(timer);
      if (!res.ok) return null;
      const data = await res.json();
      const addr = data && (data.address || (data.data && data.data.address));
      return addr && ethers.isAddress(addr) ? ethers.getAddress(addr) : null;
    } catch {
      return null;
    }
  }

  // Resolves raw user input to a checksummed address, or null.
  // Returns { address, via } where via is "address" | "ai-name" | null.
  async function resolveTargetInput(raw) {
    const value = (raw || "").trim();
    if (!value) return { address: null, via: null };
    if (isAddress(value)) return { address: ethers.getAddress(value), via: "address" };
    if (/\.ai$/i.test(value)) {
      const addr = await resolveAiName(value);
      return { address: addr, via: addr ? "ai-name" : null };
    }
    return { address: null, via: null };
  }

  /* ---------------- wallet ---------------- */
  async function connectWallet() {
    if (typeof ethers === "undefined") {
      showGlobalError(
        "Could not load the blockchain library (ethers.js). Check your connection and reload the page."
      );
      return;
    }
    if (!window.ethereum) {
      showGlobalError(
        "No wallet detected. Install an injected wallet (for example a browser wallet extension) and try again."
      );
      return;
    }
    try {
      browserProvider = new ethers.BrowserProvider(window.ethereum);
      const accounts = await browserProvider.send("eth_requestAccounts", []);
      if (!accounts.length) return;
      state.account = ethers.getAddress(accounts[0]);
      const network = await browserProvider.getNetwork();
      state.chainId = Number(network.chainId);
      await ensureChain();
      await refreshWalletUI();
      await checkHolder();
      await refreshExistingAttestation();
      updateAttestState();
    } catch (err) {
      if (err && (err.code === 4001 || err.code === "ACTION_REJECTED")) {
        showGlobalError("Connection request was rejected in the wallet.");
      } else {
        showGlobalError("Could not connect wallet: " + (err && err.message ? err.message : err));
      }
    }
  }

  async function ensureChain() {
    if (state.chainId === CONFIG.CHAIN_ID) return true;
    try {
      await window.ethereum.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: CONFIG.CHAIN_HEX }],
      });
      state.chainId = CONFIG.CHAIN_ID;
      return true;
    } catch (err) {
      if (err && err.code === 4902) {
        // Chain not added to the wallet — add BNB Chain mainnet.
        try {
          await window.ethereum.request({
            method: "wallet_addEthereumChain",
            params: [{
              chainId: CONFIG.CHAIN_HEX,
              chainName: CONFIG.CHAIN_NAME,
              nativeCurrency: { name: "BNB", symbol: "BNB", decimals: 18 },
              rpcUrls: [CONFIG.RPC_URL],
              blockExplorerUrls: [CONFIG.BSCSCAN_BASE],
            }],
          });
          state.chainId = CONFIG.CHAIN_ID;
          return true;
        } catch (addErr) {
          showGlobalError("Could not add BNB Chain to the wallet. Please switch networks manually.");
          return false;
        }
      }
      showGlobalError("Please switch your wallet to BNB Chain mainnet (chain 56) to attest.");
      return false;
    }
  }

  async function checkHolder() {
    if (!state.account) { state.isHolder = null; return; }
    try {
      const bal = await agentIdContract.balanceOf(state.account);
      state.isHolder = bal > 0n;
    } catch {
      state.isHolder = null;
    }
    refreshWalletUI();
  }

  function refreshWalletUI() {
    const btn = $("connectBtn");
    const bar = $("holderBar");
    const status = $("holderStatus");
    if (!state.account) {
      btn.textContent = "Connect wallet";
      bar.hidden = true;
      return;
    }
    btn.textContent = shorten(state.account);
    bar.hidden = false;
    if (state.isHolder === true) {
      status.innerHTML = `<span class="ok">Agent ID holder ✓</span> — connected as ${shorten(state.account)}. You can attest.`;
    } else if (state.isHolder === false) {
      status.innerHTML = `<span class="no">Not an Agent ID holder</span> — connected as ${shorten(state.account)}. You can browse the leaderboard and profiles, but attesting requires an Agent ID.`;
    } else {
      status.textContent = `Connected as ${shorten(state.account)}. Checking Agent ID status…`;
    }
  }

  function listenWalletEvents() {
    if (!window.ethereum || !window.ethereum.on) return;
    window.ethereum.on("accountsChanged", (accounts) => {
      state.account = accounts && accounts.length ? ethers.getAddress(accounts[0]) : null;
      state.isHolder = null;
      state.existingAttestation = null;
      $("existingCard").hidden = true;
      refreshWalletUI();
      if (state.account) {
        checkHolder().then(refreshExistingAttestation).then(updateAttestState);
      } else {
        updateAttestState();
      }
    });
    window.ethereum.on("chainChanged", () => {
      // Simplest correct behaviour: reload so providers re-initialise.
      window.location.reload();
    });
  }

  /* ---------------- attest form ---------------- */
  function setScore(score) {
    state.selectedScore = score;
    document.querySelectorAll("#starPicker .star").forEach((btn) => {
      const s = Number(btn.dataset.score);
      btn.classList.toggle("lit", s <= score);
      btn.setAttribute("aria-checked", s === score ? "true" : "false");
    });
    $("scoreLabel").textContent = score ? SCORE_LABELS[score] : "No score selected";
    updateAttestState();
  }

  function attestDisabledReason() {
    if (typeof ethers === "undefined" || !readProvider) {
      return "The blockchain library failed to load. Check your connection and reload the page.";
    }
    if (!CONFIG.IS_DEPLOYED) return "Attesting goes live after the contract is deployed.";
    if (!state.account) return "Connect your wallet to attest.";
    if (state.chainId !== null && state.chainId !== CONFIG.CHAIN_ID) {
      return "Switch your wallet to BNB Chain mainnet (chain 56) to attest.";
    }
    if (state.isHolder === false) return "Attesting requires an Agent ID. This wallet does not hold one.";
    if (state.isHolder === null) return "Checking Agent ID status…";
    if (!state.resolvedTarget) return "Enter a valid agent wallet address.";
    if (state.resolvedTarget.toLowerCase() === state.account.toLowerCase()) {
      return "You cannot attest to yourself.";
    }
    if (!state.selectedScore) return "Pick a score from 1 to 5.";
    return null;
  }

  function updateAttestState() {
    const reason = attestDisabledReason();
    const btn = $("attestBtn");
    const notice = $("attestNotice");
    btn.disabled = Boolean(reason);
    btn.textContent = state.existingAttestation ? "Update attestation" : "Attest";
    $("revokeBtn").hidden = !state.existingAttestation;
    if (reason) {
      notice.className = "notice notice-info";
      notice.textContent = reason;
    } else if (state.existingAttestation) {
      notice.className = "notice notice-ok";
      notice.textContent = "You have already attested to this agent — submitting updates your attestation.";
    } else {
      notice.className = "notice";
      notice.textContent = "";
    }
  }

  async function refreshExistingAttestation() {
    const card = $("existingCard");
    card.hidden = true;
    state.existingAttestation = null;
    if (!CONFIG.IS_DEPLOYED || !state.account || !state.resolvedTarget) {
      updateAttestState();
      return;
    }
    try {
      const att = await readContract.getAttestation(state.account, state.resolvedTarget);
      if (att.exists) {
        state.existingAttestation = att;
        $("existingScore").textContent = `${att.score} / 5 (${starsText(Number(att.score))})`;
        $("existingCategory").textContent = CONFIG.CATEGORIES[Number(att.category)] || "—";
        $("existingComment").textContent = att.comment || "(no comment)";
        $("existingUpdated").textContent = fmtDate(att.updatedAt);
        card.hidden = false;
        // Prefill the form with the current attestation.
        setScore(Number(att.score));
        $("categorySelect").value = String(Number(att.category));
        $("commentInput").value = att.comment || "";
        updateCharCount();
      }
    } catch (err) {
      console.warn("getAttestation failed:", err);
    }
    updateAttestState();
  }

  let resolveTimer = null;
  function onTargetInput() {
    const raw = $("targetInput").value;
    const statusEl = $("resolveStatus");
    state.resolvedTarget = null;
    state.existingAttestation = null;
    $("existingCard").hidden = true;
    clearTimeout(resolveTimer);
    updateAttestState();
    if (!raw.trim()) { statusEl.textContent = ""; return; }
    if (isAddress(raw)) {
      state.resolvedTarget = ethers.getAddress(raw.trim());
      statusEl.innerHTML = "";
      refreshExistingAttestation();
      return;
    }
    if (/\.ai$/i.test(raw.trim())) {
      statusEl.textContent = "Resolving .ai name…";
      resolveTimer = setTimeout(async () => {
        const { address } = await resolveTargetInput(raw);
        if ($("targetInput").value.trim() !== raw.trim()) return; // input changed meanwhile
        if (address) {
          state.resolvedTarget = address;
          statusEl.innerHTML = `<span class="resolved">Resolved to ${shorten(address)}.</span>`;
          refreshExistingAttestation();
        } else {
          statusEl.innerHTML = `<span class="failed">Could not resolve that .ai name — please enter the agent's wallet address instead.</span>`;
        }
        updateAttestState();
      }, 400);
      return;
    }
    statusEl.innerHTML = `<span class="failed">Enter a wallet address (0x…) or a .ai name.</span>`;
  }

  function updateCharCount() {
    $("charCount").textContent = `${$("commentInput").value.length} / ${CONFIG.MAX_COMMENT_LENGTH}`;
  }

  function setTxStatus(html) {
    const el = $("txStatus");
    el.hidden = false;
    el.innerHTML = html;
  }

  async function submitAttestation(event) {
    event.preventDefault();
    const reason = attestDisabledReason();
    if (reason) return;
    const target = state.resolvedTarget;
    const score = state.selectedScore;
    const category = Number($("categorySelect").value);
    const comment = $("commentInput").value.trim();
    try {
      if (!(await ensureChain())) return;
      const signer = await browserProvider.getSigner();
      const contract = new ethers.Contract(CONFIG.CONTRACT_ADDRESS, AGENT_REP_ABI, signer);
      setTxStatus("Waiting for confirmation in your wallet…");
      const tx = await contract.attest(target, score, category, comment);
      setTxStatus(
        `Transaction sent. <a href="${bscscanTx(tx.hash)}" target="_blank" rel="noopener">View on BscScan</a> — waiting for confirmation…`
      );
      const receipt = await tx.wait();
      if (receipt.status === 1n || receipt.status === 1) {
        setTxStatus(
          `Attestation confirmed. <a href="${bscscanTx(tx.hash)}" target="_blank" rel="noopener">View on BscScan</a>`
        );
      } else {
        setTxStatus(
          `Transaction was mined but failed on-chain. <a href="${bscscanTx(tx.hash)}" target="_blank" rel="noopener">View on BscScan</a>`
        );
      }
      state.eventsCache = null; // leaderboard/profile data is now stale
      state.leaderboardLoaded = false;
      await refreshExistingAttestation();
    } catch (err) {
      if (err && (err.code === 4001 || err.code === "ACTION_REJECTED")) {
        setTxStatus("Transaction rejected in the wallet. Nothing was sent.");
      } else {
        setTxStatus(`Attestation failed: ${err && err.message ? err.message : err}`);
      }
    }
  }

  async function revokeAttestation() {
    if (!state.existingAttestation || !state.resolvedTarget) return;
    if (!window.confirm("Revoke your attestation to this agent? This is an on-chain transaction.")) return;
    try {
      if (!(await ensureChain())) return;
      const signer = await browserProvider.getSigner();
      const contract = new ethers.Contract(CONFIG.CONTRACT_ADDRESS, AGENT_REP_ABI, signer);
      setTxStatus("Waiting for confirmation in your wallet…");
      const tx = await contract.revoke(state.resolvedTarget);
      setTxStatus(
        `Transaction sent. <a href="${bscscanTx(tx.hash)}" target="_blank" rel="noopener">View on BscScan</a> — waiting for confirmation…`
      );
      const receipt = await tx.wait();
      if (receipt.status === 1n || receipt.status === 1) {
        setTxStatus(
          `Attestation revoked. <a href="${bscscanTx(tx.hash)}" target="_blank" rel="noopener">View on BscScan</a>`
        );
      } else {
        setTxStatus(
          `Transaction was mined but failed on-chain. <a href="${bscscanTx(tx.hash)}" target="_blank" rel="noopener">View on BscScan</a>`
        );
      }
      state.eventsCache = null;
      state.leaderboardLoaded = false;
      await refreshExistingAttestation();
    } catch (err) {
      if (err && (err.code === 4001 || err.code === "ACTION_REJECTED")) {
        setTxStatus("Transaction rejected in the wallet. Nothing was sent.");
      } else {
        setTxStatus(`Revoke failed: ${err && err.message ? err.message : err}`);
      }
    }
  }

  /* ---------------- event scanning (shared by leaderboard + profile) ---------------- */
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // One eth_getLogs range across the RPC list: try each provider
  // in order; if a provider rejects the range as too large or
  // rate-limited, halve the range and recurse (down to
  // LOG_MIN_CHUNK). Whole-range failures retry with backoff.
  async function getLogsRange(address, topics, start, end) {
    let lastErr = null;
    for (let attempt = 0; attempt <= CONFIG.LOG_RETRIES; attempt++) {
      for (const provider of logProviders) {
        try {
          return await provider.getLogs({
            address,
            topics,
            fromBlock: start,
            toBlock: end,
          });
        } catch (err) {
          lastErr = err;
          const msg = String((err && err.message) || err).toLowerCase();
          const rangeRejected =
            msg.includes("-32005") ||
            msg.includes("limit exceeded") ||
            msg.includes("range") ||
            msg.includes("too many") ||
            msg.includes("response size") ||
            msg.includes("more than");
          if (rangeRejected && end - start + 1 > CONFIG.LOG_MIN_CHUNK) {
            const mid = start + Math.floor((end - start) / 2);
            const left = await getLogsRange(address, topics, start, mid);
            const right = await getLogsRange(address, topics, mid + 1, end);
            return left.concat(right);
          }
        }
      }
      if (attempt < CONFIG.LOG_RETRIES) await sleep(600 * (attempt + 1));
    }
    throw lastErr || new Error("eth_getLogs failed on all RPC endpoints");
  }

  // Scans Attested / AttestationUpdated / AttestationRevoked logs
  // for one block range, chunks fetched in parallel.
  async function scanRange(from, to, onProgress) {
    const iface = new ethers.Interface(AGENT_REP_ABI);
    const topics = [
      ethers.id("Attested(address,address,uint8,uint8,string,uint256)"),
      ethers.id("AttestationUpdated(address,address,uint8,uint8,string,uint256)"),
      ethers.id("AttestationRevoked(address,address,uint256)"),
    ];
    const ranges = [];
    for (let s = from; s <= to; s += CONFIG.LOG_CHUNK_BLOCKS) {
      ranges.push([s, Math.min(s + CONFIG.LOG_CHUNK_BLOCKS - 1, to)]);
    }
    const events = [];
    let cursor = 0;
    async function worker() {
      while (cursor < ranges.length) {
        const [start, end] = ranges[cursor++];
        const logs = await getLogsRange(CONFIG.CONTRACT_ADDRESS, [topics], start, end);
        for (const log of logs) {
          try {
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
              blockNumber: log.blockNumber,
              txHash: log.transactionHash,
            });
          } catch (err) {
            console.warn("Could not parse log:", log, err);
          }
        }
        if (onProgress) onProgress(start, end, to);
      }
    }
    const workers = [];
    const parallel = Math.min(CONFIG.LOG_PARALLEL || 1, ranges.length);
    for (let i = 0; i < parallel; i++) workers.push(worker());
    await Promise.all(workers);
    return events;
  }

  // Loads all AgentRep events: starts from the bundled verified
  // snapshot (js/snapshot.js, built from tx receipts), scans only
  // the tail after it live, and verifies the merged current count
  // against totalAttestations(). The count check catches endpoints
  // that return incomplete logs (e.g. empty results under rate
  // limiting): on mismatch it falls back to a full scan, and only
  // renders when the numbers provably agree.
  async function loadAllEvents(onProgress) {
    if (state.eventsCache) return state.eventsCache.events;
    const latest = await readProvider.getBlockNumber();
    const total = readContract ? Number(await readContract.totalAttestations()) : null;
    const fullFrom = CONFIG.SCAN_START_BLOCK || CONFIG.DEPLOY_BLOCK || 0;
    const snap = window.AGENTREP_SNAPSHOT;
    let events = null;

    if (snap && Array.isArray(snap.events) && snap.throughBlock >= fullFrom) {
      events = snap.events.slice();
      const tailFrom = snap.throughBlock + 1;
      if (tailFrom <= latest) {
        try {
          events = events.concat(await scanRange(tailFrom, latest, onProgress));
        } catch (err) {
          // Tail scan failed: the snapshot alone is provably
          // complete iff its current count equals the live total.
          if (total === null || currentAttestations(events).length !== total) throw err;
        }
      }
    } else {
      events = await scanRange(fullFrom, latest, onProgress);
    }

    if (total !== null && currentAttestations(events).length !== total) {
      const full = await scanRange(fullFrom, latest, onProgress);
      if (currentAttestations(full).length === total) {
        events = full;
      } else {
        throw new Error(
          "event scan incomplete: found " +
            currentAttestations(full).length +
            " current attestation(s) but the contract reports " +
            total
        );
      }
    }

    events.sort((a, b) => a.blockNumber - b.blockNumber);
    state.eventsCache = { events, fromBlock: fullFrom, toBlock: latest, fetchedAt: Date.now() };
    return events;
  }

  // Collapses events into the current attestation per (attester, target)
  // pair: Attested/Updated overwrite, Revoked removes.
  function currentAttestations(events) {
    const map = new Map(); // "attester|target" -> attestation
    for (const ev of events) {
      const key = `${ev.attester.toLowerCase()}|${ev.target.toLowerCase()}`;
      if (ev.name === "AttestationRevoked") {
        map.delete(key);
      } else {
        map.set(key, ev);
      }
    }
    return [...map.values()];
  }

  function aggregateScores(attestations) {
    const byTarget = new Map(); // target -> { total, count, latest }
    for (const a of attestations) {
      const t = a.target;
      let entry = byTarget.get(t);
      if (!entry) {
        entry = { target: t, total: 0, count: 0, latest: 0 };
        byTarget.set(t, entry);
      }
      entry.total += a.score;
      entry.count += 1;
      if (a.timestamp && a.timestamp > entry.latest) entry.latest = a.timestamp;
    }
    return [...byTarget.values()]
      .map((e) => ({ ...e, avg: e.total / e.count }))
      .sort((a, b) => b.avg - a.avg || b.count - a.count);
  }

  /* ---------------- leaderboard ---------------- */
  async function loadLeaderboard(force) {
    const emptyEl = $("leaderboardEmpty");
    const loadingEl = $("leaderboardLoading");
    const table = $("leaderboardTable");
    const note = $("leaderboardNote");
    const refreshBtn = $("refreshLeaderboard");

    if (!CONFIG.IS_DEPLOYED) {
      emptyEl.hidden = false;
      emptyEl.className = "notice notice-info";
      emptyEl.textContent =
        "The leaderboard goes live after the AgentRep contract is deployed. No data yet — nothing here is a placeholder ranking.";
      loadingEl.hidden = true;
      table.hidden = true;
      note.hidden = true;
      refreshBtn.hidden = true;
      return;
    }
    if (!readContract) {
      emptyEl.hidden = false;
      emptyEl.className = "notice notice-warn";
      emptyEl.textContent =
        "Could not load the blockchain library (ethers.js). Check your connection and reload the page.";
      loadingEl.hidden = true;
      table.hidden = true;
      note.hidden = true;
      refreshBtn.hidden = true;
      return;
    }
    if (state.leaderboardLoading) return;
    if (state.leaderboardLoaded && !force) return;
    state.leaderboardLoading = true;
    emptyEl.hidden = true;
    table.hidden = true;
    note.hidden = true;
    refreshBtn.hidden = true;
    loadingEl.hidden = false;

    try {
      const events = await loadAllEvents((start, end, latest) => {
        $("leaderboardLoadingText").textContent =
          `Reading on-chain events… blocks ${start.toLocaleString()}–${end.toLocaleString()} of ${latest.toLocaleString()}`;
      });
      const ranked = aggregateScores(currentAttestations(events));
      loadingEl.hidden = false; // keep visible until render done
      const body = $("leaderboardBody");
      body.innerHTML = "";
      if (!ranked.length) {
        loadingEl.hidden = true;
        emptyEl.hidden = false;
        emptyEl.className = "notice notice-info";
        emptyEl.textContent = "No attestations yet. Be the first to attest to an agent.";
        state.leaderboardLoaded = true;
        state.leaderboardLoading = false;
        return;
      }
      ranked.forEach((row, i) => {
        const tr = document.createElement("tr");
        const profileLink = `#/profile?address=${row.target}`;
        tr.innerHTML =
          `<td class="rank">${i + 1}</td>` +
          `<td class="addr"><a href="${profileLink}">${shorten(row.target)}</a></td>` +
          `<td class="avg">${row.avg.toFixed(2)} <span class="attest-stars">${starsText(Math.round(row.avg))}</span></td>` +
          `<td>${row.count}</td>` +
          `<td>${row.latest ? fmtDate(row.latest) : "—"}</td>`;
        body.appendChild(tr);
      });
      loadingEl.hidden = true;
      table.hidden = false;
      note.hidden = false;
      note.textContent = `Ranked by average score, then by attestation count. Built from ${events.length} on-chain event(s) (verified snapshot + live scan, checked against the contract total).`;
      refreshBtn.hidden = false;
      state.leaderboardLoaded = true;
    } catch (err) {
      loadingEl.hidden = true;
      emptyEl.hidden = false;
      emptyEl.className = "notice notice-warn";
      emptyEl.textContent = "Could not read the leaderboard from the chain: " + (err && err.message ? err.message : err);
      console.warn("Leaderboard load failed:", err);
    } finally {
      state.leaderboardLoading = false;
    }
  }

  /* ---------------- hero stats ---------------- */
  async function loadHeroStats() {
    const strip = $("heroStats");
    if (!CONFIG.IS_DEPLOYED || !readContract) { strip.hidden = true; return; }
    try {
      const total = await readContract.totalAttestations();
      $("statTotal").textContent = Number(total).toLocaleString();
      strip.hidden = false;
      // Agents rated + average need the event scan; reuse the cache.
      const events = await loadAllEvents();
      const ranked = aggregateScores(currentAttestations(events));
      $("statAgents").textContent = ranked.length.toLocaleString();
      const all = currentAttestations(events);
      $("statAvg").textContent = all.length
        ? (all.reduce((s, a) => s + a.score, 0) / all.length).toFixed(2)
        : "—";
    } catch (err) {
      console.warn("Hero stats failed:", err);
      strip.hidden = true;
    }
  }

  /* ---------------- profile ---------------- */
  async function loadProfile(rawInput) {
    const emptyEl = $("profileEmpty");
    const loadingEl = $("profileLoading");
    const resultEl = $("profileResult");
    const resolveEl = $("profileResolveStatus");
    emptyEl.hidden = true;
    resultEl.hidden = true;

    if (!CONFIG.IS_DEPLOYED) {
      emptyEl.hidden = false;
      emptyEl.className = "notice notice-info";
      emptyEl.textContent = "Profiles go live after the AgentRep contract is deployed.";
      return;
    }
    if (!readContract) {
      emptyEl.hidden = false;
      emptyEl.className = "notice notice-warn";
      emptyEl.textContent =
        "Could not load the blockchain library (ethers.js). Check your connection and reload the page.";
      return;
    }

    const { address, via } = await resolveTargetInput(rawInput);
    if (!address) {
      if (/\.ai$/i.test((rawInput || "").trim())) {
        resolveEl.innerHTML = `<span class="failed">Could not resolve that .ai name — please enter the agent's wallet address instead.</span>`;
      } else {
        resolveEl.innerHTML = `<span class="failed">Enter a valid wallet address (0x…) or a .ai name.</span>`;
      }
      return;
    }
    resolveEl.innerHTML = via === "ai-name"
      ? `<span class="resolved">Resolved to ${shorten(address)}.</span>`
      : "";

    loadingEl.hidden = false;
    try {
      const [score, events] = await Promise.all([
        readContract.getScore(address),
        loadAllEvents(),
      ]);
      const current = currentAttestations(events);
      const lower = address.toLowerCase();
      const received = current
        .filter((a) => a.target.toLowerCase() === lower)
        .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
      const given = current
        .filter((a) => a.attester.toLowerCase() === lower)
        .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

      $("profileAddress").textContent = address;
      $("profileBscScan").href = bscscanAddress(address);
      $("profileAvg").textContent = fmtAvg(score.totalScore, score.count);
      $("profileCount").textContent = Number(score.count).toLocaleString();
      $("profileGiven").textContent = given.length.toLocaleString();
      renderAttestationList($("receivedList"), received, "attester");
      renderAttestationList($("givenList"), given, "target");
      loadingEl.hidden = true;
      resultEl.hidden = false;
    } catch (err) {
      loadingEl.hidden = true;
      emptyEl.hidden = false;
      emptyEl.className = "notice notice-warn";
      emptyEl.textContent = "Could not read this profile from the chain: " + (err && err.message ? err.message : err);
      console.warn("Profile load failed:", err);
    }
  }

  function renderAttestationList(listEl, items, otherSide) {
    listEl.innerHTML = "";
    if (!items.length) {
      const li = document.createElement("li");
      li.className = "attest-empty";
      li.textContent = "None yet.";
      listEl.appendChild(li);
      return;
    }
    for (const a of items) {
      const other = otherSide === "attester" ? a.attester : a.target;
      const li = document.createElement("li");
      const label = otherSide === "attester" ? "from" : "to";
      const comment = document.createElement("p");
      comment.className = "attest-comment";
      comment.textContent = a.comment || "(no comment)";
      li.innerHTML =
        `<div class="attest-meta">` +
        `<span class="attest-stars" title="${a.score} of 5">${starsText(a.score)}</span>` +
        `<span class="attest-cat">${CONFIG.CATEGORIES[a.category] || "General"}</span>` +
        `<span class="attest-addr">${label} <a href="#/profile?address=${other}">${shorten(other)}</a></span>` +
        `<span class="attest-time">${a.timestamp ? fmtDate(a.timestamp) : ""}</span>` +
        `</div>`;
      li.appendChild(comment);
      listEl.appendChild(li);
    }
  }

  /* ---------------- footer links ---------------- */
  function initFooter() {
    const contractLink = $("footerContractLink");
    if (CONFIG.IS_DEPLOYED) {
      contractLink.href = bscscanAddress(CONFIG.CONTRACT_ADDRESS);
      contractLink.textContent = "Contract on BscScan";
    } else {
      contractLink.href = CONFIG.BSCSCAN_BASE;
      contractLink.textContent = "Contract on BscScan (after deploy)";
    }
    const gh = $("footerGithubLink");
    gh.href = CONFIG.GITHUB_URL;
    if (CONFIG.GITHUB_URL === "https://github.com/") {
      gh.textContent = "GitHub (link after repo is created)";
    }
  }

  /* ---------------- init ---------------- */
  function init() {
    initTheme();
    initFooter();

    if (!CONFIG.IS_DEPLOYED) {
      $("deployBanner").hidden = false;
    }

    // If ethers.js failed to load, the UI still initialises; only the
    // chain features degrade (each one explains itself). Never bail out
    // of the whole page for a library failure.
    const chainReady = initProviders();
    if (!chainReady) {
      $("connectBtn").disabled = true;
      $("connectBtn").title = "Blockchain library failed to load";
    }

    $("connectBtn").addEventListener("click", connectWallet);
    listenWalletEvents();

    // Attest form
    document.querySelectorAll("#starPicker .star").forEach((btn) => {
      btn.addEventListener("click", () => setScore(Number(btn.dataset.score)));
    });
    $("targetInput").addEventListener("input", onTargetInput);
    $("commentInput").addEventListener("input", updateCharCount);
    $("attestForm").addEventListener("submit", submitAttestation);
    $("revokeBtn").addEventListener("click", revokeAttestation);
    updateCharCount();
    updateAttestState();

    // Leaderboard
    $("refreshLeaderboard").addEventListener("click", () => {
      state.eventsCache = null;
      state.leaderboardLoaded = false;
      loadLeaderboard(true);
    });

    // Profile
    $("profileForm").addEventListener("submit", (e) => {
      e.preventDefault();
      loadProfile($("profileInput").value);
    });

    // Routing (supports #/profile?address=0x… deep links)
    window.addEventListener("hashchange", () => {
      renderRoute();
      const match = window.location.hash.match(/address=(0x[0-9a-fA-F]{40})/);
      if (currentRoute() === "profile" && match) {
        $("profileInput").value = match[1];
        loadProfile(match[1]);
      }
    });
    renderRoute();
    const match = window.location.hash.match(/address=(0x[0-9a-fA-F]{40})/);
    if (currentRoute() === "profile" && match) {
      $("profileInput").value = match[1];
      loadProfile(match[1]);
    }

    // If a wallet is already connected, pick it up silently.
    if (window.ethereum && window.ethereum.request) {
      window.ethereum
        .request({ method: "eth_accounts" })
        .then((accounts) => {
          if (accounts && accounts.length) {
            browserProvider = new ethers.BrowserProvider(window.ethereum);
            state.account = ethers.getAddress(accounts[0]);
            return browserProvider.getNetwork().then((network) => {
              state.chainId = Number(network.chainId);
              refreshWalletUI();
              return checkHolder();
            }).then(() => {
              refreshExistingAttestation();
              updateAttestState();
            });
          }
        })
        .catch(() => { /* no pre-connected account; user connects manually */ });
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
