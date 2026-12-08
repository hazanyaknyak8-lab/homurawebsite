const L = require("./_lib");
module.exports = async (req, res) => {
  if (!L.rateLimit(req, res, "me", 60, 60000)) return;
  const cfg = L.config();
  const s = L.getSession(req);
  L.sendJson(res, 200, {
    configured: cfg.loginReady && cfg.botReady,
    loginReady: cfg.loginReady,
    botReady: cfg.botReady,
    loggedIn: !!s,
    user: s ? { id: s.uid, name: s.name, avatar: s.av } : null,
  });
};
