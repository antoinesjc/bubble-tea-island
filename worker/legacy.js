// Everything that keeps the old Odoo website's addresses working:
// images copied into KV (served at their old /web/image and /unsplash paths),
// old blog posts copied into D1 (served, unlisted, at /guides/<slug>/),
// and permanent redirects from every other old address.
import { LEGACY_PAGE } from "./legacy_template.js";

const ODOO = "https://www.bubbleteaisland.com";

// One storage key per image, whatever file name or size suffix the link uses
export function mediaKey(path) {
  const p = decodeURIComponent(path.split("?")[0]);
  let m = p.match(/^\/web\/image\/(\d+)(?:-[0-9a-f]+)?(?:\/|$)/);
  if (m) return "web/" + m[1];
  m = p.match(/^\/unsplash\/([^/]+)\//);
  if (m) return "unsplash/" + m[1];
  m = p.match(/^\/media\/org\/([a-z0-9-]+)$/);
  if (m) return "org/" + m[1];
  return null;
}

export async function serveMedia(env, path) {
  const key = mediaKey(path);
  if (!key) return null;
  const { value, metadata } = await env.MEDIA.getWithMetadata(key, { type: "stream" });
  if (!value) return new Response("Image not found", { status: 404 });
  return new Response(value, { headers: { "content-type": (metadata && metadata.type) || "image/jpeg", "cache-control": "public, max-age=31536000, immutable" } });
}

// Admin: copy a list of old image paths from Odoo into KV (max ~40 per call)
export async function importMedia(env, paths) {
  const out = [];
  for (const path of paths.slice(0, 40)) {
    const key = mediaKey(path);
    if (!key) { out.push({ path, ok: false, error: "not an image path" }); continue; }
    const existing = await env.MEDIA.get(key, { type: "stream" });
    if (existing) { await existing.cancel(); out.push({ path, ok: true, skipped: true }); continue; }
    try {
      const r = await fetch(ODOO + path.split("?")[0], { headers: { "user-agent": "BTI migration" } });
      const type = r.headers.get("content-type") || "";
      if (!r.ok || !type.startsWith("image/")) throw new Error("HTTP " + r.status + " " + type);
      const buf = await r.arrayBuffer();
      await env.MEDIA.put(key, buf, { metadata: { type, from: path.split("?")[0], size: buf.byteLength } });
      out.push({ path, ok: true, size: buf.byteLength });
    } catch (e) { out.push({ path, ok: false, error: e.message }); }
  }
  return out;
}

// Admin: re-copy images that were saved as Odoo's "image not available" placeholder.
// Odoo still shows the originals on its blog pages through links with an access token,
// so read each old page on the Odoo site and copy the real files over the placeholders.
const ODOO_SITE = "https://bubbleteaisland.odoo.com";
const PLACEHOLDER_SIZE = 6078;
export async function recoverMedia(env, pages) {
  const out = [];
  for (const page of pages.slice(0, 3)) {
    if (!/^\/blog\//.test(page)) { out.push({ page, error: "bad path" }); continue; }
    const html = await (await fetch(ODOO_SITE + page, { headers: { "user-agent": "BTI migration" } })).text();
    const found = new Map();
    for (const m of html.matchAll(/\/web\/image\/(\d+)-[0-9a-f]+\/[^"'\s?]*\?access_token=[0-9a-f-]+/g)) {
      const u = m[0].replace(/&amp;/g, "&");
      if (!found.has(m[1])) found.set(m[1], u);
    }
    for (const [id, u] of found) {
      const key = "web/" + id;
      const cur = await env.MEDIA.getWithMetadata(key, { type: "stream" });
      const size = cur.metadata && cur.metadata.size;
      if (cur.value) await cur.value.cancel();
      if (!cur.value || size !== PLACEHOLDER_SIZE) continue; // only replace stored placeholders
      try {
        const r = await fetch(ODOO_SITE + u, { headers: { "user-agent": "BTI migration" } });
        const type = r.headers.get("content-type") || "";
        if (!r.ok || !type.startsWith("image/")) throw new Error("HTTP " + r.status + " " + type);
        const buf = await r.arrayBuffer();
        if (buf.byteLength === PLACEHOLDER_SIZE) throw new Error("still a placeholder");
        await env.MEDIA.put(key, buf, { metadata: { type, from: u.split("?")[0], size: buf.byteLength } });
        out.push({ id, ok: true, size: buf.byteLength });
      } catch (e) { out.push({ id, error: e.message }); }
    }
  }
  return out;
}

// Admin: raw HTML of an old Odoo page, so the migration page can clean it up
export async function odooPage(path) {
  if (!path.startsWith("/")) throw new Error("bad path");
  const r = await fetch(ODOO + path, { headers: { "user-agent": "BTI migration" } });
  return new Response(await r.text(), { status: r.status, headers: { "content-type": "text/plain; charset=utf-8" } });
}

export async function saveLegacy(env, d) {
  const s = (v, n) => String(v ?? "").slice(0, n);
  if (!d.slug || !d.html) throw new Error("slug and html are required");
  await env.DB.prepare("INSERT OR REPLACE INTO legacy_posts (slug,old_path,title,description,date,category,cover,html) VALUES (?,?,?,?,?,?,?,?)")
    .bind(s(d.slug, 200), s(d.old_path, 400), s(d.title, 300), s(d.description, 600), s(d.date, 40), s(d.category, 60), s(d.cover, 400), s(d.html, 400000)).run();
}

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const CAT = { "old-posts": "Life in Taiwan", "language-learning": "Taiwanese and Mandarin", "blog": "Life in Taiwan", "news": "News" };

export async function renderLegacy(env, slug) {
  const p = await env.DB.prepare("SELECT * FROM legacy_posts WHERE slug=?").bind(slug).first();
  if (!p) return null;
  // headings get ids for the side menu
  const toc = [];
  // ?v=2 makes browsers drop the placeholder images they cached before the originals were recovered
  const html = p.html.replace(/(src="\/web\/image\/[^"?]+)"/g, '$1?v=2"').replace(/<h2>(.*?)<\/h2>/g, (m, inner) => {
    const id = inner.replace(/<[^>]+>/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "s" + toc.length;
    toc.push([id, inner.replace(/<[^>]+>/g, "")]);
    return `<h2 id="${id}">${inner}</h2>`;
  });
  const words = html.replace(/<[^>]+>/g, " ").split(/\s+/).length;
  let date = "";
  try { date = new Date(p.date).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }); } catch {}
  const tocHtml = toc.map(([i, t]) => `<li><a href="#${i}">${esc(t)}</a></li>`).join("");
  const page = LEGACY_PAGE
    .replaceAll("{{TITLE}}", esc(p.title)).replace("{{DESC}}", esc(p.description))
    .replace("{{COVER}}", esc(p.cover)).replaceAll("{{CAT}}", CAT[p.category] || "Guides")
    .replace("{{MIN}}", String(Math.max(1, Math.ceil(words / 220)))).replace("{{DATE}}", date || "")
    .replaceAll("{{TOC}}", tocHtml).replace("{{BODY}}", html);
  return new Response(page, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=300" } });
}

// Old Odoo addresses -> new ones
const PAGES = {
  "/about-us": "/about/",
  "/contactus": "/contact/",
  "/tell-me-about-your-situation": "/contact/?topic=move",
  "/networking-social-events-in-taiwan": "/events/",
  "/relocation-to-taiwan-study-or-work": "/moving-to-taipei/",
  "/taiwan-salary-check": "/jobs/",
  "/taiwan-book-recommendations": "/guides/",
  "/taiwan-bubble-tea-ranking": "/guides/",
  "/privacy": "/privacy/",
  "/terms": "/privacy/",
  "/digital-marketing-services": "https://polylocal.eu",
  "/ou-zhou-shu-wei-xing-xiao-fu-wu": "https://polylocal.eu",
  "/https/www-mandarinzest-com": "https://www.mandarinzest.com",
  "/blog": "/guides/",
  "/shop": "/",
  "/events": "/events/",
  "/jobs": "/jobs/",
};

export function legacyRedirect(url) {
  let p = decodeURIComponent(url.pathname), stripped = false;
  // Odoo language prefixes such as /zh_TW/... or /en/...
  const lm = p.match(/^\/(en|en_US|en_GB|zh_TW|zh_CN|zh_HK|fr|fr_FR|fr_BE|es|es_ES)(\/.*)?$/);
  if (lm) { p = lm[2] || "/"; stripped = true; }
  const clean = p.replace(/\/+$/, "") || "/";
  if (PAGES[clean]) return PAGES[clean];
  const m = clean.match(/^\/blog\/[^/]+\/(?!tag\/|page\/)(.+?)-\d+$/);
  if (m && m[1] !== "feed") return "/guides/" + m[1] + "/";
  if (/^\/blog(\/|$)/.test(clean)) return "/guides/";
  return stripped ? p : null;
}

// Admin: store an event organiser's logo, served at /media/org/<name>.
// Either fetch it from the organiser's own site ({name, url}) or take image bytes in the body (?name=).
export async function saveOrgLogo(env, request, url) {
  let name = url.searchParams.get("name"), buf, type = request.headers.get("content-type") || "";
  if (type.startsWith("image/")) buf = await request.arrayBuffer();
  else {
    const d = await request.json();
    name = d.name;
    if (d.discover) d.url = await findLogo(d.url);
    if (!/^https:\/\//.test(d.url || "")) throw new Error("https url needed");
    const r = await fetch(d.url, { headers: { "user-agent": "Mozilla/5.0 (Bubble Tea Island)" } });
    type = r.headers.get("content-type") || "";
    if (!r.ok || !type.startsWith("image/")) throw new Error("HTTP " + r.status + " " + type);
    buf = await r.arrayBuffer();
  }
  if (!/^[a-z0-9-]{2,40}$/.test(name || "")) throw new Error("bad name");
  if (buf.byteLength > 5e6) throw new Error("too big");
  await env.MEDIA.put("org/" + name, buf, { metadata: { type, size: buf.byteLength } });
  return { name, type, size: buf.byteLength };
}

// Find the best square icon a website offers: apple-touch-icon, then the largest <link rel=icon>, then Google's favicon service
async function findLogo(site) {
  if (!/^https:\/\//.test(site || "")) throw new Error("https url needed");
  let html = "";
  try { html = await (await fetch(site, { headers: { "user-agent": "Mozilla/5.0 (Bubble Tea Island directory)" }, redirect: "follow" })).text(); } catch (e) {}
  const links = [...html.matchAll(/<link\b[^>]*>/gi)].map(m => m[0]);
  const attr = (t, a) => { const m = t.match(new RegExp(a + "\\s*=\\s*[\"']([^\"']+)[\"']", "i")); return m ? m[1] : ""; };
  const cands = [];
  for (const l of links) {
    const rel = attr(l, "rel").toLowerCase(), href = attr(l, "href");
    if (!href || href.startsWith("data:") || href.endsWith(".svg")) continue;
    const size = +(attr(l, "sizes").split("x")[0]) || 0;
    if (rel.includes("apple-touch-icon")) cands.push([1000 + size, href]);
    else if (/(^|\s)icon/.test(rel)) cands.push([size || 16, href]);
  }
  cands.sort((a, b) => b[0] - a[0]);
  if (cands.length && cands[0][0] >= 96) return new URL(cands[0][1].replace(/&amp;/g, "&"), site).href;
  return "https://www.google.com/s2/favicons?sz=128&domain_url=" + encodeURIComponent(new URL(site).origin);
}

// Admin: check that directory links still work (status, final address, page title)
export async function checkUrls(urls) {
  return Promise.all(urls.slice(0, 40).map(async u => {
    try {
      const r = await fetch(u, { headers: { "user-agent": "Mozilla/5.0 (Bubble Tea Island directory)" }, redirect: "follow" });
      const t = (await r.text()).match(/<title[^>]*>([^<]*)/i);
      return { url: u, status: r.status, final: r.url, title: t ? t[1].trim().slice(0, 90) : "" };
    } catch (e) { return { url: u, error: e.message }; }
  }));
}
