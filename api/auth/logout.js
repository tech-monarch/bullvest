const { route, send, clearSession } = require("../_lib/http");
module.exports = route(["POST"], {}, async (req, res) => { clearSession(res); send(res, 200, { ok: true }); });
