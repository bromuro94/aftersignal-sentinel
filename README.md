# AfterSignal Sentinel — Autonomous xStock Premium Agent (Solana × CoinGecko)

**Long Tail: AI Agents with CoinGecko Data** (Superteam Earn) entry by **Ivan Ghisleni**.

Sentinel is an autonomous policy agent for tokenized stocks trading on Solana (Backed **xStocks**: NVDAx, AAPLx, TSLAx, MSFTx, GOOGLx, AMZNx, METAx, COINx). On every tick it pulls live CoinGecko market data, measures each token's **premium/discount vs the underlying share**, applies a transparent risk policy, **decides** (HOLD / WATCH / ALERT / PAPER_TRIM / PAPER_ADD), explains itself in plain language, and appends the decision to a **hash-chained log** whose head can be anchored on Solana. It never holds keys and never moves funds: paper plans require human approval and execution in the user's own wallet.

![Agent tick](screenshots/01-agent-tick.png)
![Decision log](screenshots/02-decision-log.png)
*(Preview renders of the live console — open `index.html` for the real thing.)*

## Why an agent, and how this differs from our Trading-track entry

Per the Long Tail rules — *"One project, one track. A team may enter several tracks with different projects and win once per track"* — this is a **different project** from AfterSignal Watch (Trading & Financial Markets track), not the same project entered twice:

| | AfterSignal Watch (Trading) | AfterSignal Sentinel (AI Agents) |
|---|---|---|
| Form | Human-facing dashboard + inheritance heartbeat | Autonomous agent: CLI loop + agent console |
| Core loop | Human reads prices, sets alerts, signs heartbeat | Agent ticks on its own, decides under policy, logs, attests |
| Output | Premium table, portfolio value, countdown | Decisions with reasons, capped paper plans, hash-chained log |
| Guardrails | Alert threshold | Kill switch, stale-data refusal, thin-liquidity block, cooldown dedup, action caps |
| Solana use | Memo heartbeat (beneficiary/deadline) | Memo attestation of the decision-log head |

Shared, declared reuse: the verified CoinGecko xStock IDs and the Memo-program pattern. Everything else — agent core, policy engine, decision log, CLI, console, tests — was built new for this track during the 1–15 Dec 2026 window.

## How the agent works

```
CoinGecko /coins/markets ─▶ premium engine (vs NYSE-close reference)
                         ─▶ policy: bands ±2% watch / ±4% alert, ±6% 24h move,
                            min $250k volume, 25% paper-action cap, 30-min cooldown,
                            stale-data refusal (>10 min), kill switch
                         ─▶ decision + plain-language reason (+ paper plan)
                         ─▶ hash-chained decision log (tamper-evident, verifyLog)
                         ─▶ Solana Memo attestation payload (user signs, devnet)
```

Deterministic policy by design: every decision is reproducible from the logged inputs — no opaque model, no fabricated results. An LLM narrator can be layered on later; the safety-critical path stays auditable code.

Verified live ticks (2026-12-10, public CoinGecko tier): earlier NVDAx $125.60 premium −1.88% → HOLD; AAPLx premium −3.54% → WATCH; COINx 24h −6.84% → ALERT. Re-verified 21:53 UTC same day: NVDAx $125.62, premium −1.86%, 24h −6.92% → ALERT; AAPLx $342.54, premium −3.51% → WATCH; COINx 24h −7.74% → ALERT; 5× HOLD; log head `8bec208aa2ed61c3`, chain VALID.

## How CoinGecko API is used

- Endpoint: `GET /coins/markets?vs_currency=usd&ids=…&price_change_percentage=24h` on `api.coingecko.com` (public/demo) or `pro-api.coingecko.com` (Analyst key, `x-cg-pro-api-key` header). See `.env.example`; **no key is committed**.
- Coin IDs verified live 2026-12-10: `nvidia-xstock`, `apple-xstock`, `tesla-xstock`, `microsoft-xstock`, `alphabet-xstock`, `amazon-xstock`, `meta-xstock`, `coinbase-xstock`. NVDAx Solana mint: `Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh`.
- Data drives every decision: price, 24h change and volume feed the premium engine and all policy bands. Attribution ("Prices by CoinGecko") is shown in the console and CLI output.
- If the API is unreachable, the agent falls back to a clearly-labelled 2026-12-10 snapshot and treats it as stale — so it refuses paper actions instead of acting on old numbers.
- Long Tail builders: claim the free Analyst key by 12 Dec 23:59 UTC via the Superteam Earn listing; set `COINGECKO_API_KEY` + `COINGECKO_PLAN=pro` locally.

## How Solana is used

- The assets monitored are Solana tokenized stocks (xStocks); NVDAx mint above.
- **Decision attestation = real Solana transaction**: the console prepares a Memo-program instruction (`MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`) carrying `{app, type:"agent-decision-attestation", tick, logHead, notable, counts}`, signed by the user's Phantom wallet on devnet and linked to Solana Explorer. This makes the agent's track record publicly timestamped and impossible to quietly rewrite.
- Honest scope: Sentinel is non-custodial. It proposes paper plans; only a human can execute, in their own wallet. No funds move through this code.

## Run it

```bash
npm test                    # 12 tests, zero dependencies, Node >= 18
npm run agent               # one autonomous tick (live CoinGecko)
npm run watch               # loop every 120s, persistent state + cooldown memory
npm run serve               # web console at http://localhost:8766
node src/cli.mjs --kill     # kill switch: observe only
```

Optional inputs: `--refs refs.json` (`{"nvidia-xstock": 128}` = underlying NYSE closes), `--holdings holdings.json` (`{"nvidia-xstock": 10}`) — see `examples/`. `node src/cli.mjs --help` for all flags. Demo video: `demo/aftersignal-sentinel-demo.mp4` (synthetic TTS + generated music, no human voice). MIT licensed.

## Architecture

```
src/agent.mjs      pure agent core: policy, decisions, hash-chained log, memo payload
src/coingecko.mjs  CoinGecko client + labelled fallback
src/cli.mjs        autonomous CLI loop with persistent agent memory
index.html         agent console (same core, Phantom attestation signing)
test/              12 node:test cases (bands, caps, cooldown, tamper-evidence…)
docs/              rules check, submission texts, video script
```

## Risks made visible (by design)
Tokenized stocks can trade away from the underlying (premium/discount), liquidity varies, issuer/custody risk exists. Sentinel surfaces exactly that — and refuses to act on stale or thin data. Not financial advice.
