// Events hosted by Bubble Tea Island ("Our events"): stored in D1 (hosted_events),
// posters in KV (poster/<name>, served at /media/poster/<name>), pages rendered here.
import { HOSTED_PAGE } from "./hosted_template.js";
import { LNY, vibeFor } from "./vibes.js";
import { POPUP, popupReady, paidSession } from "./checkout.js";
import { addFromCheckout } from "./subscribers.js";

const COLS = ["slug", "title", "short_title", "date", "end_date", "start_time", "end_time", "venue", "address", "map_url",
  "summary", "body", "poster", "price", "hosts", "reg_type", "reg_url", "reg_label", "sold_out", "status", "door_price", "door_seats", "vibe"];
const REG = ["stripe", "external", "free", "soon"];
const SITE = "https://www.bubbleteaisland.com";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const today = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10); // Taipei
const isUrl = u => /^https:\/\/[^\s]+$/.test(u || "");
const slugify = s => String(s).toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 70);

// ---------- admin ----------
export async function listHosted(env) {
  const { results } = await env.DB.prepare("SELECT * FROM hosted_events ORDER BY date DESC, start_time DESC").all();
  return results;
}

export async function saveHosted(env, d) {
  const e = {};
  for (const k of COLS) e[k] = typeof d[k] === "string" ? d[k].trim() : d[k];
  if (!e.title) throw new Error("Add a title.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date || "")) throw new Error("Add the date.");
  if (e.end_date && (!/^\d{4}-\d{2}-\d{2}$/.test(e.end_date) || e.end_date < e.date)) throw new Error("The end date must be on or after the start date.");
  for (const t of ["start_time", "end_time"]) if (e[t] && !/^\d{2}:\d{2}$/.test(e[t])) throw new Error("Times look like 19:00.");
  e.reg_type = REG.includes(e.reg_type) ? e.reg_type : "soon";
  if ((e.reg_type === "stripe" || e.reg_type === "external") && !isUrl(e.reg_url)) throw new Error("Add the registration link (starting with https://).");
  if (e.map_url && !isUrl(e.map_url)) throw new Error("The map link must start with https://.");
  if (e.poster && !/^[a-z0-9-]{3,80}$/.test(e.poster)) throw new Error("Upload the poster again.");
  e.slug = slugify(e.slug || e.title + "-" + e.date.slice(0, 4));
  if (!e.slug) throw new Error("Add a title.");
  e.sold_out = e.sold_out ? 1 : 0;
  if (e.vibe && e.vibe !== LNY && !/^v\d+$/.test(e.vibe)) e.vibe = "";
  e.door_seats = Math.max(0, Math.floor(+e.door_seats || 0));
  e.status = e.status === "published" ? "published" : "draft";
  for (const k of COLS) if (e[k] == null) e[k] = k === "sold_out" ? 0 : "";
  const id = +d.id || 0;
  const clash = await env.DB.prepare("SELECT id FROM hosted_events WHERE slug=? AND id<>?").bind(e.slug, id).first();
  if (clash) throw new Error("Another event already uses this web address. Change the title or the address.");
  if (id) {
    await env.DB.prepare(`UPDATE hosted_events SET ${COLS.map(k => k + "=?").join(",")}, updated_at=datetime('now') WHERE id=?`)
      .bind(...COLS.map(k => e[k]), id).run();
    return { id, slug: e.slug };
  }
  const r = await env.DB.prepare(`INSERT INTO hosted_events (${COLS.join(",")}) VALUES (${COLS.map(() => "?").join(",")})`)
    .bind(...COLS.map(k => e[k])).run();
  return { id: r.meta.last_row_id, slug: e.slug };
}

export async function deleteHosted(env, id) {
  const ev = await env.DB.prepare("SELECT poster FROM hosted_events WHERE id=?").bind(+id).first();
  await env.DB.prepare("DELETE FROM reservations WHERE event_id=?").bind(+id).run();
  await env.DB.prepare("DELETE FROM hosted_events WHERE id=?").bind(+id).run();
  if (ev && ev.poster) await env.MEDIA.delete("poster/" + ev.poster);
}

// The dashboard resizes the poster in the browser and sends the image bytes
export async function savePoster(env, request) {
  const type = request.headers.get("content-type") || "";
  if (!/^image\/(webp|jpeg|png)$/.test(type)) throw new Error("Use a JPG, PNG or WebP image.");
  const buf = await request.arrayBuffer();
  if (buf.byteLength > 4e6) throw new Error("The poster is too big (4 MB max).");
  const name = "p" + Date.now().toString(36) + crypto.getRandomValues(new Uint32Array(1))[0].toString(36);
  await env.MEDIA.put("poster/" + name, buf, { metadata: { type, size: buf.byteLength } });
  return { name };
}

// ---------- public ----------
async function published(env) {
  const { results } = await env.DB.prepare("SELECT * FROM hosted_events WHERE status='published' ORDER BY date, start_time").all();
  const t = today();
  return { upcoming: results.filter(e => (e.end_date || e.date) >= t), past: results.filter(e => (e.end_date || e.date) < t).reverse() };
}

const posterUrl = e => e.poster ? "/media/poster/" + e.poster : "";
const onSale = e => !e.sold_out && (e.reg_type === "stripe" || e.reg_type === "external");

export async function hostedApi(env) {
  const { upcoming } = await published(env);
  const out = upcoming.map(e => ({
    slug: e.slug, title: e.title, short: e.short_title || e.title, date: e.date, end_date: e.end_date, start: e.start_time, end: e.end_time,
    venue: e.venue, summary: e.summary, poster: posterUrl(e), price: e.price, hosts: e.hosts, on_sale: onSale(e),
    sold_out: !!e.sold_out, reg_type: e.reg_type, url: "/our-events/" + e.slug + "/",
  }));
  return new Response(JSON.stringify(out), { headers: { "content-type": "application/json", "cache-control": "public, max-age=300" } });
}

const D = s => new Date(s + "T12:00:00Z");
const fmtDate = (s, o) => D(s).toLocaleDateString("en-GB", { timeZone: "UTC", ...o });
function when(e) {
  const long = { weekday: "long", day: "numeric", month: "long", year: "numeric" };
  let d = fmtDate(e.date, long);
  if (e.end_date && e.end_date !== e.date) d = fmtDate(e.date, { day: "numeric", month: "long" }) + " to " + fmtDate(e.end_date, long);
  const t = e.start_time ? e.start_time + (e.end_time ? " to " + e.end_time : "") : "";
  return { d, t };
}

function gcal(e) {
  const d = e.date.replace(/-/g, "");
  let dates;
  if (e.start_time && !e.end_date) dates = `${d}T${e.start_time.replace(":", "")}00/${d}T${(e.end_time || e.start_time).replace(":", "")}00`;
  else { const end = new Date(D(e.end_date || e.date).getTime() + 864e5).toISOString().slice(0, 10).replace(/-/g, ""); dates = d + "/" + end; }
  const p = new URLSearchParams({ action: "TEMPLATE", text: e.title, dates, ctz: "Asia/Taipei", location: [e.venue, e.address].filter(Boolean).join(", "), details: (e.summary ? e.summary + "\n\n" : "") + SITE + "/our-events/" + e.slug + "/" });
  return "https://calendar.google.com/calendar/render?" + p;
}

function cta(e, past, big) {
  const cls = "pill" + (big ? " big" : "");
  if (past) return `<span class="${cls} off">This event has ended</span>`;
  if (e.sold_out) return `<span class="${cls} off">Sold out</span>`;
  if (e.reg_type === "stripe") return `<a class="${cls}" href="${esc(e.reg_url)}" data-ev="${esc(e.slug)}"${e.popup ? ` data-buy="${esc(e.slug)}"` : ""}>${esc(e.reg_label || "Get tickets")}</a>`;
  if (e.reg_type === "external") return `<a class="${cls}" href="${esc(e.reg_url)}" data-ev="${esc(e.slug)}" target="_blank" rel="noopener">${esc(e.reg_label || "Register")}</a>`;
  if (e.reg_type === "free") return `<span class="freenote">${esc(e.reg_label || "Free entry, no registration needed")}</span>`;
  return `<span class="${cls} off">${esc(e.reg_label || "Tickets coming soon")}</span>`;
}

// The price tile, plus a second one for events where you can keep a seat and pay at the door
function register(e) {
  const pay = e.reg_type === "stripe" || e.reg_type === "external" ? cta(e, false, true) : "";
  return `<section class="oreg" id="register"><div class="wrap"><h2>Save your seat</h2><div class="oregs${e.door_price ? "" : " one"}">
    <div class="oropt"><h3>${e.door_price ? "Pay now" : "Your ticket"}</h3><b class="orp">${esc(e.price)}</b><p>Your seat is confirmed as soon as you've paid.</p>${pay || cta({ ...e, reg_label: "" }, false, true)}</div>
    ${e.door_price ? `<div class="oropt"><h3>Pay at the door</h3><b class="orp">${esc(e.door_price)}</b><p>We keep a seat for you and you pay when you arrive.</p>
      <form id="reserve" data-slug="${esc(e.slug)}">
        <label>Your name<input name="name" required maxlength="120" autocomplete="name"></label>
        <label>Email<input name="email" type="email" required maxlength="200" autocomplete="email"></label>
        <label>Dietary needs or allergies (optional)<input name="diet" maxlength="300"></label>
        <label class="orck"><input type="checkbox" name="mailing" value="yes"><span>Email me about future events</span></label>
        <div class="orhp" aria-hidden="true"><input name="website" tabindex="-1" autocomplete="off" aria-label="Website"></div>
        <button class="pill line big" type="submit"${e.status !== "published" ? " disabled" : ""}>Keep my seat</button>
        <p class="ormsg" role="status"></p>
      </form></div>` : ""}
  </div><p class="osecure">One seat per person. By registering you agree to our <a href="/event-terms/">event terms</a> and <a href="/privacy/">privacy policy</a>.</p></div></section>
  ${e.door_price ? `<script>document.getElementById("reserve").addEventListener("submit",async ev=>{ev.preventDefault();const f=ev.target,m=f.querySelector(".ormsg"),b=f.querySelector("button");b.disabled=true;m.textContent="Saving your seat\u2026";
  try{const r=await fetch("/api/reserve",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({slug:f.dataset.slug,...Object.fromEntries(new FormData(f))})});const j=await r.json();
  if(j.ok){f.innerHTML='<p class="ordone"><b>Your seat is saved.</b> '+(j.mailed===false?"We couldn't send the confirmation email, but you're on the list.":"We've sent you an email with the details.")+" See you there!</p>"}else{m.textContent=j.error;b.disabled=false}}
  catch(e){m.textContent="That didn't work. Please try again.";b.disabled=false}});</script>` : ""}`;
}

// Plain text with blank lines between paragraphs; lines starting with "- " become a list; links become clickable
function richText(s) {
  const link = t => esc(t).replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)]/g, u => `<a href="${u}" target="_blank" rel="noopener">${u}</a>`);
  return String(s || "").trim().split(/\n\s*\n/).map(b => {
    const lines = b.split("\n").map(l => l.trim()).filter(Boolean);
    if (lines.length && lines.every(l => /^[-•]\s+/.test(l))) return "<ul>" + lines.map(l => "<li>" + link(l.replace(/^[-•]\s+/, "")) + "</li>").join("") + "</ul>";
    return "<p>" + lines.map(link).join("<br>") + "</p>";
  }).join("");
}

const ICON = {
  cal: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
  clock: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
  pin: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/></svg>',
  tag: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M3.5 12.5V4.5a1 1 0 0 1 1-1h8l8 8-9 9z"/><circle cx="8.5" cy="8.5" r="1.4"/></svg>',
};

function page(title, desc, body, og, vibe) {
  const shell = vibe ? HOSTED_PAGE.replace(/<body([^>]*)>/, (m, a) => `<body${a} class="vibed" style="${vibe.style}">${vibe.layer}`) : HOSTED_PAGE;
  return new Response(shell.replace("{{TITLE}}", esc(title)).replace(/\{\{DESC\}\}/g, esc(desc)).replace("{{OG}}", og || "").replace("{{BODY}}", body),
    { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=120" } });
}

function card(e, past) {
  const w = when(e), p = posterUrl(e);
  return `<article class="oe${past ? " past" : ""}">
  <a class="oe-ph" href="/our-events/${esc(e.slug)}/" tabindex="-1" aria-hidden="true">${p ? `<img src="${p}" alt="" loading="lazy">` : `<span class="oe-noph">${esc(fmtDate(e.date, { day: "numeric", month: "short" }))}</span>`}</a>
  <div class="oe-tx">
    <span class="oe-when">${esc(fmtDate(e.date, { weekday: "short", day: "numeric", month: "short" }))}${w.t ? " · " + esc(e.start_time) : ""}</span>
    <h3><a href="/our-events/${esc(e.slug)}/">${esc(e.title)}</a></h3>
    ${e.venue ? `<span class="oe-venue">${esc(e.venue)}</span>` : ""}
    ${e.summary && !past ? `<p>${esc(e.summary)}</p>` : ""}
    ${past ? "" : `<div class="oe-acts">${!e.sold_out && (e.door_price || (e.reg_type === "stripe" && e.price)) ? `<a class="pill" href="/our-events/${esc(e.slug)}/#register">${e.door_price ? "Save your seat" : esc(e.reg_label || "Get tickets")}</a>` : cta(e, false)}<a class="oe-more" href="/our-events/${esc(e.slug)}/">Details</a></div>`}
  </div></article>`;
}

export async function hostedList(env) {
  const { upcoming, past } = await published(env);
  const body = `<section class="ohead"><div class="wrap">
    <span class="otag">Hosted by Bubble Tea Island</span>
    <h1>Our events</h1>
    <p>Dinners, mixers and meetups we organise ourselves, for people building a life in Taipei. Get your ticket here, and come say hi.</p>
  </div></section>
  <section class="olist"><div class="wrap">
    ${upcoming.length ? `<div class="ogrid">${upcoming.map(e => card(e)).join("")}</div>` :
      `<div class="oempty"><h2>No events on sale right now</h2><p>The next one is in the works. Get the Taiwan Career Brief to hear first, or browse what's on around the city in the meantime.</p>
       <div class="oe-acts"><a class="pill" href="/newsletter/">Get the newsletter</a><a class="pill line" href="/events/">Events in Taipei</a></div></div>`}
    ${past.length ? `<h2 class="opast">Past events</h2><div class="ogrid small">${past.slice(0, 9).map(e => card(e, true)).join("")}</div>` : ""}
    <div class="oalso"><div><h2>Looking for more?</h2><p>Every week we also pick the best events run by others around Taipei.</p></div><a class="pill" href="/events/">See Events in Taipei</a></div>
  </div></section>`;
  return page("Our events · Bubble Tea Island", "Dinners, mixers and meetups organised by Bubble Tea Island in Taipei. Get tickets online.", body,
    `<meta property="og:title" content="Our events · Bubble Tea Island"><meta property="og:image" content="${SITE}/img/photos/mixer.webp">`);
}

export async function hostedPage(env, slug, url) {
  const e = await env.DB.prepare("SELECT * FROM hosted_events WHERE slug=?").bind(slug).first();
  const preview = url.searchParams.has("preview");
  if (!e || (e.status !== "published" && !preview)) return null;
  const past = (e.end_date || e.date) < today(), w = when(e), p = posterUrl(e);
  const bought = url.searchParams.has("session_id") ? await paidSession(env, url.searchParams.get("session_id")) : null;
  if (bought) { try { await addFromCheckout(env, bought); } catch (err) { console.log("mailing list failed", err.message); } }
  const paid = url.searchParams.get("paid") === "1" || !!bought;
  e.popup = popupReady(env) && e.reg_type === "stripe" && e.status === "published" && !past && !e.sold_out;
  const both = e.door_price && !past && !e.sold_out;
  const tile = !past && !e.sold_out && (e.door_price || (e.reg_type === "stripe" && e.price));
  const rows = [
    [ICON.cal, w.d], w.t ? [ICON.clock, w.t + " (Taipei time)"] : null,
    e.venue || e.address ? [ICON.pin, esc(e.venue) + (e.address ? `<small>${esc(e.address)}</small>` : "") + (e.map_url ? `<a class="map" href="${esc(e.map_url)}" target="_blank" rel="noopener">Open in Maps</a>` : ""), true] : null,
    e.price ? [ICON.tag, e.price + (e.door_price ? " online, " + e.door_price + " at the door" : "")] : null,
  ].filter(Boolean);
  const body = `${e.status !== "published" ? `<div class="odraft">Draft preview: only you can see this page until you publish it.</div>` : ""}
  ${paid ? `<div class="wrap"><div class="opaid" role="status"><b>You're in. Thank you!</b> Your receipt is on its way to your inbox. See you there.</div></div>` : ""}
  <section class="oev"><div class="wrap ogrid2">
    <div class="oev-ph">${p ? `<img src="${p}" alt="Poster for ${esc(e.title)}">` : `<div class="oe-noph big">${esc(fmtDate(e.date, { day: "numeric", month: "long" }))}</div>`}</div>
    <div class="oev-tx">
      <a class="oback" href="/our-events/">← Our events</a>
      <span class="otag">${esc(e.hosts ? "Hosted by " + e.hosts : "Hosted by Bubble Tea Island")}</span>
      <h1>${esc(e.title)}</h1>
      ${e.summary ? `<p class="olede">${esc(e.summary)}</p>` : ""}
      <ul class="ofacts">${rows.map(r => `<li>${r[0]}<span>${r[2] ? r[1] : esc(r[1])}</span></li>`).join("")}</ul>
      <div class="oe-acts">${both ? `<a class="pill big" href="#register">Save your seat</a>` : cta(e, past, true)}${past ? "" : `<a class="pill line big" href="${esc(gcal(e))}" target="_blank" rel="noopener">Add to calendar</a>`}</div>
      ${e.reg_type === "stripe" && !past && !e.sold_out && !tile ? `<p class="osecure">Secure payment by card through Stripe. You'll get a receipt by email. By buying a ticket you agree to our <a href="/event-terms/">event terms</a> and <a href="/privacy/">privacy policy</a>.</p>` : ""}
    </div>
  </div></section>
  ${e.body ? `<section class="obody"><div class="wrap"><div class="otext">${richText(e.body)}</div></div></section>` : ""}
  ${tile ? register(e) : ""}
  <section class="olist" style="padding-top:0"><div class="wrap"><div class="oalso"><div><h2>Questions about this event?</h2><p>Write to us and we'll get back to you.</p></div><a class="pill" href="/contact/?topic=ticket">Contact us</a></div></div></section>`;
  const shown = e.popup ? body + POPUP : body;
  const desc = e.summary || `${e.title}, ${w.d}${e.venue ? ", " + e.venue : ""}.`;
  const og = `<meta property="og:type" content="event"><meta property="og:title" content="${esc(e.title)}"><meta property="og:description" content="${esc(desc)}">` +
    (p ? `<meta property="og:image" content="${SITE}${p}"><meta name="twitter:card" content="summary_large_image">` : "") +
    (e.status !== "published" ? '<meta name="robots" content="noindex">' : "");
  const res = page(e.title + " · Bubble Tea Island", desc, shown, og, e.vibe ? await vibeFor(env, e.vibe) : null);
  if (preview || paid || url.searchParams.has("session_id")) res.headers.set("cache-control", "no-store");
  return res;
}

export async function servePoster(env, name) {
  const { value, metadata } = await env.MEDIA.getWithMetadata("poster/" + name, { type: "stream" });
  if (!value) return new Response("Not found", { status: 404 });
  return new Response(value, { headers: { "content-type": (metadata && metadata.type) || "image/webp", "cache-control": "public, max-age=31536000, immutable" } });
}
