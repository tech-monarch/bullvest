/* Admin API. ONE function on purpose: Vercel's free plan limits how many serverless functions a project can have.
   GET  /api/admin?r=<route>&...      reads
   POST /api/admin  { r: "<route>", ... }   writes (JSON only)
   Every request is checked against the database, so removing someone's admin role or suspending them applies at once. */
const { query, tx } = require("./_lib/db");
const { route, send, fail, body } = require("./_lib/http");
const { priceUsd } = require("./_lib/prices");
const { getSettings, parsePatch } = require("./_lib/settings");
const { validAddress, text, isAssetId } = require("./_lib/validate");
const { notifyAdminAction } = require("./_lib/mail");

const PER = 20;
const bad = (status, message) => Object.assign(new Error(message), { status });
const num = (v) => Number(v);
// Looser than text(): keeps %, $, !, ? and similar that product names and specs need. Still drops tags and control characters.
const free = (v, max) => String(v == null ? "" : v).replace(/[<>\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const esc = (q) => String(q || "").trim().slice(0, 80).replace(/[\\%_]/g, (m) => "\\" + m);
const page = (b) => Math.max(0, Math.floor(num(b.page)) || 0);
const TX_COLS = "t.id, t.user_id, t.type, t.asset_id, t.symbol, t.amount, t.price_usd, t.total_usd, t.status, t.method, t.reference, t.created_at, t.reviewed_at, t.review_note, u.email AS user_email, u.name AS user_name";

async function audit(c, adminId, action, targetType, targetId, detail) {
  await c.query("INSERT INTO audit_log (admin_id, action, target_type, target_id, detail) VALUES ($1,$2,$3,$4,$5)", [adminId, action, targetType, targetId == null ? null : String(targetId), detail ? String(detail).slice(0, 500) : null]);
}

const GET = {
  async overview() {
    const [users, pending, volume, daily, holdings, queue, signups, log] = await Promise.all([
      query("SELECT count(*)::int AS total, count(*) FILTER (WHERE created_at > now() - interval '7 days')::int AS new7, count(*) FILTER (WHERE status = 'suspended')::int AS suspended FROM users"),
      query("SELECT type, count(*)::int AS n, COALESCE(sum(total_usd),0) AS usd FROM transactions WHERE status = 'pending' AND type IN ('deposit','withdraw') GROUP BY type"),
      query("SELECT type, COALESCE(sum(total_usd),0) AS usd FROM transactions WHERE status = 'completed' AND created_at > now() - interval '30 days' GROUP BY type"),
      query("SELECT to_char(date_trunc('day', created_at), 'YYYY-MM-DD') AS day, type, COALESCE(sum(total_usd),0) AS usd FROM transactions WHERE status = 'completed' AND type IN ('deposit','withdraw') AND created_at > now() - interval '14 days' GROUP BY 1, 2 ORDER BY 1"),
      query("SELECT asset_id, symbol, sum(amount) AS amount, count(*)::int AS holders FROM balances WHERE amount > 0 GROUP BY asset_id, symbol ORDER BY symbol"),
      query("SELECT " + TX_COLS + " FROM transactions t JOIN users u ON u.id = t.user_id WHERE t.status = 'pending' AND t.type IN ('deposit','withdraw') ORDER BY t.created_at ASC LIMIT 8"),
      query("SELECT id, name, email, status, created_at FROM users ORDER BY created_at DESC LIMIT 5"),
      query("SELECT a.id, a.action, a.target_type, a.target_id, a.detail, a.created_at, u.email AS admin_email FROM audit_log a LEFT JOIN users u ON u.id = a.admin_id ORDER BY a.id DESC LIMIT 6")
    ]);
    const by = (rows, t) => rows.find((x) => x.type === t) || {};
    const vol = (t) => num(by(volume.rows, t).usd) || 0;
    const days = {};
    daily.rows.forEach((x) => { const d = days[x.day] || (days[x.day] = { day: x.day, deposits: 0, withdrawals: 0 }); d[x.type === "deposit" ? "deposits" : "withdrawals"] = num(x.usd); });
    return {
      stats: {
        users: users.rows[0].total, newUsers7d: users.rows[0].new7, suspended: users.rows[0].suspended,
        pendingDeposits: { n: by(pending.rows, "deposit").n || 0, usd: num(by(pending.rows, "deposit").usd) || 0 },
        pendingWithdrawals: { n: by(pending.rows, "withdraw").n || 0, usd: num(by(pending.rows, "withdraw").usd) || 0 },
        volume30d: { deposits: vol("deposit"), withdrawals: vol("withdraw"), trades: vol("buy") + vol("sell") }
      },
      daily: Object.keys(days).sort().map((k) => days[k]),
      holdings: holdings.rows, pending: queue.rows, signups: signups.rows, audit: log.rows
    };
  },

  async users(b) {
    const where = [], p = [];
    if (b.q) { p.push("%" + esc(b.q) + "%"); where.push(`(u.email ILIKE $${p.length} OR u.name ILIKE $${p.length})`); }
    if (["active", "suspended"].includes(b.status)) { p.push(b.status); where.push(`u.status = $${p.length}`); }
    if (["user", "admin"].includes(b.role)) { p.push(b.role); where.push(`u.role = $${p.length}`); }
    const W = where.length ? "WHERE " + where.join(" AND ") : "";
    const total = (await query(`SELECT count(*)::int AS n FROM users u ${W}`, p)).rows[0].n;
    p.push(PER, page(b) * PER);
    const r = await query(
      `SELECT u.id, u.name, u.email, u.role, u.status, u.created_at,
              COALESCE((SELECT amount FROM balances WHERE user_id = u.id AND asset_id = 'usd'), 0) AS usd,
              (SELECT count(*)::int FROM transactions WHERE user_id = u.id) AS tx_count
         FROM users u ${W} ORDER BY u.created_at DESC LIMIT $${p.length - 1} OFFSET $${p.length}`, p);
    return { users: r.rows, total, page: page(b), per: PER };
  },

  async user(b) {
    const id = String(b.id || "");
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw bad(400, "Invalid user.");
    const u = (await query("SELECT id, name, email, role, status, created_at FROM users WHERE id = $1", [id])).rows[0];
    if (!u) throw bad(404, "User not found.");
    const [bal, txs, log] = await Promise.all([
      query("SELECT asset_id, symbol, amount FROM balances WHERE user_id = $1 AND amount > 0 ORDER BY symbol", [id]),
      query("SELECT " + TX_COLS + " FROM transactions t JOIN users u ON u.id = t.user_id WHERE t.user_id = $1 ORDER BY t.created_at DESC, t.id DESC LIMIT 100", [id]),
      query("SELECT a.id, a.action, a.target_type, a.target_id, a.detail, a.created_at, x.email AS admin_email FROM audit_log a LEFT JOIN users x ON x.id = a.admin_id WHERE a.target_type = 'user' AND a.target_id = $1 ORDER BY a.id DESC LIMIT 20", [id])
    ]);
    return { user: u, balances: bal.rows, transactions: txs.rows, audit: log.rows };
  },

  async transactions(b) {
    const where = [], p = [];
    if (["buy", "sell", "deposit", "withdraw", "adjustment", "purchase", "invest_buy", "invest_sell"].includes(b.type)) { p.push(b.type); where.push(`t.type = $${p.length}`); }
    if (["pending", "completed", "rejected"].includes(b.status)) { p.push(b.status); where.push(`t.status = $${p.length}`); }
    if (b.userId && /^[0-9a-f-]{36}$/i.test(b.userId)) { p.push(b.userId); where.push(`t.user_id = $${p.length}`); }
    if (b.q) { p.push("%" + esc(b.q) + "%"); where.push(`(u.email ILIKE $${p.length} OR u.name ILIKE $${p.length} OR t.symbol ILIKE $${p.length} OR t.reference ILIKE $${p.length})`); }
    const W = where.length ? "WHERE " + where.join(" AND ") : "";
    const dir = b.order === "oldest" ? "ASC" : "DESC"; // fixed keyword, never taken from the request
    const total = (await query(`SELECT count(*)::int AS n FROM transactions t JOIN users u ON u.id = t.user_id ${W}`, p)).rows[0].n;
    p.push(PER, page(b) * PER);
    const r = await query(`SELECT ${TX_COLS} FROM transactions t JOIN users u ON u.id = t.user_id ${W} ORDER BY t.created_at ${dir}, t.id ${dir} LIMIT $${p.length - 1} OFFSET $${p.length}`, p);
    return { transactions: r.rows, total, page: page(b), per: PER };
  },

  async wallets() {
    return { wallets: (await query("SELECT id, asset_id, symbol, network, address, memo, label, active, created_at, updated_at FROM wallets ORDER BY symbol, network, id")).rows };
  },

  async bots() {
    const r = await query("SELECT b.id, b.name, b.description, b.price_usd, b.specs, b.delivery, b.active, b.created_at, b.updated_at, COALESCE(p.n,0)::int AS sales, COALESCE(p.usd,0) AS revenue FROM bots b LEFT JOIN (SELECT bot_id, count(*) AS n, sum(price_usd) AS usd FROM bot_purchases GROUP BY bot_id) p ON p.bot_id = b.id ORDER BY b.active DESC, b.id DESC");
    return { bots: r.rows };
  },

  async settings() { return { settings: await getSettings() }; },

  async audit(b) {
    const total = (await query("SELECT count(*)::int AS n FROM audit_log")).rows[0].n;
    const r = await query("SELECT a.id, a.action, a.target_type, a.target_id, a.detail, a.created_at, u.email AS admin_email FROM audit_log a LEFT JOIN users u ON u.id = a.admin_id ORDER BY a.id DESC LIMIT $1 OFFSET $2", [PER, page(b) * PER]);
    return { entries: r.rows, total, page: page(b), per: PER };
  }
};

const POST = {
  /* Approve or reject a pending deposit or withdrawal. */
  async "tx.review"(b, { adminId }) {
    const id = Math.floor(num(b.id)), decision = b.decision, note = text(b.note, 200);
    if (!(id > 0)) throw bad(400, "Invalid transaction.");
    if (!["approve", "reject"].includes(decision)) throw bad(400, "Choose approve or reject.");
    if (decision === "reject" && note.length < 3) throw bad(400, "Add a short reason so the decision is on record.");
    return tx(async (c) => {
      const t = (await c.query("SELECT * FROM transactions WHERE id = $1 AND type IN ('deposit','withdraw') FOR UPDATE", [id])).rows[0];
      if (!t) throw bad(404, "Transaction not found.");
      if (t.status !== "pending") throw bad(409, `This request was already ${t.status}.`);
      await c.query("SELECT 1 FROM balances WHERE user_id = $1 FOR UPDATE", [t.user_id]);
      let credited = num(t.total_usd), status = decision === "approve" ? "completed" : "rejected";

      if (t.type === "deposit" && decision === "approve") {
        // The admin can credit a different amount than requested (for example when less arrived than the user claimed).
        if (b.creditUsd !== undefined && b.creditUsd !== null && b.creditUsd !== "") {
          credited = num(b.creditUsd);
          if (!Number.isFinite(credited) || credited <= 0 || credited > 1e9) throw bad(400, "Enter a valid amount to credit.");
          if (!note) throw bad(400, "Add a note explaining why a different amount was credited.");
        }
        await c.query("INSERT INTO balances (user_id, asset_id, symbol, amount) VALUES ($1,'usd','USD',$2) ON CONFLICT (user_id, asset_id) DO UPDATE SET amount = balances.amount + EXCLUDED.amount", [t.user_id, credited.toFixed(2)]);
        await c.query("UPDATE transactions SET total_usd = $2, amount = CASE WHEN asset_id = 'usd' THEN $2::numeric ELSE amount END WHERE id = $1", [id, credited.toFixed(2)]);
      }
      if (t.type === "withdraw" && decision === "reject") {
        // The amount was held when the request was made. Give it back.
        await c.query("INSERT INTO balances (user_id, asset_id, symbol, amount) VALUES ($1,$2,$3,$4) ON CONFLICT (user_id, asset_id) DO UPDATE SET amount = balances.amount + EXCLUDED.amount", [t.user_id, t.asset_id, t.symbol, t.amount]);
      }
      await c.query("UPDATE transactions SET status = $2, reviewed_by = $3, reviewed_at = now(), review_note = $4 WHERE id = $1", [id, status, adminId, note || null]);
      await audit(c, adminId, `${t.type}.${decision}`, "transaction", id, `${t.symbol} ${t.type} of $${credited.toFixed(2)} for user ${t.user_id}${note ? " - " + note : ""}`);
      const row = (await c.query("SELECT " + TX_COLS + " FROM transactions t JOIN users u ON u.id = t.user_id WHERE t.id = $1", [id])).rows[0];
      return { ok: true, transaction: row };
    });
  },

  async "user.status"(b, { adminId }) {
    const id = String(b.id || ""), status = b.status, note = text(b.note, 200);
    if (!["active", "suspended"].includes(status)) throw bad(400, "Invalid status.");
    if (id === adminId) throw bad(400, "You cannot change your own account status.");
    return tx(async (c) => {
      const u = (await c.query("SELECT id, role, email FROM users WHERE id = $1 FOR UPDATE", [id])).rows[0];
      if (!u) throw bad(404, "User not found.");
      if (status === "suspended" && u.role === "admin") throw bad(400, "Remove admin access before suspending this account.");
      await c.query("UPDATE users SET status = $2 WHERE id = $1", [id, status]);
      await audit(c, adminId, status === "suspended" ? "user.suspend" : "user.activate", "user", id, `${u.email}${note ? " - " + note : ""}`);
      return { ok: true };
    });
  },

  async "user.role"(b, { adminId }) {
    const id = String(b.id || ""), role = b.role;
    if (!["user", "admin"].includes(role)) throw bad(400, "Invalid role.");
    if (id === adminId) throw bad(400, "You cannot change your own role.");
    return tx(async (c) => {
      const u = (await c.query("SELECT id, email, status FROM users WHERE id = $1 FOR UPDATE", [id])).rows[0];
      if (!u) throw bad(404, "User not found.");
      if (role === "admin" && u.status === "suspended") throw bad(400, "Activate this account before making it an admin.");
      await c.query("UPDATE users SET role = $2 WHERE id = $1", [id, role]);
      await audit(c, adminId, role === "admin" ? "user.promote" : "user.demote", "user", id, u.email);
      return { ok: true };
    });
  },

  /* Manual credit or debit of a user's balance. Always leaves an 'adjustment' row the user can see. */
  async "user.adjust"(b, { adminId }) {
    const id = String(b.id || ""), assetId = String(b.assetId || "").toLowerCase(), direction = b.direction, value = num(b.value), note = text(b.note, 200);
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw bad(400, "Invalid user.");
    if (!["credit", "debit"].includes(direction)) throw bad(400, "Choose credit or debit.");
    if (!Number.isFinite(value) || value <= 0 || value > 1e9) throw bad(400, "Enter a valid amount.");
    if (!isAssetId(assetId)) throw bad(400, "Choose an asset.");
    if (note.length < 3) throw bad(400, "A note is required for balance adjustments.");
    const isUsd = assetId === "usd";
    const symbol = isUsd ? "USD" : String(b.symbol || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
    if (!symbol) throw bad(400, "Choose an asset.");
    const price = isUsd ? 1 : await priceUsd(assetId);
    const total = value * price, sign = direction === "credit" ? 1 : -1;
    return tx(async (c) => {
      if (!(await c.query("SELECT 1 FROM users WHERE id = $1", [id])).rows[0]) throw bad(404, "User not found.");
      await c.query("INSERT INTO balances (user_id, asset_id, symbol, amount) VALUES ($1,'usd','USD',0) ON CONFLICT DO NOTHING", [id]);
      await c.query("SELECT 1 FROM balances WHERE user_id = $1 FOR UPDATE", [id]);
      if (direction === "debit") {
        const held = num((await c.query("SELECT amount FROM balances WHERE user_id = $1 AND asset_id = $2", [id, assetId])).rows[0]?.amount || 0);
        if (held < value) throw bad(400, `This user only has ${held} ${symbol}.`);
        await c.query("UPDATE balances SET amount = GREATEST(amount - $3::numeric, 0) WHERE user_id = $1 AND asset_id = $2", [id, assetId, value]);
      } else {
        await c.query("INSERT INTO balances (user_id, asset_id, symbol, amount) VALUES ($1,$2,$3,$4) ON CONFLICT (user_id, asset_id) DO UPDATE SET amount = balances.amount + EXCLUDED.amount", [id, assetId, symbol, value]);
      }
      const row = (await c.query("INSERT INTO transactions (user_id, type, asset_id, symbol, amount, price_usd, total_usd, status, reference, reviewed_by, reviewed_at, review_note) VALUES ($1,'adjustment',$2,$3,$4,$5,$6,'completed',$7,$8,now(),$7) RETURNING id", [id, assetId, symbol, sign * value, price, (sign * total).toFixed(2), note, adminId])).rows[0];
      await audit(c, adminId, "balance." + direction, "user", id, `${value} ${symbol} (about $${total.toFixed(2)}) - ${note}`);
      return { ok: true, id: row.id };
    });
  },

  async "wallet.save"(b, { adminId }) {
    const id = b.id ? Math.floor(num(b.id)) : 0, assetId = String(b.assetId || "").toLowerCase();
    const symbol = String(b.symbol || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
    const network = text(b.network, 40), address = String(b.address || "").trim(), memo = text(b.memo, 64), label = text(b.label, 60);
    if (!isAssetId(assetId) || assetId === "usd" || !symbol) throw bad(400, "Choose an asset.");
    if (!validAddress(assetId, address)) throw bad(400, "That address does not look valid for this asset.");
    const active = b.active === false || b.active === "false" ? false : true;
    try {
      if (id) {
        const r = await query("UPDATE wallets SET asset_id=$2, symbol=$3, network=$4, address=$5, memo=$6, label=$7, active=$8, updated_at=now() WHERE id=$1 RETURNING id", [id, assetId, symbol, network, address, memo, label, active]);
        if (!r.rows[0]) throw bad(404, "Address not found.");
        await audit({ query }, adminId, "wallet.update", "wallet", id, `${symbol} ${network} ${address}`);
        return { ok: true, id };
      }
      const r = await query("INSERT INTO wallets (asset_id, symbol, network, address, memo, label, active) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id", [assetId, symbol, network, address, memo, label, active]);
      await audit({ query }, adminId, "wallet.add", "wallet", r.rows[0].id, `${symbol} ${network} ${address}`);
      return { ok: true, id: r.rows[0].id };
    } catch (e) {
      if (e.code === "23505") throw bad(409, "That address is already listed for this asset and network.");
      throw e;
    }
  },

  async "wallet.toggle"(b, { adminId }) {
    const id = Math.floor(num(b.id)), active = b.active === true || b.active === "true";
    const r = await query("UPDATE wallets SET active = $2, updated_at = now() WHERE id = $1 RETURNING symbol, network, address", [id, active]);
    if (!r.rows[0]) throw bad(404, "Address not found.");
    await audit({ query }, adminId, active ? "wallet.enable" : "wallet.disable", "wallet", id, `${r.rows[0].symbol} ${r.rows[0].network} ${r.rows[0].address}`);
    return { ok: true };
  },

  async "wallet.delete"(b, { adminId }) {
    const id = Math.floor(num(b.id));
    const r = await query("DELETE FROM wallets WHERE id = $1 RETURNING symbol, network, address", [id]);
    if (!r.rows[0]) throw bad(404, "Address not found.");
    await audit({ query }, adminId, "wallet.delete", "wallet", id, `${r.rows[0].symbol} ${r.rows[0].network} ${r.rows[0].address}`);
    return { ok: true };
  },

  /* Trading bot store. Specs are free-form label/value rows the admin types in. */
  async "bot.save"(b, { adminId }) {
    const id = b.id ? Math.floor(num(b.id)) : 0;
    const name = free(b.name, 80), description = free(b.description, 400), delivery = String(b.delivery || "").replace(/[<>\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim().slice(0, 1000);
    const price = num(b.priceUsd);
    if (name.length < 2) throw bad(400, "Give the bot a name.");
    if (!Number.isFinite(price) || price < 0 || price > 1e7) throw bad(400, "Enter a valid price in USD (0 or more).");
    const specs = (Array.isArray(b.specs) ? b.specs : []).slice(0, 12).map((x) => ({ label: free(x && x.label, 40), value: free(x && x.value, 80) })).filter((x) => x.label && x.value);
    const active = b.active === false || b.active === "false" ? false : true;
    if (id) {
      const r = await query("UPDATE bots SET name=$2, description=$3, price_usd=$4, specs=$5::jsonb, delivery=$6, active=$7, updated_at=now() WHERE id=$1 RETURNING id", [id, name, description, price.toFixed(2), JSON.stringify(specs), delivery, active]);
      if (!r.rows[0]) throw bad(404, "Bot not found.");
      await audit({ query }, adminId, "bot.update", "bot", id, `${name} at $${price.toFixed(2)}${active ? "" : " (hidden)"}`);
      return { ok: true, id };
    }
    const r = await query("INSERT INTO bots (name, description, price_usd, specs, delivery, active) VALUES ($1,$2,$3,$4::jsonb,$5,$6) RETURNING id", [name, description, price.toFixed(2), JSON.stringify(specs), delivery, active]);
    await audit({ query }, adminId, "bot.add", "bot", r.rows[0].id, `${name} at $${price.toFixed(2)}`);
    return { ok: true, id: r.rows[0].id };
  },

  async "bot.toggle"(b, { adminId }) {
    const id = Math.floor(num(b.id)), active = b.active === true || b.active === "true";
    const r = await query("UPDATE bots SET active = $2, updated_at = now() WHERE id = $1 RETURNING name", [id, active]);
    if (!r.rows[0]) throw bad(404, "Bot not found.");
    await audit({ query }, adminId, active ? "bot.show" : "bot.hide", "bot", id, r.rows[0].name);
    return { ok: true };
  },

  async "bot.delete"(b, { adminId }) {
    const id = Math.floor(num(b.id));
    const sold = (await query("SELECT count(*)::int AS n FROM bot_purchases WHERE bot_id = $1", [id])).rows[0].n;
    if (sold > 0) throw bad(409, "This bot has been bought, so it cannot be deleted. Hide it instead and buyers keep access.");
    const r = await query("DELETE FROM bots WHERE id = $1 RETURNING name", [id]);
    if (!r.rows[0]) throw bad(404, "Bot not found.");
    await audit({ query }, adminId, "bot.delete", "bot", id, r.rows[0].name);
    return { ok: true };
  },

  async "settings.save"(b, { adminId }) {
    const p = parsePatch(b.settings || {});
    if (p.error) throw bad(400, p.error);
    if (!p.rows.length) throw bad(400, "Nothing to save.");
    return tx(async (c) => {
      for (const [k, v] of p.rows) await c.query("INSERT INTO settings (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()", [k, v]);
      await audit(c, adminId, "settings.update", "settings", null, p.rows.map((r) => r[0] + "=" + r[1]).join(", "));
      return { ok: true, settings: await getSettings(c) };
    });
  }
};

module.exports = route(["GET", "POST"], { auth: true, admin: true }, async (req, res, userId) => {
  const b = req.method === "GET" ? (req.query || {}) : body(req);
  const name = String(b.r || "");
  const fn = (req.method === "GET" ? GET : POST)[name];
  if (!fn || !Object.prototype.hasOwnProperty.call(req.method === "GET" ? GET : POST, name)) return fail(res, 404, "Unknown admin route.");
  try {
    const result = await fn(b, { adminId: userId, req });
    if (req.method === "POST") await notifyAdminAction(name, b, result);
    send(res, 200, result);
  } catch (e) {
    if (e.status) return fail(res, e.status, e.message);
    throw e;
  }
});
