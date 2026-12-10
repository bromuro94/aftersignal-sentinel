#!/usr/bin/env node
// Sentinel CLI: one autonomous tick (or a loop with --watch <seconds>).
// Usage: node src/cli.mjs [--refs refs.json] [--holdings holdings.json] [--watch 120] [--kill]
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { runTick, memoPayload, verifyLog } from "./agent.mjs";
import { fetchMarketOrFallback } from "./coingecko.mjs";

const args = process.argv.slice(2);
if (args.includes("--help") || args.includes("-h")) {
  console.log(`AfterSignal Sentinel — autonomous xStock premium agent (Solana × CoinGecko)
Usage: node src/cli.mjs [--refs refs.json] [--holdings holdings.json]
                        [--watch <seconds>] [--kill] [--state state.json]
Env:   COINGECKO_API_KEY / COINGECKO_PLAN=demo|pro (optional; public tier works)
Paper plans only — Sentinel never holds keys, signs, or moves funds.
Prices by CoinGecko. Not financial advice.`);
  process.exit(0);
}
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const readJson = (path, fallback) => path && existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : fallback;

const refs = readJson(opt("--refs"), { "nvidia-xstock": 128, "apple-xstock": 355 });
const holdings = readJson(opt("--holdings"), { "nvidia-xstock": 10, "apple-xstock": 5, "tesla-xstock": 3 });
const statePath = opt("--state") || ".sentinel-state.json";
let state = readJson(statePath, undefined);

async function tick() {
  const { market, source, live } = await fetchMarketOrFallback({
    apiKey: process.env.COINGECKO_API_KEY || "", plan: process.env.COINGECKO_PLAN || "demo" });
  const out = runTick({ market, refs, holdings, state,
    policy: { killSwitch: args.includes("--kill") }, dataAgeMs: live ? 0 : 11 * 60_000 });
  state = out.state;
  writeFileSync(statePath, JSON.stringify(state, null, 2));
  console.log(`\n🤖 AfterSignal Sentinel — tick #${out.summary.tick} · ${source}`);
  for (const d of out.decisions) {
    const prem = d.premiumPct === null ? "  n/a " : `${d.premiumPct >= 0 ? "+" : ""}${d.premiumPct}%`;
    console.log(`${d.symbol.padEnd(7)} $${String(d.price ?? "—").padStart(8)}  prem ${prem.padStart(7)}  ${d.action.padEnd(12)} ${d.reason}`);
    if (d.paperPlan) console.log(`        ↳ paper plan: ${d.paperPlan.side} ${d.paperPlan.qty} (~$${d.paperPlan.estUsd}) — human approval required, agent never signs`);
  }
  console.log(`log head ${out.summary.logHead} · entries ${out.summary.logLength} · chain ${verifyLog(state.log).ok ? "VALID" : "BROKEN"}`);
  console.log(`Solana Memo attestation (sign in your wallet, devnet):\n${memoPayload(out.summary, out.decisions)}`);
  console.log("Prices by CoinGecko. Not financial advice.");
}

await tick();
const watch = Number(opt("--watch"));
if (watch > 0) { console.log(`\nWatching every ${watch}s — Ctrl+C to stop.`); setInterval(tick, watch * 1000); }
