/* Self-hosted bot check: a signed, single-use proof-of-work challenge plus a hidden trap field.
   No third party or API key. It stops simple scripts and slows bulk abuse; it is not a full CAPTCHA. */
const crypto = require("crypto");
const { tx } = require("./db");

const BITS = 15, TTL_MS = 10 * 60 * 1000;
const sign = (s) => {
  if (!process.env.JWT_SECRET) throw new Error("JWT_SECRET is not set");
  return crypto.createHmac("sha256", "bot:" + process.env.JWT_SECRET).update(s).digest("hex");
};

function challenge() {
  const data = `${Date.now() + TTL_MS}.${crypto.randomBytes(12).toString("hex")}`;
  return { challenge: `${data}.${sign(data)}`, bits: BITS };
}

// Returns an error message, or null when the check passed. Each challenge works once.
async function checkBot(bot) {
  const fail = "Please complete the \u201cI\u2019m not a robot\u201d check.";
  if (!bot || bot.trap) return fail;
  const parts = String(bot.challenge || "").split(".");
  const [exp, nonce, sig] = parts;
  if (parts.length !== 3) return fail;
  const good = sign(`${exp}.${nonce}`);
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return fail;
  if (Number(exp) < Date.now()) return "The robot check expired. Please tick it again.";
  const h = crypto.createHash("sha256").update(`${bot.challenge}:${Number(bot.solution)}`).digest();
  if (h.readUInt32BE(0) >>> (32 - BITS) !== 0) return fail;
  // login_attempts doubles as the used-challenge list (rows expire after 15 minutes), so no new table is needed.
  return tx(async (c) => {
    const key = "bot|" + sig;
    await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", [key]);
    if ((await c.query("SELECT 1 FROM login_attempts WHERE key = $1", [key])).rows[0]) return fail;
    await c.query("INSERT INTO login_attempts (key) VALUES ($1)", [key]);
    return null;
  });
}

module.exports = { challenge, checkBot };
