const crypto = require("crypto");
const L = require("../_lib");

const back = (res, err) => {
  res.statusCode = 302;
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Location", "/dashboard.html" + (err ? "?error=" + err : ""));
  res.end();
};

module.exports = async (req, res) => {
  if (!L.rateLimit(req, res, "callback", 20, 60000)) return;
  const cfg = L.config();
  if (!cfg.loginReady) return back(res, "not_configured");
  try {
    const url = new URL(req.url, "http://x");
    const code = url.searchParams.get("code") || "";
    const state = url.searchParams.get("state") || "";
    const saved = L.parseCookies(req)[L.STATE_COOKIE] || "";
    L.clearCookie(res, L.STATE_COOKIE);
    if (url.searchParams.get("error")) return back(res, "denied");
    const a = Buffer.from(state), b = Buffer.from(saved);
    if (!code || code.length > 200 || !state || a.length !== b.length || !crypto.timingSafeEqual(a, b)) return back(res, "state");

    const tok = await fetch("https://discord.com/api/v10/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: cfg.clientId, client_secret: cfg.clientSecret, grant_type: "authorization_code",
        code, redirect_uri: L.siteUrl(req, cfg) + "/api/auth/callback",
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!tok.ok) return back(res, "token");
    const { access_token } = await tok.json();
    if (!access_token) return back(res, "token");
    const auth = { Authorization: "Bearer " + access_token };
    const [ur, gr] = await Promise.all([
      fetch("https://discord.com/api/v10/users/@me", { headers: auth, signal: AbortSignal.timeout(10000) }),
      fetch("https://discord.com/api/v10/users/@me/guilds", { headers: auth, signal: AbortSignal.timeout(10000) }),
    ]);
    // we only need the login once, so give the token back to Discord right away
    fetch("https://discord.com/api/v10/oauth2/token/revoke", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: cfg.clientId, client_secret: cfg.clientSecret, token: access_token }),
    }).catch(() => {});
    if (!ur.ok || !gr.ok) return back(res, "discord");
    const user = await ur.json();
    const guilds = await gr.json();
    if (!user || !/^\d{15,21}$/.test(String(user.id)) || !Array.isArray(guilds)) return back(res, "discord");

    // servers where this person is owner / Administrator / Manage Server (the bot checks again, this is only a hint)
    const hints = [];
    for (const g of guilds) {
      try {
        const p = BigInt(g.permissions || "0");
        if (g.owner || (p & 0x8n) || (p & 0x20n)) hints.push(String(g.id));
      } catch (e) { /* skip */ }
      if (hints.length >= 120) break;
    }
    const token = L.sign({
      uid: String(user.id), name: String(user.global_name || user.username || "User").slice(0, 40),
      av: L.avatarUrl(user), hints, exp: Math.floor(Date.now() / 1000) + L.SESSION_SECONDS,
    }, cfg.sessionSecret);
    L.setCookie(res, L.SESSION_COOKIE, token, L.SESSION_SECONDS);
    return back(res, "");
  } catch (e) {
    return back(res, "failed");
  }
};
