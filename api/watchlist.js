const { query } = require("./_lib/db");
const { route, send, fail, body } = require("./_lib/http");
const { notify } = require("./_lib/mail");

module.exports = route(["GET", "POST", "DELETE"], { auth: true }, async (req, res, userId) => {
  if (req.method === "GET") {
    const r = await query("SELECT asset_id FROM watchlist WHERE user_id = $1 ORDER BY added_at", [userId]);
    return send(res, 200, { ids: r.rows.map((x) => x.asset_id) });
  }
  const id = String(body(req).assetId || "").toLowerCase();
  if (!/^[a-z0-9-]{1,64}$/.test(id)) return fail(res, 400, "Invalid asset.");
  const added = req.method === "POST";
  const r = added
    ? await query("INSERT INTO watchlist (user_id, asset_id) VALUES ($1,$2) ON CONFLICT DO NOTHING", [userId, id])
    : await query("DELETE FROM watchlist WHERE user_id = $1 AND asset_id = $2", [userId, id]);
  if (r.rowCount) await notify(userId, "watchlist", "Your watchlist changed", added ? "An asset was added to your watchlist." : "An asset was removed from your watchlist.", [["Asset", id]]);
  send(res, 200, { ok: true });
});
