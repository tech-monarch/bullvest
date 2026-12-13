/* Account notification emails, sent over SMTP (Zoho Mail or any other provider).
   Env: SMTP_HOST, SMTP_PORT (465 or 587), SMTP_USER, SMTP_PASS, APP_URL,
   and optionally MAIL_FROM (defaults to SMTP_USER) and MAIL_SKIP (comma-separated event names).
   Sending never throws: a mail problem must not undo or fail something the user already did. */
const nodemailer = require("nodemailer");
const { query } = require("./db");

const BRAND = "Bullvest Globals";
const esc = (s) =>
  String(s == null ? "" : s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
// Names are typed by whoever signs up, so never let one carry a link into an email.
const safeName = (n) => {
  const s = String(n || "").trim();
  return !s || /:\/\/|www\.|\S\.\S{2,}|@/i.test(s) ? "there" : s.slice(0, 40);
};
const usd = (n) =>
  "$" +
  Number(n || 0).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
const qty = (n) =>
  Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: 8 });
const skipped = (event) =>
  String(process.env.MAIL_SKIP || "")
    .split(",")
    .map((x) => x.trim())
    .includes(event);

function render(name, title, message, rows, action) {
  // `action` replaces the usual "Open your account" button, e.g. for password reset links.
  const app = String(process.env.APP_URL || "").replace(/\/+$/, "");
  const table = rows
    .map(
      ([k, v]) =>
        `<tr><td style="padding:8px 0;color:#667085;border-bottom:1px solid #eee">${esc(k)}</td><td style="padding:8px 0;text-align:right;border-bottom:1px solid #eee;word-break:break-all">${esc(v)}</td></tr>`,
    )
    .join("");
  const html = `<div style="background:#f4f5f7;padding:24px;font-family:Arial,Helvetica,sans-serif;color:#111">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:16px;padding:28px">
${app ? `<img src="${esc(app)}/assets/images/logo/logo.png" width="167" height="32" alt="${BRAND}">` : `<strong style="font-size:18px">${BRAND}</strong>`}
<h1 style="font-size:20px;margin:24px 0 12px">${esc(title)}</h1>
<p style="margin:0 0 8px">Hi ${esc(safeName(name))},</p><p style="margin:0 0 16px;line-height:1.5">${esc(message)}</p>
${table ? `<table style="width:100%;border-collapse:collapse;font-size:14px">${table}</table>` : ""}
${action || app ? `<p style="margin:24px 0 0"><a href="${esc(action ? action.url : app + "/dashboard.html")}" style="background:#0052ff;color:#fff;text-decoration:none;padding:12px 22px;border-radius:999px;display:inline-block">${esc(action ? action.label : "Open your account")}</a></p>` : ""}
<p style="margin:24px 0 0;font-size:12px;color:#667085">If this wasn't you, change your password and contact support. </p>
</div></div>`;
  const text = [
    `Hi ${safeName(name)},`,
    "",
    message,
    "",
    ...rows.map(([k, v]) => `${k}: ${v}`),
    "",
    "If this wasn't you, change your password and contact support.",
    action ? action.url : app ? app + "/dashboard.html" : "",
  ].join("\n");
  return { html, text };
}

const configured = () =>
  !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);

let transport;
function mailer() {
  if (!transport) {
    const port = Number(process.env.SMTP_PORT) || 465;
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      requireTLS: port === 587,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      // keep a slow mail server from holding up the user's request
      connectionTimeout: 6000,
      greetingTimeout: 6000,
      socketTimeout: 8000,
    });
  }
  return transport;
}

async function notify(userId, event, title, message, rows = [], action) {
  try {
    if (event !== "reset" && skipped(event)) return;
    if (!configured())
      return console.warn(`mail: not configured, skipped "${event}"`);
    const u = (
      await query("SELECT email, name FROM users WHERE id = $1", [userId])
    ).rows[0];
    if (!u) return;
    const when =
      new Date().toISOString().replace("T", " ").slice(0, 16) + " UTC";
    await mailer().sendMail({
      from: process.env.MAIL_FROM || `"${BRAND}" <${process.env.SMTP_USER}>`,
      to: u.email,
      subject: `${title} | ${BRAND}`,
      ...render(u.name, title, message, [...rows, ["Time", when]], action),
    });
  } catch (e) {
    console.error(`mail: "${event}" failed: ${e.message}`);
  }
}

// One email for any row in the `transactions` table (deposit, withdraw, buy, sell).
function notifyTransaction(userId, t) {
  const noun =
    {
      buy: "Buy order",
      sell: "Sell order",
      deposit: "Deposit",
      withdraw: "Withdrawal",
    }[t.type] || "Transaction";
  const pending = t.status === "pending";
  const rows = [
    ["Asset", t.symbol],
    [
      "Amount",
      t.symbol === "USD" ? usd(t.amount) : `${qty(t.amount)} ${t.symbol}`,
    ],
    ["Value", usd(t.total_usd)],
    ["Status", t.status],
  ];
  if (t.reference) rows.push(["Details", t.reference]);
  return notify(
    userId,
    t.type,
    `${noun} ${pending ? "received" : "completed"}`,
    pending
      ? `We received your ${noun.toLowerCase()} request. It is waiting for review and we will email you again when that is done.`
      : `Your ${noun.toLowerCase()} is complete.`,
    rows,
  );
}

// Emails for admin actions that affect one user. Called after the change has been saved.
async function notifyAdminAction(route, input, result) {
  try {
    if (route === "tx.review") {
      const t = result.transaction,
        ok = t.status === "completed",
        noun = t.type === "deposit" ? "deposit" : "withdrawal";
      const rows = [
        ["Asset", t.symbol],
        ["Value", usd(t.total_usd)],
        ["Status", ok ? "approved" : "rejected"],
      ];
      if (t.review_note) rows.push(["Note", t.review_note]);
      await notify(
        t.user_id,
        "review",
        `Your ${noun} was ${ok ? "approved" : "rejected"}`,
        ok
          ? `Your ${noun} request has been approved.`
          : `Your ${noun} request was not approved.${t.type === "withdraw" ? " The amount has been returned to your balance." : ""}`,
        rows,
      );
    } else if (route === "user.status") {
      const off = input.status === "suspended";
      await notify(
        input.id,
        "status",
        off ? "Your account is suspended" : "Your account is active",
        off
          ? "Your account has been suspended. Contact support if you have questions."
          : "Your account has been activated. You can sign in and use it again.",
      );
    } else if (route === "user.role") {
      await notify(
        input.id,
        "role",
        "Your account access changed",
        input.role === "admin"
          ? "Administrator access was added to your account."
          : "Administrator access was removed from your account.",
      );
    } else if (route === "user.adjust") {
      const t = (
        await query(
          "SELECT user_id, symbol, amount, total_usd, review_note FROM transactions WHERE id = $1",
          [result.id],
        )
      ).rows[0];
      const credit = Number(t.amount) > 0;
      await notify(
        t.user_id,
        "adjustment",
        `Your balance was ${credit ? "credited" : "debited"}`,
        "An administrator adjusted your balance.",
        [
          ["Asset", t.symbol],
          ["Amount", qty(Math.abs(t.amount))],
          ["Value", usd(Math.abs(t.total_usd))],
          ["Note", t.review_note],
        ],
      );
    }
  } catch (e) {
    console.error("mail: admin action email failed: " + e.message);
  }
}

module.exports = {
  configured,
  notify,
  notifyTransaction,
  notifyAdminAction,
  usd,
  qty,
};
