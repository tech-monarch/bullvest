const bcrypt = require("bcryptjs");
const { query } = require("../_lib/db");
const { route, send, fail, body, setSession } = require("../_lib/http");
const { notify } = require("../_lib/mail");
const { checkBot } = require("../_lib/bot");

// Valid-looking hash so unknown emails cost the same time as wrong passwords.
const DUMMY = "$2a$11$C6UzMDM.H6dfI/f/IKcEeO5wLOuQ6q8J0oY0zv8H1n1mY2m5k5u7K";

module.exports = route(["POST"], {}, async (req, res) => {
  const b = body(req);
  const problem = await checkBot(b.bot);
  if (problem) return fail(res, 400, problem);
  const email = String(b.email || "").trim().toLowerCase();
  const password = String(b.password || "");
  if (!email || !password) return fail(res, 400, "Enter your email and password.");

  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  const key = `${email}|${ip}`;
  await query("DELETE FROM login_attempts WHERE created_at < now() - interval '15 minutes'");
  const recent = await query("SELECT count(*)::int AS n FROM login_attempts WHERE key = $1", [key]);
  if (recent.rows[0].n >= 8) return fail(res, 429, "Too many attempts. Try again in a few minutes.");

  const r = await query("SELECT id, email, name, password_hash, status FROM users WHERE email = $1", [email]);
  const u = r.rows[0];
  const ok = await bcrypt.compare(password, u ? u.password_hash : DUMMY);
  if (!u || !ok) {
    await query("INSERT INTO login_attempts (key) VALUES ($1)", [key]);
    return fail(res, 401, "Incorrect email or password.");
  }
  await query("DELETE FROM login_attempts WHERE key = $1", [key]);
  if (u.status === "suspended") return fail(res, 403, "Your account is suspended. Please contact support.");
  setSession(res, u.id);
  await notify(u.id, "login", "New sign-in to your account", "Your account was just signed in to.", [["IP address", ip || "unknown"], ["Device", String(req.headers["user-agent"] || "unknown").slice(0, 120)]]);
  send(res, 200, { user: { id: u.id, email: u.email, name: u.name } });
});
