// AfterSignal Sentinel — autonomous policy agent for tokenized stocks on Solana.
// Pure, dependency-free core shared by the CLI, the web console and the tests.
// The agent NEVER custodies funds and NEVER signs: it decides, explains, logs,
// and prepares a Solana Memo attestation that only the user's wallet can sign.

export const ASSETS = [
  { id: "nvidia-xstock",    symbol: "NVDAx",  name: "NVIDIA xStock",    mint: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh" },
  { id: "apple-xstock",     symbol: "AAPLx",  name: "Apple xStock",     mint: "" },
  { id: "tesla-xstock",     symbol: "TSLAx",  name: "Tesla xStock",     mint: "" },
  { id: "microsoft-xstock", symbol: "MSFTx",  name: "Microsoft xStock", mint: "" },
  { id: "alphabet-xstock",  symbol: "GOOGLx", name: "Alphabet xStock",  mint: "" },
  { id: "amazon-xstock",    symbol: "AMZNx",  name: "Amazon xStock",    mint: "" },
  { id: "meta-xstock",      symbol: "METAx",  name: "Meta xStock",      mint: "" },
  { id: "coinbase-xstock",  symbol: "COINx",  name: "Coinbase xStock",  mint: "" },
];

// CoinGecko values observed 2026-12-10. Used ONLY when the API is unreachable,
// and always labelled as a stale snapshot — never presented as live data.
export const FALLBACK_SNAPSHOT = {
  "nvidia-xstock":    { price: 133.15, change24h: 3.57,  volume: 23179686 },
  "apple-xstock":     { price: 348.89, change24h: -1.28, volume: 6021440 },
  "tesla-xstock":     { price: 350.37, change24h: -1.91, volume: 9219889 },
  "microsoft-xstock": { price: 455.53, change24h: -3.52, volume: 824666 },
  "alphabet-xstock":  { price: 281.70, change24h: -0.78, volume: 7714386 },
  "amazon-xstock":    { price: 254.80, change24h: -1.02, volume: 3336184 },
  "meta-xstock":      { price: 650.85, change24h: -0.63, volume: 2933079 },
  "coinbase-xstock":  { price: 103.44, change24h: 3.33,  volume: 9942189 },
};

export const DEFAULT_POLICY = Object.freeze({
  premiumWatchPct: 2,      // |premium| >= 2%  -> WATCH
  premiumAlertPct: 4,      // |premium| >= 4%  -> ALERT (+ paper action if held)
  moveAlertPct: 6,         // |24h move| >= 6% -> ALERT
  minVolumeUsd: 250_000,   // below this, data is too thin to act on
  maxPaperActionPct: 25,   // paper trim/add is capped at 25% of the position
  cooldownMs: 30 * 60_000, // same asset+action cannot re-fire for 30 min
  staleAfterMs: 10 * 60_000,
  killSwitch: false,       // true -> agent observes only, proposes nothing
});

export function premiumPct(price, reference) {
  if (!Number.isFinite(price) || !Number.isFinite(reference) || reference <= 0) return null;
  return ((price - reference) / reference) * 100;
}

// cyrb53 — small deterministic hash for the decision-log chain (tamper-evident
// ordering, not a cryptographic signature; the Solana Memo anchors the head).
export function hash53(str, seed = 0) {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0");
}

const round2 = (n) => Math.round(n * 100) / 100;

/**
 * One agent tick.
 * @param {object} input
 * @param {object} input.market   id -> {price, change24h, volume}
 * @param {object} [input.refs]   id -> underlying reference price (NYSE close)
 * @param {object} [input.holdings] id -> quantity held
 * @param {object} [input.policy] overrides for DEFAULT_POLICY
 * @param {object} [input.state]  agent memory from the previous tick
 * @param {number} [input.now]    epoch ms (injectable for tests)
 * @param {number} [input.dataAgeMs] age of the market snapshot
 * @returns {{decisions: object[], state: object, summary: object}}
 */
export function runTick({ market, refs = {}, holdings = {}, policy = {}, state, now = Date.now(), dataAgeMs = 0 }) {
  const p = { ...DEFAULT_POLICY, ...policy };
  const prev = state ?? { log: [], lastFired: {}, tick: 0 };
  const stale = dataAgeMs > p.staleAfterMs;
  const decisions = [];

  for (const asset of ASSETS) {
    const m = market?.[asset.id];
    const base = { symbol: asset.symbol, id: asset.id, at: new Date(now).toISOString() };
    if (!m || !Number.isFinite(m.price)) {
      decisions.push({ ...base, action: "NO_DATA", severity: "info",
        reason: "No CoinGecko price for this asset; agent takes no view." });
      continue;
    }
    const prem = premiumPct(m.price, refs[asset.id]);
    const qty = Number(holdings[asset.id]) || 0;
    const thin = (m.volume ?? 0) < p.minVolumeUsd;
    const signals = [];
    if (prem !== null && Math.abs(prem) >= p.premiumAlertPct) signals.push(`premium ${round2(prem)}% beyond ±${p.premiumAlertPct}% band`);
    else if (prem !== null && Math.abs(prem) >= p.premiumWatchPct) signals.push(`premium ${round2(prem)}% beyond ±${p.premiumWatchPct}% watch band`);
    if (Number.isFinite(m.change24h) && Math.abs(m.change24h) >= p.moveAlertPct) signals.push(`24h move ${round2(m.change24h)}% beyond ±${p.moveAlertPct}%`);
    if (thin) signals.push(`thin liquidity ($${Math.round(m.volume ?? 0).toLocaleString("en-US")} 24h volume)`);

    let action = "HOLD", severity = "ok";
    if (p.killSwitch) { action = "OBSERVE_ONLY"; severity = "info"; }
    else if (stale) { action = "STALE_DATA"; severity = "warn"; }
    else if (prem !== null && Math.abs(prem) >= p.premiumAlertPct && !thin && qty > 0) {
      // Rich vs underlying -> paper-trim; cheap vs underlying -> paper-add plan.
      action = prem > 0 ? "PAPER_TRIM" : "PAPER_ADD";
      severity = "alert";
    } else if (signals.length && (Math.abs(prem ?? 0) >= p.premiumAlertPct || Math.abs(m.change24h ?? 0) >= p.moveAlertPct)) {
      action = "ALERT"; severity = "alert";
    } else if (signals.length) { action = "WATCH"; severity = "warn"; }

    const d = { ...base, action, severity, price: m.price,
      change24h: m.change24h ?? null, premiumPct: prem === null ? null : round2(prem),
      volume: m.volume ?? null, qty,
      reason: p.killSwitch ? "Kill switch on: observing only, proposing nothing."
        : stale ? `Market snapshot is ${Math.round(dataAgeMs / 60000)} min old (limit ${p.staleAfterMs / 60000}); refusing to act on stale data.`
        : signals.length ? signals.join("; ") + "."
        : prem === null ? "Within bands; no underlying reference set, premium unknown."
        : "Premium and 24h move inside policy bands." };

    if (action === "PAPER_TRIM" || action === "PAPER_ADD") {
      const frac = Math.min(p.maxPaperActionPct, Math.abs(prem)) / 100;
      d.paperPlan = { side: action === "PAPER_TRIM" ? "sell" : "buy",
        qty: round2(qty * frac), estUsd: round2(qty * frac * m.price),
        requiresHumanApproval: true,
        note: "Paper plan only. Sentinel never signs or moves funds; a human executes (or not) in their own wallet." };
    }

    // Cooldown: identical asset+action inside the window is logged as suppressed.
    const key = `${asset.id}:${action}`;
    const last = prev.lastFired[key];
    if ((action === "ALERT" || action.startsWith("PAPER_")) && last && now - last < p.cooldownMs) {
      d.suppressed = true;
      d.reason += ` (repeat suppressed by ${p.cooldownMs / 60000}-min cooldown)`;
    }
    decisions.push(d);
  }

  const lastFired = { ...prev.lastFired };
  for (const d of decisions) {
    if (!d.suppressed && (d.action === "ALERT" || d.action.startsWith("PAPER_"))) {
      lastFired[`${d.id}:${d.action}`] = now;
    }
  }

  // Hash-chained decision log: each entry commits to the previous head.
  const log = [...prev.log];
  let head = log.length ? log[log.length - 1].hash : "genesis";
  for (const d of decisions) {
    const entry = { tick: prev.tick + 1, at: d.at, symbol: d.symbol, action: d.action,
      premiumPct: d.premiumPct ?? null, suppressed: !!d.suppressed, prev: head };
    entry.hash = hash53(JSON.stringify(entry));
    head = entry.hash;
    log.push(entry);
  }

  const counts = {};
  for (const d of decisions) counts[d.action] = (counts[d.action] ?? 0) + 1;
  return { decisions,
    state: { log, lastFired, tick: prev.tick + 1 },
    summary: { tick: prev.tick + 1, at: new Date(now).toISOString(), counts,
      logHead: head, logLength: log.length, stale, killSwitch: p.killSwitch } };
}

/** Solana Memo payload anchoring one tick's decision-log head (devnet). */
export function memoPayload(summary, decisions) {
  const notable = decisions.filter(d => d.action !== "HOLD" && !d.suppressed)
    .map(d => `${d.symbol}:${d.action}`);
  return JSON.stringify({ app: "AfterSignalSentinel", v: 1, type: "agent-decision-attestation",
    tick: summary.tick, at: summary.at, logHead: summary.logHead,
    notable: notable.slice(0, 8), counts: summary.counts });
}

/** Verify a decision log's hash chain. Returns {ok, brokenAt?}. */
export function verifyLog(log) {
  let head = "genesis";
  for (let i = 0; i < log.length; i++) {
    const { hash, ...rest } = log[i];
    if (rest.prev !== head) return { ok: false, brokenAt: i };
    if (hash53(JSON.stringify(rest)) !== hash) return { ok: false, brokenAt: i };
    head = hash;
  }
  return { ok: true, head };
}
