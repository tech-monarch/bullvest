const bcrypt = require("bcryptjs");
const { query } = require("./_lib/db");
const { route, send, fail, body } = require("./_lib/http");
const { getSettings } = require("./_lib/settings");
const { notify } = require("./_lib/mail");

module.exports = route(["GET", "PATCH"], { auth: true }, async (req, res, userId) => {
  if (req.method === "PATCH") {
    const b = body(req);
    if (b.name != null) {
      const name = String(b.name).trim().slice(0, 60);
      if (name.length < 2) return fail(res, 400, "Enter a name of at least 2 characters.");
      await query("UPDATE users SET name = $1 WHERE id = $2", [name, userId]);
      await notify(userId, "profile", "Your profile was updated", "The name on your account was changed.", [["New name", name]]);
    }
    if (b.newPassword != null) {
      const np = String(b.newPassword);
      if (np.length < 8 || !/\d/.test(np)) return fail(res, 400, "Password needs 8+ characters including a number.");
      const r = await query("SELECT password_hash FROM users WHERE id = $1", [userId]);
      if (!r.rows[0] || !(await bcrypt.compare(String(b.currentPassword || ""), r.rows[0].password_hash))) {
        return fail(res, 403, "Current password is incorrect.");
      }
      await query("UPDATE users SET password_hash = $1 WHERE id = $2", [await bcrypt.hash(np, 11), userId]);
      await notify(userId, "password", "Your password was changed", "The password on your account was just changed.");
    }
  }
  const r = await query("SELECT id, email, name, created_at FROM users WHERE id = $1", [userId]);
  if (!r.rows[0]) return fail(res, 401, "Not signed in");
  const st = await getSettings();
  send(res, 200, {
    user: Object.assign({}, r.rows[0], { role: req.user.isAdmin ? "admin" : "user" }),
    testDeposits: process.env.ALLOW_TEST_DEPOSITS === "true",
    features: { deposits: st.depositsEnabled, withdrawals: st.withdrawalsEnabled, trading: st.tradingEnabled, depositApproval: st.depositApproval, withdrawApproval: st.withdrawApproval, autoBelow: st.autoBelow }
  });
});
