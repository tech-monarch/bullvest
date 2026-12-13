const { query, tx } = require("./_lib/db");
const { route, send, fail, body } = require("./_lib/http");
const { priceUsd } = require("./_lib/prices");
const { getSettings, needsApproval } = require("./_lib/settings");
const { validAddress } = require("./_lib/validate");
const { notifyTransaction } = require("./_lib/mail");

const COLS = "id, type, asset_id, symbol, amount, price_usd, total_usd, status, method, reference, review_note, created_at";
const DEPOSIT_METHODS = ["card", "crypto"];
const WITHDRAW_METHODS = ["bank", "wire", "crypto"];
const MIN_USD = 10;
const limitMsg = (isDeposit, crypto) => `${isDeposit ? "Deposits" : "Withdrawals"} must be ${crypto ? "worth " : ""}at least $${MIN_USD}.`;

/* Deposits and withdrawals
   - Deposit: if it needs approval it is saved as `pending` and NOTHING is credited. An admin approving it credits the balance.
   - Withdrawal: the amount is taken out of the balance straight away (held), so it cannot be spent twice.
     Approving it just marks it completed. Rejecting it gives the amount back.
   Whether approval is needed comes from the admin settings (api/_lib/settings.js). */

module.exports = route(["GET", "POST"], { auth: true }, async (req, res, userId) => {
  if (req.method === "GET") {
    const r = await query(
      "SELECT " + COLS + " FROM transactions WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT 500",
      [userId]
    );
    return send(res, 200, { transactions: r.rows });
  }

  const b = body(req);
  const type = String(b.type || "");
  const assetId = String(b.assetId || "").toLowerCase();
  const symbol = String(b.symbol || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
  const value = Number(b.value);
  if (!["buy", "sell", "deposit", "withdraw"].includes(type)) return fail(res, 400, "Invalid transaction type.");
  if (!Number.isFinite(value) || value <= 0 || value > 1e9) return fail(res, 400, "Enter a valid amount.");

  const S = await getSettings();

  if (type === "deposit" || type === "withdraw") {
    if (process.env.ALLOW_TEST_DEPOSITS !== "true") return fail(res, 403, type === "deposit" ? "Deposits are not enabled." : "Withdrawals are not enabled.");
    const isDeposit = type === "deposit";
    if (isDeposit && !S.depositsEnabled) return fail(res, 403, "Deposits are paused right now. Please check back later.");
    if (!isDeposit && !S.withdrawalsEnabled) return fail(res, 403, "Withdrawals are paused right now. Please check back later.");
    const method = String(b.method || "");
    if (!(isDeposit ? DEPOSIT_METHODS : WITHDRAW_METHODS).includes(method)) return fail(res, 400, "Choose a payment method.");
    const crypto = method === "crypto";

    // Cash (USD): value = dollars.
    if (!crypto) {
      if (value < MIN_USD) return fail(res, 400, limitMsg(isDeposit, false));
      // Only a label and the last 4 characters are accepted and kept. Full card and account numbers must never reach this API.
      const label = String(b.label || "").replace(/[^A-Za-z0-9 .&'-]/g, "").trim().slice(0, 40);
      const last4 = String(b.last4 || "");
      if (label.length < 2 || !/^[A-Za-z0-9]{4}$/.test(last4)) return fail(res, 400, "Add your payment details.");
      const reference = `${label} \u2022\u2022\u2022\u2022 ${last4}`;
      const status = needsApproval(S, type, value) ? "pending" : "completed";
      let receipt;
      try {
        receipt = await tx(async (c) => {
          await c.query("SELECT 1 FROM balances WHERE user_id = $1 FOR UPDATE", [userId]);
          if (isDeposit) {
            if (status === "completed") await c.query("INSERT INTO balances (user_id, asset_id, symbol, amount) VALUES ($1,'usd','USD',$2) ON CONFLICT (user_id, asset_id) DO UPDATE SET amount = balances.amount + EXCLUDED.amount", [userId, value]);
          } else {
            const usd = Number((await c.query("SELECT amount FROM balances WHERE user_id=$1 AND asset_id='usd'", [userId])).rows[0]?.amount || 0);
            if (usd < value) throw Object.assign(new Error("Not enough USD balance."), { status: 400 });
            await c.query("UPDATE balances SET amount = GREATEST(amount - $2::numeric, 0) WHERE user_id=$1 AND asset_id='usd'", [userId, value]);
          }
          return (await c.query("INSERT INTO transactions (user_id, type, asset_id, symbol, amount, price_usd, total_usd, status, method, reference) VALUES ($1,$2,'usd','USD',$3,1,$3,$4,$5,$6) RETURNING " + COLS, [userId, type, value, status, method, reference])).rows[0];
        });
      } catch (e) {
        if (e.status) return fail(res, e.status, e.message);
        throw e;
      }
      await notifyTransaction(userId, receipt);
      return send(res, 201, { ok: true, transaction: receipt });
    }

    // Crypto: value = units of the asset. Priced server-side, same guard as buy/sell.
    if (!assetId || assetId === "usd" || !symbol) return fail(res, 400, "Choose an asset.");
    let reference = null;
    if (isDeposit) {
      // The user must have been shown one of the admin's active addresses for this asset.
      const w = (await query("SELECT network, address FROM wallets WHERE id = $1 AND active AND asset_id = $2", [Number(b.walletId) || 0, assetId])).rows[0];
      if (!w) return fail(res, 400, "That deposit address is no longer available. Refresh the page and try again.");
      const txid = String(b.txid || "").trim();
      if (txid && !/^(0x)?[A-Za-z0-9]{8,100}$/.test(txid)) return fail(res, 400, "That transaction ID does not look right.");
      reference = (txid ? `txid ${txid} \u00b7 ` : "") + `to ${w.network ? w.network + " " : ""}${w.address}`;
    } else {
      const address = String(b.address || "").trim();
      if (!validAddress(assetId, address)) return fail(res, 400, "That wallet address does not look valid for this network.");
      reference = address;
    }
    const price = await priceUsd(assetId);
    const expected = Number(b.expectedPrice);
    if (expected > 0 && Math.abs(price - expected) / expected > 0.015) return fail(res, 409, "The price moved. Review the updated quote and try again.");
    const total = value * price;
    if (total < MIN_USD) return fail(res, 400, limitMsg(isDeposit, true));
    const status = needsApproval(S, type, total) ? "pending" : "completed";
    let receipt;
    try {
      receipt = await tx(async (c) => {
        await c.query("SELECT 1 FROM balances WHERE user_id = $1 FOR UPDATE", [userId]);
        if (isDeposit) {
          // Crypto deposits convert to USD on arrival: the coin is not kept, its dollar value is credited (once approved).
          if (status === "completed") await c.query("INSERT INTO balances (user_id, asset_id, symbol, amount) VALUES ($1,'usd','USD',$2) ON CONFLICT (user_id, asset_id) DO UPDATE SET amount = balances.amount + EXCLUDED.amount", [userId, total.toFixed(2)]);
        } else {
          const held = Number((await c.query("SELECT amount FROM balances WHERE user_id=$1 AND asset_id=$2", [userId, assetId])).rows[0]?.amount || 0);
          if (held < value) throw Object.assign(new Error(`You only hold ${held} ${symbol}.`), { status: 400 });
          await c.query("UPDATE balances SET amount = GREATEST(amount - $3::numeric, 0) WHERE user_id=$1 AND asset_id=$2", [userId, assetId, value]);
        }
        return (await c.query(
          "INSERT INTO transactions (user_id, type, asset_id, symbol, amount, price_usd, total_usd, status, method, reference) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'crypto',$9) RETURNING " + COLS,
          [userId, type, assetId, symbol, value, price, total.toFixed(2), status, reference]
        )).rows[0];
      });
    } catch (e) {
      if (e.status) return fail(res, e.status, e.message);
      throw e;
    }
    await notifyTransaction(userId, receipt);
    return send(res, 201, { ok: true, transaction: receipt });
  }

  if (!S.tradingEnabled) return fail(res, 403, "Trading is paused right now. Please try again later.");
  if (!assetId || !symbol) return fail(res, 400, "Choose an asset.");
  const price = await priceUsd(assetId); // server-side price, never trusted from the client

  // The quote the user reviewed is only a guide. If the market moved more than 1.5% since, ask them to review again.
  const expected = Number(b.expectedPrice);
  if (expected > 0 && Math.abs(price - expected) / expected > 0.015) {
    return fail(res, 409, "The price moved. Review the updated quote and try again.");
  }

  let receipt;
  try {
    receipt = await tx(async (c) => {
      // Lock this user's rows so two simultaneous trades cannot overspend.
      await c.query("SELECT 1 FROM balances WHERE user_id = $1 FOR UPDATE", [userId]);
      const usd = Number((await c.query("SELECT amount FROM balances WHERE user_id=$1 AND asset_id='usd'", [userId])).rows[0]?.amount || 0);
      const held = Number((await c.query("SELECT amount FROM balances WHERE user_id=$1 AND asset_id=$2", [userId, assetId])).rows[0]?.amount || 0);

      // buy: value = USD to spend. sell: value = units of the asset to sell.
      const units = type === "buy" ? value / price : value;
      const total = type === "buy" ? value : value * price;

      if (type === "buy" && usd < total) throw Object.assign(new Error("Not enough USD balance."), { status: 400 });
      if (type === "sell" && held < units) throw Object.assign(new Error(`You only hold ${held} ${symbol}.`), { status: 400 });

      const sign = type === "buy" ? 1 : -1;
      await c.query("UPDATE balances SET amount = amount - $2::numeric * $3::numeric WHERE user_id=$1 AND asset_id='usd'", [userId, sign, total]);
      await c.query(
        "INSERT INTO balances (user_id, asset_id, symbol, amount) VALUES ($1,$2,$3,$4) ON CONFLICT (user_id, asset_id) DO UPDATE SET amount = balances.amount + $5::numeric * $6::numeric",
        [userId, assetId, symbol, type === "buy" ? units : 0, sign, units]
      );
      return (await c.query(
        "INSERT INTO transactions (user_id, type, asset_id, symbol, amount, price_usd, total_usd) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING " + COLS,
        [userId, type, assetId, symbol, units, price, total.toFixed(2)]
      )).rows[0];
    });
  } catch (e) {
    if (e.status) return fail(res, e.status, e.message);
    throw e;
  }
  await notifyTransaction(userId, receipt);
  send(res, 201, { ok: true, transaction: receipt });
});
