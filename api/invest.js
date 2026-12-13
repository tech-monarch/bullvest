/* Invest page, stored in the database and paid from the user's USD balance.
   GET  /api/invest                           -> { state: { cash, realized, hold, hist } }   (cash = USD balance)
   POST /api/invest { side, symbol, amount }  -> trades and returns { state, trade }
   buy: amount = USD to spend. sell: amount = units to sell.
   Prices come from assets/market.js at the moment the server handles the request, never from the browser.
   Every trade also lands in the normal transaction history (invest_buy / invest_sell). */
const { query, tx } = require("./_lib/db");
const { route, send, fail, body } = require("./_lib/http");
const { getSettings } = require("./_lib/settings");
const M = require("../assets/market.js");
const { notify, usd, qty } = require("./_lib/mail");

async function readState(c, userId) {
  const [a, bal, p, h] = await Promise.all([
    c.query("SELECT realized FROM sim_accounts WHERE user_id = $1", [userId]),
    c.query("SELECT amount FROM balances WHERE user_id = $1 AND asset_id = 'usd'", [userId]),
    c.query("SELECT symbol, qty, cost FROM sim_positions WHERE user_id = $1 AND qty > 0", [userId]),
    c.query("SELECT side, symbol, qty, price, total, created_at FROM sim_trades WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT 100", [userId])
  ]);
  const hold = {};
  p.rows.forEach((r) => { hold[r.symbol] = { qty: Number(r.qty), cost: Number(r.cost) }; });
  return {
    cash: Number(bal.rows[0]?.amount || 0), realized: Number(a.rows[0]?.realized || 0), hold,
    hist: h.rows.map((r) => ({ t: new Date(r.created_at).getTime(), side: r.side, sym: r.symbol, qty: Number(r.qty), px: Number(r.price), total: Number(r.total) }))
  };
}

module.exports = route(["GET", "POST"], { auth: true }, async (req, res, userId) => {
  if (req.method === "GET") return send(res, 200, { state: await readState({ query }, userId) });

  if (!(await getSettings()).investEnabled) return fail(res, 403, "Investing is paused right now. Please check back later.");
  const b = body(req), side = b.side, sym = String(b.symbol || "").toUpperCase(), v = Number(b.amount);
  const asset = Object.prototype.hasOwnProperty.call(M.BY, sym) ? M.BY[sym] : null;
  if (!["buy", "sell"].includes(side)) return fail(res, 400, "Choose buy or sell.");
  if (!asset) return fail(res, 400, "Unknown asset.");
  if (!Number.isFinite(v) || v <= 0 || v > 1e12) return fail(res, 400, "Enter an amount first.");
  const px = Number(M.price(asset, Date.now()).toFixed(8));
  const bad = (m) => Object.assign(new Error(m), { status: 400 });

  try {
    const out = await tx(async (c) => {
      // Lock the balance row first, the same order as every other money-moving route.
      await c.query("INSERT INTO balances (user_id, asset_id, symbol, amount) VALUES ($1,'usd','USD',0) ON CONFLICT DO NOTHING", [userId]);
      await c.query("INSERT INTO sim_accounts (user_id) VALUES ($1) ON CONFLICT DO NOTHING", [userId]);
      const cash = Number((await c.query("SELECT amount FROM balances WHERE user_id = $1 AND asset_id = 'usd' FOR UPDATE", [userId])).rows[0].amount);
      const pos = (await c.query("SELECT qty, cost FROM sim_positions WHERE user_id = $1 AND symbol = $2 FOR UPDATE", [userId, sym])).rows[0];
      let q, total;

      if (side === "buy") {
        if (v < 1) throw bad("The smallest buy is $1.");
        if (v > cash + 1e-9) throw bad("Not enough balance. You have $" + cash.toFixed(2) + ". Deposit funds first.");
        total = Math.min(v, cash); q = total / px;
        await c.query("UPDATE balances SET amount = GREATEST(amount - $2::numeric, 0) WHERE user_id = $1 AND asset_id = 'usd'", [userId, total.toFixed(2)]);
        await c.query("INSERT INTO sim_positions (user_id, symbol, qty, cost) VALUES ($1,$2,$3,$4) ON CONFLICT (user_id, symbol) DO UPDATE SET qty = sim_positions.qty + EXCLUDED.qty, cost = sim_positions.cost + EXCLUDED.cost", [userId, sym, q.toFixed(18), total.toFixed(2)]);
      } else {
        const held = pos ? Number(pos.qty) : 0;
        if (!held) throw bad("You don't own any " + sym + ".");
        if (v > held + 1e-12) throw bad("You only own " + held + " " + sym + ".");
        q = Math.min(v, held); total = Number((q * px).toFixed(2));
        const costOut = Number(pos.cost) * (q / held);
        await c.query("UPDATE balances SET amount = amount + $2::numeric WHERE user_id = $1 AND asset_id = 'usd'", [userId, total.toFixed(2)]);
        await c.query("UPDATE sim_accounts SET realized = realized + $2::numeric WHERE user_id = $1", [userId, (total - costOut).toFixed(8)]);
        if (held - q < 1e-9) await c.query("DELETE FROM sim_positions WHERE user_id = $1 AND symbol = $2", [userId, sym]);
        else await c.query("UPDATE sim_positions SET qty = qty - $3::numeric, cost = GREATEST(cost - $4::numeric, 0) WHERE user_id = $1 AND symbol = $2", [userId, sym, q.toFixed(18), costOut.toFixed(2)]);
      }
      await c.query("INSERT INTO sim_trades (user_id, side, symbol, qty, price, total) VALUES ($1,$2,$3,$4,$5,$6)", [userId, side, sym, q.toFixed(18), px.toFixed(8), total.toFixed(2)]);
      await c.query("INSERT INTO transactions (user_id, type, asset_id, symbol, amount, price_usd, total_usd, status, reference) VALUES ($1,$2,$3,$4,$5,$6,$7,'completed',$8)",
        [userId, side === "buy" ? "invest_buy" : "invest_sell", "sim-" + sym.toLowerCase(), sym, q.toFixed(18), px.toFixed(8), total.toFixed(2), "Simulated " + asset.name]);
      return { state: await readState(c, userId), trade: { side, sym, qty: q, px, total } };
    });
    const t = out.trade;
    await notify(userId, "invest", `Investment ${t.side === "buy" ? "purchase" : "sale"} completed`, `Your simulated ${t.side} of ${t.sym} is complete.`, [["Asset", t.sym], ["Units", qty(t.qty)], ["Price", usd(t.px)], ["Total", usd(t.total)]]);
    send(res, 201, out);
  } catch (e) {
    if (e.status) return fail(res, e.status, e.message);
    throw e;
  }
});
