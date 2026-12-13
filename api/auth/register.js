const bcrypt = require("bcryptjs");
const { query } = require("../_lib/db");
const { route, send, fail, body, setSession } = require("../_lib/http");
const { getSettings } = require("../_lib/settings");
const { notify } = require("../_lib/mail");
const { checkBot } = require("../_lib/bot");

module.exports = route(["POST"], {}, async (req, res) => {
  if (!(await getSettings()).registrationsEnabled) return fail(res, 403, "New registrations are closed right now.");
  const b = body(req);
  const problem = await checkBot(b.bot);
  if (problem) return fail(res, 400, problem);
  const email = String(b.email || "").trim().toLowerCase();
  const name = String(b.name || "").trim().slice(0, 60);
  const password = String(b.password || "");

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 254) return fail(res, 400, "Enter a valid email address.");
  if (name.length < 2) return fail(res, 400, "Enter a name of at least 2 characters.");
  if (password.length < 8 || !/\d/.test(password)) return fail(res, 400, "Password needs 8+ characters including a number.");

  const hash = await bcrypt.hash(password, 11);
  try {
    const r = await query("INSERT INTO users (email, name, password_hash) VALUES ($1,$2,$3) RETURNING id, email, name", [email, name, hash]);
    await query("INSERT INTO balances (user_id, asset_id, symbol, amount) VALUES ($1,'usd','USD',0)", [r.rows[0].id]);
    setSession(res, r.rows[0].id);
    await notify(r.rows[0].id, "welcome", "Welcome to Bullvest Globals", "Your account has been created.", [["Email", r.rows[0].email]]);
    send(res, 201, { user: r.rows[0] });
  } catch (e) {
    if (e.code === "23505") return fail(res, 409, "An account with this email already exists.");
    throw e;
  }
});
