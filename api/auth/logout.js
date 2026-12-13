const { route, send, clearSession, getUserId } = require("../_lib/http");
const { notify } = require("../_lib/mail");
module.exports = route(["POST"], {}, async (req, res) => {
  const userId = getUserId(req);
  clearSession(res);
  if (userId) await notify(userId, "logout", "You signed out", "Your account was signed out.");
  send(res, 200, { ok: true });
});
