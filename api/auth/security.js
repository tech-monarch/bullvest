/* GET  /api/auth/security                                   -> a bot-check challenge
   POST /api/auth/security { action: "request", email, bot } -> emails a reset link
   POST /api/auth/security { action: "reset", token, password } */
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { query } = require("../_lib/db");
const { route, send, fail, body } = require("../_lib/http");
const { challenge, checkBot } = require("../_lib/bot");
const { notify } = require("../_lib/mail");

// Includes the current password hash, so a link stops working as soon as the password changes.
const key = (hash) => {
  if (!process.env.JWT_SECRET) throw new Error("JWT_SECRET is not set");
  return "reset:" + process.env.JWT_SECRET + hash;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = route(["GET", "POST"], {}, async (req, res) => {
  if (req.method === "GET") return send(res, 200, challenge());
  const b = body(req);

  if (b.action === "request") {
    const problem = await checkBot(b.bot);
    if (problem) return fail(res, 400, problem);
    const email = String(b.email || "").trim().toLowerCase();
    if (!email || email.length > 254) return fail(res, 400, "Enter your email address.");
    const app = String(process.env.APP_URL || "").replace(/\/+$/, "");
    if (!app || !process.env.RESEND_API_KEY || !process.env.MAIL_FROM) return fail(res, 503, "Password reset email is not set up yet. Please contact support.");

    const limit = "reset|" + email;
    const n = (await query("SELECT count(*)::int AS n FROM login_attempts WHERE key = $1 AND created_at > now() - interval '15 minutes'", [limit])).rows[0].n;
    const work = async () => {
      if (n >= 3) return;
      await query("INSERT INTO login_attempts (key) VALUES ($1)", [limit]);
      const u = (await query("SELECT id, password_hash FROM users WHERE email = $1", [email])).rows[0];
      if (!u) return;
      const token = jwt.sign({ sub: u.id }, key(u.password_hash), { expiresIn: "30m" });
      await notify(u.id, "reset", "Reset your password", "Use the button below to choose a new password. The link works once and expires in 30 minutes. If you did not ask for this, ignore this email.", [],
        { url: `${app}/forgot-password.html#token=${token}`, label: "Choose a new password" });
    };
    // Same answer, and roughly the same wait, whether or not the account exists.
    await Promise.all([work(), wait(1500)]);
    return send(res, 200, { ok: true });
  }

  if (b.action === "reset") {
    const password = String(b.password || "");
    if (password.length < 8 || !/\d/.test(password)) return fail(res, 400, "Password needs 8+ characters including a number.");
    const expired = "This reset link is invalid or has expired. Request a new one.";
    const token = String(b.token || "");
    const sub = String((jwt.decode(token) || {}).sub || "");
    if (!/^[0-9a-f-]{36}$/i.test(sub)) return fail(res, 400, expired);
    const u = (await query("SELECT id, email, password_hash FROM users WHERE id = $1", [sub])).rows[0];
    if (!u) return fail(res, 400, expired);
    try { jwt.verify(token, key(u.password_hash), { algorithms: ["HS256"] }); } catch (_) { return fail(res, 400, expired); }
    const r = await query("UPDATE users SET password_hash = $1 WHERE id = $2 AND password_hash = $3", [await bcrypt.hash(password, 11), u.id, u.password_hash]);
    if (!r.rowCount) return fail(res, 400, expired);
    await query("DELETE FROM login_attempts WHERE starts_with(key, $1)", [u.email + "|"]);
    await notify(u.id, "password", "Your password was changed", "Your password was reset using an emailed link.");
    return send(res, 200, { ok: true });
  }
  fail(res, 400, "Unknown request.");
});
