// Deposit addresses the admin has switched on. Shown on the crypto deposit page.
const { query } = require("./_lib/db");
const { route, send } = require("./_lib/http");

module.exports = route(["GET"], { auth: true }, async (req, res) => {
  const r = await query("SELECT id, asset_id, symbol, network, address, memo FROM wallets WHERE active ORDER BY symbol, network, id");
  send(res, 200, { wallets: r.rows });
});
