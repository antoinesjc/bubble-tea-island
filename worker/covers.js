// Event covers: the picture an event's own page shares (og:image), so calendar cards don't all reuse the same stock photos.
// GET /api/event-cover?u=<event link>  ->  the image, or 404 so the card falls back to its category photo.
// Only links that appear in the events sheet are fetched, and results are cached in KV.

const SHEET = "https://docs.google.com/spreadsheets/d/e/2PACX-1vTLqj3zEUAcQnqZ_zY0eUTSl1aOH71JWYHNOHmdHkQo7J4_kpDlG8rEDTRJ8BdDgjVigbc5HWELlbr0/pub?gid=1&single=true&output=csv";
const UA = "Mozilla/5.0 (compatible; BubbleTeaIslandBot/1.0; +https://www.bubbleteaisland.com)";
const MAX = 6 * 1024 * 1024;
const none = () => new Response("No cover", { status: 404, headers: { "Cache-Control": "public, max-age=3600" } });

async function hash(s) {
  const b = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
}

async function inSheet(link) {
  const r = await fetch(SHEET, { cf: { cacheTtl: 600, cacheEverything: true } });
  if (!r.ok) return false;
  return (await r.text()).includes(link);
}

async function findImage(link) {
  const r = await fetch(link, { headers: { "User-Agent": UA, "Accept": "text/html" }, redirect: "follow", cf: { cacheTtl: 86400 } });
  if (!r.ok || !(r.headers.get("content-type") || "").includes("html")) return "";
  const found = {};
  const grab = key => ({ element(el) { const v = el.getAttribute("content"); if (v && !found[key]) found[key] = v.trim(); } });
  await new HTMLRewriter()
    .on('meta[property="og:image:secure_url"]', grab("secure"))
    .on('meta[property="og:image"]', grab("og"))
    .on('meta[name="og:image"]', grab("og"))
    .on('meta[name="twitter:image"]', grab("tw"))
    .on('meta[property="twitter:image"]', grab("tw"))
    .transform(r).arrayBuffer();
  const src = found.secure || found.og || found.tw || "";
  if (!src) return "";
  try {
    const u = new URL(src, r.url);
    if (!/^https?:$/.test(u.protocol)) return "";
    // Share-card generators (Luma and others) wrap the real event image in a query parameter: use that image directly
    for (const v of u.searchParams.values()) {
      if (/^https?:\/\/\S+\.(jpe?g|png|webp|gif)(\?|$)/i.test(v) || /^https?:\/\/images\.lumacdn\.com\//i.test(v)) return v;
    }
    return u.href;
  } catch { return ""; }
}

export async function eventCover(env, url) {
  const link = url.searchParams.get("u") || "";
  let parsed;
  try { parsed = new URL(link); } catch { return none(); }
  if (!/^https?:$/.test(parsed.protocol)) return none();

  const key = "cover2:" + await hash(link);
  let img = await env.MEDIA.get(key);
  if (img === null) {
    if (!(await inSheet(link))) return none();
    try { img = await findImage(link); } catch { img = ""; }
    // Found covers are kept a week; misses are retried after a day
    await env.MEDIA.put(key, img, { expirationTtl: img ? 604800 : 86400 });
  }
  if (!img) return none();

  try {
    const r = await fetch(img, { headers: { "User-Agent": UA, "Referer": parsed.origin + "/" }, cf: { cacheTtl: 86400, cacheEverything: true } });
    const type = r.headers.get("content-type") || "";
    const len = Number(r.headers.get("content-length") || 0);
    if (!r.ok || !type.startsWith("image/") || len > MAX) return none();
    return new Response(r.body, { headers: { "Content-Type": type, "Cache-Control": "public, max-age=86400", "X-Content-Type-Options": "nosniff" } });
  } catch { return none(); }
}
