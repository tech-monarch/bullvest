/* Trading bot store (user side).
   GET  /api/bots              -> { bots: active catalogue, owned: bots this user bought (with delivery info) }
   POST /api/bots { botId }    -> pays for a bot from the user's USD balance.
   The price always comes from the database, never from the browser. */
const { query, tx } = require("./_lib/db");
const { route, send, fail, body } = require("./_lib/http");
const { notify, usd } = require("./_lib/mail");

const PUBLIC = "id, name, description, price_usd, specs";

module.exports = route(["GET", "POST"], { auth: true }, async (req, res, userId) => {
  if (req.method === "GET") {
    const [bots, owned] = await Promise.all([
      query("SELECT " + PUBLIC + " FROM bots WHERE active ORDER BY price_usd ASC, id ASC"),
      query("SELECT p.id AS purchase_id, p.bot_id, p.bot_name AS name, p.price_usd AS paid_usd, p.created_at, b.description, b.specs, b.delivery FROM bot_purchases p JOIN bots b ON b.id = p.bot_id WHERE p.user_id = $1 ORDER BY p.created_at DESC", [userId])
    ]);
    return send(res, 200, { bots: bots.rows, owned: owned.rows });
  }

  const botId = Math.floor(Number(body(req).botId));
  if (!(botId > 0)) return fail(res, 400, "Choose a bot.");

  try {
    const out = await tx(async (c) => {
      // Lock the balance row first so two quick clicks cannot spend the same money twice.
      await c.query("INSERT INTO balances (user_id, asset_id, symbol, amount) VALUES ($1,'usd','USD',0) ON CONFLICT DO NOTHING", [userId]);
      await c.query("SELECT 1 FROM balances WHERE user_id = $1 FOR UPDATE", [userId]);

      const bot = (await c.query("SELECT id, name, price_usd, active, delivery FROM bots WHERE id = $1", [botId])).rows[0];
      if (!bot || !bot.active) throw Object.assign(new Error("This bot is not available."), { status: 404 });
      if ((await c.query("SELECT 1 FROM bot_purchases WHERE user_id = $1 AND bot_id = $2", [userId, botId])).rows[0]) {
        throw Object.assign(new Error("You already own this bot."), { status: 409 });
      }

      const price = Number(bot.price_usd);
      const usd = Number((await c.query("SELECT amount FROM balances WHERE user_id = $1 AND asset_id = 'usd'", [userId])).rows[0]?.amount || 0);
      if (usd < price) throw Object.assign(new Error("Not enough USD balance. Deposit funds and try again."), { status: 402 });

      if (price > 0) await c.query("UPDATE balances SET amount = GREATEST(amount - $2::numeric, 0) WHERE user_id = $1 AND asset_id = 'usd'", [userId, price.toFixed(2)]);
      const p = (await c.query("INSERT INTO bot_purchases (user_id, bot_id, bot_name, price_usd) VALUES ($1,$2,$3,$4) RETURNING id, created_at", [userId, botId, bot.name, price.toFixed(2)])).rows[0];
      await c.query("INSERT INTO transactions (user_id, type, asset_id, symbol, amount, price_usd, total_usd, status, reference) VALUES ($1,'purchase','usd','USD',$2,1,$2,'completed',$3)", [userId, price.toFixed(2), "Bot: " + bot.name]);
      return { ok: true, purchase: { id: p.id, bot_id: botId, name: bot.name, paid_usd: price, created_at: p.created_at, delivery: bot.delivery }, balance_usd: usd - price };
    });
    await notify(userId, "bot", "Trading bot purchased", "Your purchase is complete. Sign in to see the bot and its delivery details.", [["Bot", out.purchase.name], ["Paid", usd(out.purchase.paid_usd)]]);
    send(res, 201, out);
  } catch (e) {
    if (e.status) return fail(res, e.status, e.message);
    if (e.code === "23505") return fail(res, 409, "You already own this bot.");
    throw e;
  }
});
