const L = require("../_lib");
module.exports = async (req, res) => {
  if (req.method !== "POST") return L.sendJson(res, 405, { ok: false, error: "Use POST." });
  if (!L.sameOrigin(req)) return L.sendJson(res, 403, { ok: false, error: "Blocked." });
  L.clearCookie(res, L.SESSION_COOKIE);
  L.sendJson(res, 200, { ok: true });
};
