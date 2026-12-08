const crypto = require("crypto");
const L = require("../_lib");

module.exports = async (req, res) => {
  if (!L.rateLimit(req, res, "login", 20, 60000)) return;
  const cfg = L.config();
  if (!cfg.loginReady) { res.statusCode = 302; res.setHeader("Location", "/dashboard.html?error=not_configured"); return res.end(); }
  const state = crypto.randomBytes(16).toString("hex");
  L.setCookie(res, L.STATE_COOKIE, state, 600);
  const q = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: L.siteUrl(req, cfg) + "/api/auth/callback",
    response_type: "code",
    scope: "identify guilds",
    state,
    prompt: "none",
  });
  res.statusCode = 302;
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Location", "https://discord.com/oauth2/authorize?" + q.toString());
  res.end();
};
