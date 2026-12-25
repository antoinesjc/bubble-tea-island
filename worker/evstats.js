// First-party visit counting for "Our events" pages: page views, unique visitors and ticket-button clicks.
// No cookies: a visitor is a salted hash of their IP address and browser, so nothing personal is stored.
import { getSetting, setSetting } from "./store.js";

const KINDS = ["view", "checkout", "reserve"];

async function salt(env) {
  let s = await getSetting(env, "evstats_salt");
  if (!s) { s = crypto.randomUUID() + crypto.randomUUID(); await setSetting(env, "evstats_salt", s); }
  return s;
}
async function visitor(env, request) {
  const raw = (request.headers.get("cf-connecting-ip") || "") + "|" + (request.headers.get("user-agent") || "") + "|" + (await salt(env));
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
  return [...new Uint8Array(h)].slice(0, 12).map(b => b.toString(16).padStart(2, "0")).join("");
}
function source(ref, host) {
  try {
    const u = new URL(ref);
    if (u.hostname.endsWith(host.replace(/^www\./, ""))) return "";
    return u.hostname.replace(/^(www|m|l|lm)\./, "");
  } catch { return ""; }
}

export async function recordHit(env, request, d) {
  const ua = request.headers.get("user-agent") || "";
  if (!/^[a-z0-9-]{1,80}$/.test(d.slug || "") || !KINDS.includes(d.kind) || /bot|crawl|spider|preview|headless/i.test(ua)) return;
  const day = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
  const ref = d.kind === "view" ? source(d.ref || "", new URL(request.url).hostname).slice(0, 80) : "";
  await env.DB.prepare("INSERT INTO event_hits (slug, day, kind, vh, ref, n) VALUES (?,?,?,?,?,1) ON CONFLICT(slug, day, kind, vh) DO UPDATE SET n = n + 1")
    .bind(d.slug, day, d.kind, await visitor(env, request), ref).run();
}

export async function eventStats(env) {
  const q = sql => env.DB.prepare(sql).all().then(r => r.results);
  const [tot, refs, days] = await Promise.all([
    q("SELECT slug, kind, SUM(n) AS hits, COUNT(DISTINCT vh) AS people FROM event_hits GROUP BY slug, kind"),
    q("SELECT slug, ref, COUNT(DISTINCT vh) AS people FROM event_hits WHERE kind='view' AND ref<>'' GROUP BY slug, ref ORDER BY people DESC"),
    q("SELECT slug, day, COUNT(DISTINCT vh) AS people FROM event_hits WHERE kind='view' AND day >= date('now','-30 days') GROUP BY slug, day ORDER BY day"),
  ]);
  const out = {};
  const get = s => (out[s] = out[s] || { views: 0, visitors: 0, clicks: 0, clickers: 0, reserves: 0, sources: [], days: [] });
  for (const r of tot) {
    const e = get(r.slug);
    if (r.kind === "view") { e.views = r.hits; e.visitors = r.people; }
    if (r.kind === "checkout") { e.clicks = r.hits; e.clickers = r.people; }
    if (r.kind === "reserve") e.reserves = r.people;
  }
  for (const r of refs) { const e = get(r.slug); if (e.sources.length < 5) e.sources.push([r.ref, r.people]); }
  for (const r of days) get(r.slug).days.push([r.day, r.people]);
  return out;
}
