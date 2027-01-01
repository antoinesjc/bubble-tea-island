// Links page (/links/) click counter. The page sends a small beacon on each view, click and newsletter signup,
// counted per Taipei day in D1. No cookies, no personal data: just the link, its label and the referring site.
const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|headless|lighthouse/i;
const taipeiDay = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
const clip = (s, n) => String(s || "").replace(/\s+/g, " ").trim().slice(0, n);

export async function recordLinkEvent(request, env) {
  if (BOT.test(request.headers.get("user-agent") || "")) return new Response(null, { status: 204 });
  let d = {};
  try { d = JSON.parse(await request.text()); } catch (e) { return new Response(null, { status: 204 }); }
  const kind = ["view", "click", "signup"].includes(d.k) ? d.k : null;
  if (!kind) return new Response(null, { status: 204 });
  let url = "", label = "";
  if (kind === "click") {
    url = clip(d.u, 400); label = clip(d.l, 120);
    if (!/^(https?:\/\/|\/)/.test(url)) return new Response(null, { status: 204 });
    try { const u = new URL(url, "https://www.bubbleteaisland.com"); url = u.host.endsWith("bubbleteaisland.com") ? u.pathname : u.origin + u.pathname; } catch (e) {}
  } else if (kind === "view") {
    url = sourceName(clip(d.r, 300), clip(d.s, 60));
  }
  await env.DB.prepare(
    "INSERT INTO link_clicks (day,kind,url,label,n) VALUES (?,?,?,?,1) ON CONFLICT(day,kind,url) DO UPDATE SET n=n+1, label=CASE WHEN excluded.label<>'' THEN excluded.label ELSE label END"
  ).bind(taipeiDay(), kind, url, label).run();
  return new Response(null, { status: 204 });
}

// Where a links-page visit came from: ?src= or utm_source wins, then the referrer's site
function sourceName(ref, src) {
  if (src) return src.toLowerCase();
  if (!ref) return "direct";
  let h = "";
  try { h = new URL(ref).hostname.replace(/^www\.|^m\.|^l\./, ""); } catch (e) { return "direct"; }
  const map = { "instagram.com": "instagram", "linkedin.com": "linkedin", "lnkd.in": "linkedin", "facebook.com": "facebook", "t.co": "x", "x.com": "x", "threads.net": "threads", "threads.com": "threads", "google.com": "google", "line.me": "line" };
  for (const k in map) if (h === k || h.endsWith("." + k)) return map[k];
  if (h.endsWith("bubbleteaisland.com")) return "your website";
  return h || "direct";
}

export async function linkReport(env, days) {
  days = Math.min(365, Math.max(1, +days || 28));
  const since = new Date(Date.now() + 8 * 3600e3 - (days - 1) * 86400e3).toISOString().slice(0, 10);
  const prevSince = new Date(Date.now() + 8 * 3600e3 - (2 * days - 1) * 86400e3).toISOString().slice(0, 10);
  const q = (sql, ...b) => env.DB.prepare(sql).bind(...b).all().then(r => r.results);
  const [tot, prev, links, sources, daily] = await Promise.all([
    q("SELECT kind, SUM(n) AS n FROM link_clicks WHERE day>=? GROUP BY kind", since),
    q("SELECT kind, SUM(n) AS n FROM link_clicks WHERE day>=? AND day<? GROUP BY kind", prevSince, since),
    q("SELECT url, MAX(label) AS label, SUM(n) AS n FROM link_clicks WHERE kind='click' AND day>=? GROUP BY url ORDER BY n DESC LIMIT 30", since),
    q("SELECT url AS name, SUM(n) AS n FROM link_clicks WHERE kind='view' AND day>=? GROUP BY url ORDER BY n DESC LIMIT 10", since),
    q("SELECT day, kind, SUM(n) AS n FROM link_clicks WHERE day>=? GROUP BY day, kind ORDER BY day", since),
  ]);
  const pick = (rows, k) => +((rows.find(r => r.kind === k) || {}).n || 0);
  return {
    ok: true, days,
    views: pick(tot, "view"), clicks: pick(tot, "click"), signups: pick(tot, "signup"),
    previous: { views: pick(prev, "view"), clicks: pick(prev, "click"), signups: pick(prev, "signup") },
    links, sources, daily,
  };
}
