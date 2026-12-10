import { test } from "node:test";
import assert from "node:assert/strict";
import { runTick, premiumPct, memoPayload, verifyLog, FALLBACK_SNAPSHOT } from "../src/agent.mjs";

const NOW = Date.parse("2026-12-10T22:00:00Z");
const market = (over = {}) => structuredClone({ ...FALLBACK_SNAPSHOT, ...over });
const bySymbol = (r, s) => r.decisions.find(d => d.symbol === s);

test("premiumPct math and guards", () => {
  assert.equal(premiumPct(110, 100), 10);
  assert.equal(premiumPct(90, 100), -10);
  assert.equal(premiumPct(100, 0), null);
  assert.equal(premiumPct(NaN, 100), null);
});

test("calm market, no refs -> HOLD with honest unknown-premium reason", () => {
  const r = runTick({ market: market(), now: NOW });
  assert.equal(bySymbol(r, "AAPLx").action, "HOLD");
  assert.match(bySymbol(r, "AAPLx").reason, /premium unknown/);
});

test("rich premium + holding -> PAPER_TRIM capped, human approval required", () => {
  const r = runTick({ market: market(), refs: { "nvidia-xstock": 120 },
    holdings: { "nvidia-xstock": 10 }, now: NOW }); // 133.15 vs 120 = +10.96%
  const d = bySymbol(r, "NVDAx");
  assert.equal(d.action, "PAPER_TRIM");
  assert.equal(d.paperPlan.side, "sell");
  assert.ok(d.paperPlan.qty <= 2.5, "capped at 25% of position");
  assert.equal(d.paperPlan.requiresHumanApproval, true);
});

test("deep discount + holding -> PAPER_ADD", () => {
  const r = runTick({ market: market(), refs: { "apple-xstock": 400 },
    holdings: { "apple-xstock": 5 }, now: NOW }); // 348.89 vs 400 = -12.8%
  assert.equal(bySymbol(r, "AAPLx").action, "PAPER_ADD");
});

test("alert band without holding -> ALERT, no paper plan", () => {
  const r = runTick({ market: market(), refs: { "tesla-xstock": 320 }, now: NOW });
  const d = bySymbol(r, "TSLAx"); // +9.5% premium, qty 0
  assert.equal(d.action, "ALERT");
  assert.equal(d.paperPlan, undefined);
});

test("thin liquidity blocks paper action even at extreme premium", () => {
  const m = market({ "microsoft-xstock": { price: 455.53, change24h: 0, volume: 1000 } });
  const r = runTick({ market: m, refs: { "microsoft-xstock": 400 },
    holdings: { "microsoft-xstock": 4 }, now: NOW });
  assert.notEqual(bySymbol(r, "MSFTx").action, "PAPER_TRIM");
  assert.match(bySymbol(r, "MSFTx").reason, /thin liquidity/);
});

test("stale data -> agent refuses to act", () => {
  const r = runTick({ market: market(), refs: { "nvidia-xstock": 100 },
    holdings: { "nvidia-xstock": 10 }, now: NOW, dataAgeMs: 11 * 60_000 });
  assert.equal(bySymbol(r, "NVDAx").action, "STALE_DATA");
});

test("kill switch -> observe only", () => {
  const r = runTick({ market: market(), refs: { "nvidia-xstock": 100 },
    holdings: { "nvidia-xstock": 10 }, now: NOW, policy: { killSwitch: true } });
  assert.ok(r.decisions.every(d => d.action === "OBSERVE_ONLY" || d.action === "NO_DATA"));
});

test("cooldown suppresses repeat alerts, then releases", () => {
  const input = { market: market(), refs: { "tesla-xstock": 320 } };
  const r1 = runTick({ ...input, now: NOW });
  const r2 = runTick({ ...input, now: NOW + 60_000, state: r1.state });
  assert.equal(bySymbol(r2, "TSLAx").suppressed, true);
  const r3 = runTick({ ...input, now: NOW + 31 * 60_000, state: r2.state });
  assert.equal(bySymbol(r3, "TSLAx").suppressed, undefined);
});

test("decision log is hash-chained and tamper-evident", () => {
  const r1 = runTick({ market: market(), now: NOW });
  const r2 = runTick({ market: market(), now: NOW + 1000, state: r1.state });
  assert.equal(verifyLog(r2.state.log).ok, true);
  const tampered = structuredClone(r2.state.log);
  tampered[3].action = "PAPER_TRIM";
  assert.equal(verifyLog(tampered).ok, false);
});

test("missing asset -> NO_DATA, never a fabricated price", () => {
  const m = market(); delete m["meta-xstock"];
  const r = runTick({ market: m, now: NOW });
  assert.equal(bySymbol(r, "METAx").action, "NO_DATA");
});

test("memo payload carries log head and notable actions, stays compact", () => {
  const r = runTick({ market: market(), refs: { "nvidia-xstock": 120 },
    holdings: { "nvidia-xstock": 10 }, now: NOW });
  const memo = memoPayload(r.summary, r.decisions);
  const parsed = JSON.parse(memo);
  assert.equal(parsed.app, "AfterSignalSentinel");
  assert.equal(parsed.logHead, r.summary.logHead);
  assert.ok(parsed.notable.includes("NVDAx:PAPER_TRIM"));
  assert.ok(memo.length < 566, "fits a Solana Memo instruction");
});
