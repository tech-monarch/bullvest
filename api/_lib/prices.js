// Server-side price lookup. Trades are always priced here, never from the browser.
const CG = "https://api.coingecko.com/api/v3/simple/price";

async function priceUsd(assetId) {
  if (!/^[a-z0-9-]{1,64}$/.test(assetId)) throw Object.assign(new Error("Unknown asset"), { status: 400 });
  const r = await fetch(`${CG}?ids=${assetId}&vs_currencies=usd`, { headers: { Accept: "application/json" } });
  if (!r.ok) throw Object.assign(new Error("Price service unavailable"), { status: 503 });
  const j = await r.json();
  const p = j[assetId] && j[assetId].usd;
  if (typeof p !== "number" || !(p > 0)) throw Object.assign(new Error("Unknown asset"), { status: 400 });
  return p;
}
module.exports = { priceUsd };
