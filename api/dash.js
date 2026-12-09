// The only door from the website to the bot. The browser never sends a user id: it comes from the signed login cookie.
const L = require("./_lib");

const OPS = new Set(["guilds", "guild", "members", "act", "audit", "profile"]);
const ID = /^\d{15,21}$/;

module.exports = async (req, res) => {
  if (!L.rateLimit(req, res, "dash", 120, 60000)) return;
  if (req.method !== "POST") return L.sendJson(res, 405, { ok: false, error: "Use POST." });
  if (!L.sameOrigin(req) || req.headers["x-requested-with"] !== "homura-dashboard")
    return L.sendJson(res, 403, { ok: false, error: "Blocked request." });
  const s = L.getSession(req);
  if (!s) return L.sendJson(res, 401, { ok: false, code: "login", error: "Please log in with Discord." });

  let b = req.body;
  if (typeof b === "string") { try { b = JSON.parse(b); } catch (e) { b = null; } }
  if (!b || typeof b !== "object") return L.sendJson(res, 400, { ok: false, error: "Invalid request." });
  const op = String(b.op || "");
  if (!OPS.has(op)) return L.sendJson(res, 400, { ok: false, error: "Unknown request." });

  const out = { user_id: s.uid };
  if (op === "guilds") out.hint_ids = Array.isArray(s.hints) ? s.hints : [];
  else {
    if (!ID.test(String(b.guild_id || ""))) return L.sendJson(res, 400, { ok: false, error: "Pick a server first." });
    out.guild_id = String(b.guild_id);
    if (op === "members") out.q = String(b.q || "").slice(0, 40);
    if (op === "profile") {
      if (!ID.test(String(b.target_id || ""))) return L.sendJson(res, 400, { ok: false, error: "Pick a user first." });
      out.target = String(b.target_id);
    }
    if (op === "act") {
      out.action = String(b.action || "").slice(0, 40);
      out.data = b.data && typeof b.data === "object" && !Array.isArray(b.data) ? b.data : {};
    }
  }
  const r = await L.botCall(op, out, op === "act" ? 25000 : 15000);
  L.sendJson(res, r.status >= 200 && r.status < 600 ? r.status : 502, r.data);
};
