// Admin-controlled switches, stored in the `settings` table. Defaults are the safe choice (manual approval, everything on).
const { query } = require("./db");

const DEFAULTS = {
  deposit_approval: "manual",     // manual | auto
  withdraw_approval: "manual",    // manual | auto
  auto_approve_below: "0",        // USD. Requests under this amount skip manual review. 0 = off
  deposits_enabled: "true",
  withdrawals_enabled: "true",
  trading_enabled: "true",
  registrations_enabled: "true",
  invest_enabled: "true"
};

function shape(v) {
  return {
    depositApproval: v.deposit_approval === "auto" ? "auto" : "manual",
    withdrawApproval: v.withdraw_approval === "auto" ? "auto" : "manual",
    autoBelow: Math.max(0, Number(v.auto_approve_below) || 0),
    depositsEnabled: v.deposits_enabled !== "false",
    withdrawalsEnabled: v.withdrawals_enabled !== "false",
    tradingEnabled: v.trading_enabled !== "false",
    registrationsEnabled: v.registrations_enabled !== "false",
    investEnabled: v.invest_enabled !== "false"
  };
}

async function getSettings(client) {
  const r = await (client || { query }).query("SELECT key, value FROM settings");
  const v = Object.assign({}, DEFAULTS);
  r.rows.forEach((x) => { if (x.key in DEFAULTS) v[x.key] = x.value; });
  return shape(v);
}

// Does a deposit/withdrawal of this USD value need an admin to look at it?
function needsApproval(s, type, usdValue) {
  const mode = type === "deposit" ? s.depositApproval : s.withdrawApproval;
  if (mode === "auto") return false;
  if (s.autoBelow > 0 && usdValue < s.autoBelow) return false;
  return true;
}

// Validates a patch from the admin form. Returns { rows: [[key, value]...] } or { error }.
function parsePatch(p) {
  const rows = [], bool = (k, f) => { if (p[f] !== undefined) rows.push([k, p[f] === true || p[f] === "true" ? "true" : "false"]); };
  if (p.depositApproval !== undefined) { if (!["manual", "auto"].includes(p.depositApproval)) return { error: "Invalid deposit approval mode." }; rows.push(["deposit_approval", p.depositApproval]); }
  if (p.withdrawApproval !== undefined) { if (!["manual", "auto"].includes(p.withdrawApproval)) return { error: "Invalid withdrawal approval mode." }; rows.push(["withdraw_approval", p.withdrawApproval]); }
  if (p.autoBelow !== undefined) { const n = Number(p.autoBelow); if (!Number.isFinite(n) || n < 0 || n > 1e9) return { error: "Enter a valid auto-approve amount." }; rows.push(["auto_approve_below", String(n)]); }
  bool("deposits_enabled", "depositsEnabled"); bool("withdrawals_enabled", "withdrawalsEnabled"); bool("trading_enabled", "tradingEnabled"); bool("registrations_enabled", "registrationsEnabled"); bool("invest_enabled", "investEnabled");
  return { rows };
}

module.exports = { getSettings, needsApproval, parsePatch, DEFAULTS };
