const crypto = require("crypto");

const SESSION_COOKIE = "hm_session";
const STATE_COOKIE = "hm_state";
const NEXT_COOKIE = "hm_next";
const SESSION_SECONDS = 60 * 60 * 24 * 3; // stay logged in for 3 days
const DEFAULT_CLIENT_ID = "1566651036003868752";

const env = (k) => String(process.env[k] || "").trim();

function config() {
  const botUrl = (env("BOT_API_URL") || env("BOT_STATS_URL").replace(/\/api\/stats\/?$/, "")).replace(/\/+$/, "");
  const c = {
    clientId: env("DISCORD_CLIENT_ID") || DEFAULT_CLIENT_ID,
    clientSecret: env("DISCORD_CLIENT_SECRET"),
    sessionSecret: env("SESSION_SECRET"),
    botSecret: env("BOT_API_SECRET"),
    botUrl,
    siteUrl: env("SITE_URL").replace(/\/+$/, ""),
  };
  c.loginReady = !!(c.clientSecret && c.sessionSecret.length >= 32);
  c.botReady = !!(c.botSecret && /^https?:\/\//i.test(c.botUrl));
  return c;
}

// Where to send someone after the Discord login. Only our own verify page is allowed (no open redirect).
function safeNext(v) {
  v = String(v || "");
  return /^\/verify\.html\?g=\d{15,21}$/.test(v) ? v : "";
}

function siteUrl(req, cfg) {
  if (cfg.siteUrl) return cfg.siteUrl;
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim();
  const proto = host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https";
  return proto + "://" + host;
}


function sign(obj, secret) {
  const body = Buffer.from(JSON.stringify(obj)).toString("base64url");
  const mac = crypto.createHmac("sha256", secret).update(body).digest("base64url");
  return body + "." + mac;
}
function verify(token, secret) {
  if (typeof token !== "string" || token.length > 6000 || !secret) return null;
  const i = token.indexOf(".");
  if (i < 1) return null;
  const body = token.slice(0, i), mac = token.slice(i + 1);
  const want = crypto.createHmac("sha256", secret).update(body).digest("base64url");
  const a = Buffer.from(mac), b = Buffer.from(want);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const obj = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (!obj || typeof obj !== "object" || typeof obj.exp !== "number" || obj.exp < Date.now() / 1000) return null;
    return obj;
  } catch (e) { return null; }
}


function parseCookies(req) {
  const out = {};
  String(req.headers.cookie || "").split(";").forEach((p) => {
    const i = p.indexOf("=");
    if (i > 0) out[p.slice(0, i).trim()] = p.slice(i + 1).trim();
  });
  return out;
}
function setCookie(res, name, value, maxAge) {
  const parts = [name + "=" + value, "Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=" + maxAge];
  if (process.env.VERCEL || process.env.NODE_ENV === "production") parts.push("Secure");
  const prev = res.getHeader("Set-Cookie");
  const list = Array.isArray(prev) ? prev.slice() : prev ? [String(prev)] : [];
  list.push(parts.join("; "));
  res.setHeader("Set-Cookie", list);
}
const clearCookie = (res, name) => setCookie(res, name, "", 0);

function getSession(req) {
  const cfg = config();
  if (!cfg.loginReady) return null;
  const s = verify(parseCookies(req)[SESSION_COOKIE], cfg.sessionSecret);
  if (!s || !/^\d{15,21}$/.test(String(s.uid))) return null;
  return s;
}

function sendJson(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(JSON.stringify(obj));
}


function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim().toLowerCase();
    return new URL(origin).host.toLowerCase() === host;
  } catch (e) { return false; }
}


async function botCall(op, body, timeoutMs) {
  const cfg = config();
  if (!cfg.botReady) return { status: 503, data: { ok: false, code: "not_configured", error: "The dashboard connection to the bot is not set up yet." } };
  const raw = JSON.stringify(body);
  const path = "/api/dash/" + op;
  const ts = String(Date.now());
  const nonce = crypto.randomBytes(12).toString("hex");
  const msg = [ts, nonce, path, crypto.createHash("sha256").update(raw).digest("hex")].join("\n");
  const sig = crypto.createHmac("sha256", cfg.botSecret).update(msg).digest("hex");
  try {
    const r = await fetch(cfg.botUrl + path, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Dash-Ts": ts, "X-Dash-Nonce": nonce, "X-Dash-Sig": sig },
      body: raw,
      signal: AbortSignal.timeout(timeoutMs || 15000),
      cache: "no-store",
    });
    let data = null;
    try { data = await r.json(); } catch (e) { /* not json */ }
    if (!data || typeof data !== "object") return { status: 502, data: { ok: false, code: "bad_reply", error: "Homura sent an unreadable answer. Try again." } };
    // never forward details of a 401 (secret mismatch) to the browser
    if (r.status === 401) return { status: 502, data: { ok: false, code: "bot_auth", error: "The website and the bot do not share the same secret yet." } };
    return { status: r.status, data };
  } catch (e) {
    return { status: 502, data: { ok: false, code: "offline", error: "Homura is offline or can not be reached right now." } };
  }
}

function avatarUrl(user) {
  if (user && user.avatar) return "https://cdn.discordapp.com/avatars/" + user.id + "/" + user.avatar + ".png?size=128";
  let idx = 0;
  try { idx = Number((BigInt(user.id) >> 22n) % 6n); } catch (e) { /* default 0 */ }
  return "https://cdn.discordapp.com/embed/avatars/" + idx + ".png";
}


const _hits = new Map();
function clientIp(req) {
  const h = req.headers || {};
  const raw = h["x-vercel-forwarded-for"] || h["x-forwarded-for"] || (req.socket && req.socket.remoteAddress) || "unknown";
  return String(raw).split(",")[0].trim().slice(0, 64) || "unknown";
}
function rateLimit(req, res, name, max, windowMs) {
  try {
    const now = Date.now();
    if (_hits.size > 5000) {
      for (const [k, v] of _hits) if (v.reset <= now) _hits.delete(k);
      if (_hits.size > 5000) _hits.clear();
    }
    const key = name + "|" + clientIp(req);
    let e = _hits.get(key);
    if (!e || e.reset <= now) { e = { n: 0, reset: now + windowMs }; _hits.set(key, e); }
    e.n++;
    if (e.n > max) {
      res.setHeader("Retry-After", String(Math.max(1, Math.ceil((e.reset - now) / 1000))));
      sendJson(res, 429, { ok: false, code: "rate_limit", error: "Too many requests. Please wait a few seconds and try again." });
      return false;
    }
  } catch (err) { /* the limiter must never break the site */ }
  return true;
}

module.exports = {
  SESSION_COOKIE, STATE_COOKIE, NEXT_COOKIE, SESSION_SECONDS, safeNext,
  config, siteUrl, sign, verify, parseCookies, setCookie, clearCookie,
  getSession, sendJson, sameOrigin, botCall, avatarUrl, rateLimit,
};
