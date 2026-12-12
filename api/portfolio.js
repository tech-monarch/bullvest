const { query } = require("./_lib/db");
const { route, send } = require("./_lib/http");

module.exports = route(["GET"], { auth: true }, async (req, res, userId) => {
  const r = await query("SELECT asset_id, symbol, amount FROM balances WHERE user_id = $1 AND amount > 0 ORDER BY symbol", [userId]);
  send(res, 200, { balances: r.rows.map((x) => ({ id: x.asset_id, symbol: x.symbol, amount: x.amount })) });
});
