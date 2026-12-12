const jwt = require("jsonwebtoken");
const { query } = require("./db");

const COOKIE = "rk_session";
const MAX_AGE = 60 * 60 * 24 * 7; // 7 days

const secret = () => {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 16) throw new Error("JWT_SECRET missing or too short");
  return process.env.JWT_SECRET;
};

function send(res, status, body) {
  res.status(status).setHeader("Content-Type", "application/json; charset=utf-8");
  res.send(JSON.stringify(body));
}
const fail = (res, status, message) => send(res, status, { error: message });

function parseCookies(req) {
  const out = {};
  (req.headers.cookie || "").split(";").forEach((p) => {
    const i = p.indexOf("=");
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}

function setSession(res, userId) {
  const token = jwt.sign({ sub: userId }, secret(), { expiresIn: MAX_AGE });
  res.setHeader("Set-Cookie", `${COOKIE}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${MAX_AGE}`);
}
function clearSession(res) {
  res.setHeader("Set-Cookie", `${COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`);
}

// Optional bootstrap list: ADMIN_EMAILS=you@example.com,other@example.com
const adminEmails = () => String(process.env.ADMIN_EMAILS || "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);

function getUserId(req) {
  const token = parseCookies(req)[COOKIE];
  if (!token) return null;
  try { return jwt.verify(token, secret()).sub; } catch (_) { return null; }
}

/* Wrap a handler: method allow-list, JSON-only writes (blocks cross-site form posts),
   optional auth, and one place to turn thrown errors into a clean 500. */
function route(methods, opts, handler) {
  return async (req, res) => {
    try {
      if (!methods.includes(req.method)) {
        res.setHeader("Allow", methods.join(", "));
        return fail(res, 405, "Method not allowed");
      }
      if (req.method !== "GET" && !String(req.headers["content-type"] || "").includes("application/json")) {
        return fail(res, 415, "Content-Type must be application/json");
      }
      let userId = null;
      if (opts.auth) {
        userId = getUserId(req);
        if (!userId) return fail(res, 401, "Not signed in");
        // Checked on every request so suspending a user or removing an admin takes effect immediately.
        const u = (await query("SELECT email, role, status FROM users WHERE id = $1", [userId])).rows[0];
        if (!u) return fail(res, 401, "Not signed in");
        if (u.status === "suspended") return fail(res, 403, "Your account is suspended. Please contact support.");
        req.user = { id: userId, email: u.email, isAdmin: u.role === "admin" || adminEmails().includes(u.email) };
        if (opts.admin && !req.user.isAdmin) return fail(res, 403, "Admin access required.");
      }
      await handler(req, res, userId);
    } catch (e) {
      console.error(e);
      if (!res.headersSent) fail(res, 500, "Something went wrong. Please try again.");
    }
  };
}

const body = (req) => (req.body && typeof req.body === "object" ? req.body : {});

module.exports = { send, fail, route, body, setSession, clearSession, getUserId };
