// CoinGecko client (browser + Node 18+). No key required for the public tier;
// an Analyst key (Long Tail claim) raises limits via the pro host.
import { ASSETS, FALLBACK_SNAPSHOT } from "./agent.mjs";

export async function fetchMarket({ apiKey = "", plan = "demo", fetchImpl = fetch } = {}) {
  const base = plan === "pro" ? "https://pro-api.coingecko.com/api/v3" : "https://api.coingecko.com/api/v3";
  const ids = ASSETS.map(a => a.id).join(",");
  const headers = {};
  if (apiKey) headers[plan === "pro" ? "x-cg-pro-api-key" : "x-cg-demo-api-key"] = apiKey;
  const res = await fetchImpl(`${base}/coins/markets?vs_currency=usd&ids=${ids}&sparkline=false&price_change_percentage=24h`, { headers });
  if (!res.ok) throw new Error(`CoinGecko HTTP ${res.status}`);
  const rows = await res.json();
  const market = {};
  for (const r of rows) market[r.id] = { price: r.current_price, change24h: r.price_change_percentage_24h, volume: r.total_volume };
  if (!Object.keys(market).length) throw new Error("CoinGecko returned no rows");
  return { market, source: apiKey ? `CoinGecko API (${plan} key)` : "CoinGecko API (public)", live: true };
}

/** Live market, or the clearly-labelled 2026-12-10 snapshot if unreachable. */
export async function fetchMarketOrFallback(opts = {}) {
  try { return await fetchMarket(opts); }
  catch (e) {
    return { market: structuredClone(FALLBACK_SNAPSHOT), live: false,
      source: `Fallback snapshot 2026-12-10 (API unreachable: ${e.message}) — NOT live` };
  }
}
