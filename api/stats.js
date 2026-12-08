const L = require("./_lib");
// Vercel serverless proxy: lets the https site read the bot's http stats endpoint.
// BOT_STATS_URL = http://YOUR_BOT_IP:9076/api/stats
module.exports = async (req, res) => {
  if (!L.rateLimit(req, res, "stats", 90, 60000)) return;
  try {
    const base = String(process.env.BOT_STATS_URL || "").trim() || (String(process.env.BOT_API_URL || "").trim().replace(/\/+$/, "") + "/api/stats");
    if (!/^https?:\/\//i.test(base)) throw new Error("not configured");
    const r = await fetch(base, { signal: AbortSignal.timeout(6000), cache: "no-store" });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const data = await r.json();
    res.setHeader("Cache-Control", "s-maxage=3, stale-while-revalidate=6");
    res.status(200).json(data);
  } catch (e) {
    res.setHeader("Cache-Control", "no-store");
    res.status(502).json({ error: "bot offline" });
  }
};
