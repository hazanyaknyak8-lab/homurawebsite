// Member verification. The browser only ever sends: which server, the check id and the answer.
// WHO is verifying always comes from the signed login cookie, never from the browser, and every
// answer is checked by the bot itself.
const L = require("./_lib");

const OPS = { info: "v_info", start: "v_start", submit: "v_submit" };
const ID = /^\d{15,21}$/;

module.exports = async (req, res) => {
  if (!L.rateLimit(req, res, "verify", 60, 60000)) return;
  if (req.method !== "POST") return L.sendJson(res, 405, { ok: false, error: "Use POST." });
  if (!L.sameOrigin(req) || req.headers["x-requested-with"] !== "homura-verify")
    return L.sendJson(res, 403, { ok: false, error: "Blocked request." });
  const s = L.getSession(req);
  if (!s) return L.sendJson(res, 401, { ok: false, code: "login", error: "Please log in with Discord first." });

  let b = req.body;
  if (typeof b === "string") { try { b = JSON.parse(b); } catch (e) { b = null; } }
  if (!b || typeof b !== "object") return L.sendJson(res, 400, { ok: false, error: "Invalid request." });
  const op = String(b.op || "");
  if (!Object.prototype.hasOwnProperty.call(OPS, op)) return L.sendJson(res, 400, { ok: false, error: "Unknown request." });
  if (!ID.test(String(b.guild_id || ""))) return L.sendJson(res, 400, { ok: false, code: "bad_link", error: "This verification link is not valid." });

  const out = { user_id: s.uid, guild_id: String(b.guild_id) };
  if (op === "submit") {
    out.cid = String(b.cid || "").slice(0, 64);
    out.answer = String(b.answer == null ? "" : b.answer).slice(0, 100);
  }
  const r = await L.botCall(OPS[op], out, 15000);
  L.sendJson(res, r.status >= 200 && r.status < 600 ? r.status : 502, r.data);
};
