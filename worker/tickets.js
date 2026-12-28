// Ticket confirmation emails for "Our events".
// Stripe calls POST /api/stripe-webhook when a checkout is paid (event checkout.session.completed);
// we check Stripe's signature with the secret STRIPE_WEBHOOK_SECRET, look the order up with the read key
// STRIPE_KEY, and send the buyer their ticket through Resend (RESEND_API_KEY). Each order is mailed once
// (D1 table ticket_emails); the dashboard can send it again.
import { getSetting } from "./store.js";

const SITE = "https://www.bubbleteaisland.com";
const API = "https://api.stripe.com/v1/";
const ZERO_DEC = new Set("bif clp djf gnf jpy kmf krw mga pyg rwf ugx vnd vuv xaf xof xpf".split(" "));

async function stripeGet(env, path, params = {}) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) (Array.isArray(v) ? v : [v]).forEach(x => q.append(k, x));
  const r = await fetch(API + path + "?" + q, { headers: { authorization: "Bearer " + env.STRIPE_KEY } });
  const j = await r.json();
  if (!r.ok) throw new Error((j.error && j.error.message) || "Stripe error " + r.status);
  return j;
}

const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
function same(a, b) { if (a.length !== b.length) return false; let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i); return x === 0; }

// Stripe-Signature: t=<unix>,v1=<hex hmac of "t.body">; we accept up to 5 minutes of clock difference
async function verified(env, body, header) {
  const secret = env.STRIPE_WEBHOOK_SECRET;
  if (!secret || !header) return false;
  const parts = header.split(",").map(p => p.split("="));
  const t = (parts.find(p => p[0] === "t") || [])[1];
  const sigs = parts.filter(p => p[0] === "v1").map(p => p[1]);
  if (!t || !sigs.length || Math.abs(Date.now() / 1000 - +t) > 300) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(t + "." + body)));
  return sigs.some(s => same(s, mac));
}

export async function stripeWebhook(env, request, ctx) {
  const body = await request.text();
  if (!(await verified(env, body, request.headers.get("stripe-signature")))) return new Response("Bad signature", { status: 400 });
  let ev; try { ev = JSON.parse(body); } catch { return new Response("Bad JSON", { status: 400 }); }
  const s = ev.data && ev.data.object;
  if ((ev.type === "checkout.session.completed" || ev.type === "checkout.session.async_payment_succeeded") && s && s.payment_status === "paid") {
    const job = sendTicket(env, s.id).catch(e => console.log("ticket mail failed", s.id, e.message));
    if (ctx && ctx.waitUntil) ctx.waitUntil(job); else await job;
  }
  return new Response("ok");
}

// The hosted event an order belongs to: popup checkouts carry metadata.event, Payment Link checkouts the link
async function eventFor(env, s) {
  const slug = s.metadata && s.metadata.event;
  if (slug) { const e = await env.DB.prepare("SELECT * FROM hosted_events WHERE slug=?").bind(slug).first(); if (e) return e; }
  if (s.payment_link) {
    const l = await stripeGet(env, "payment_links/" + s.payment_link);
    return await env.DB.prepare("SELECT * FROM hosted_events WHERE reg_url=? OR slug=?").bind(l.url, (l.metadata && l.metadata.event) || "-").first();
  }
  return null;
}

const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const money = (n, c) => { c = (c || "").toLowerCase(); const v = ZERO_DEC.has(c) ? n : n / 100;
  try { return new Intl.NumberFormat("en-US", { style: "currency", currency: c.toUpperCase(), maximumFractionDigits: v % 1 ? 2 : 0 }).format(v).replace(/^TWD\s?|^NT\$/, "NT$"); } catch { return v + " " + c.toUpperCase(); } };

function gcal(e) {
  const d = e.date.replace(/-/g, "");
  let dates;
  if (e.start_time && !e.end_date) dates = `${d}T${e.start_time.replace(":", "")}00/${d}T${(e.end_time || e.start_time).replace(":", "")}00`;
  else { const end = new Date(Date.parse((e.end_date || e.date) + "T12:00:00Z") + 864e5).toISOString().slice(0, 10).replace(/-/g, ""); dates = d + "/" + end; }
  return "https://calendar.google.com/calendar/render?" + new URLSearchParams({ action: "TEMPLATE", text: e.title, dates, ctz: "Asia/Taipei", location: [e.venue, e.address].filter(Boolean).join(", "), details: SITE + "/our-events/" + e.slug + "/" });
}

export async function sendTicket(env, sessionId, { force = false } = {}) {
  if (!env.RESEND_API_KEY || !env.STRIPE_KEY) throw new Error("Sending isn't set up");
  if (!force) {
    const done = await env.DB.prepare("SELECT sent_at FROM ticket_emails WHERE session_id=? AND error=''").bind(sessionId).first();
    if (done) return { ok: true, already: true };
  }
  const s = await stripeGet(env, "checkout/sessions/" + sessionId, { "expand[]": ["line_items"] });
  if (s.payment_status !== "paid") throw new Error("This order isn't paid");
  const e = await eventFor(env, s);
  if (!e) throw new Error("No event found for this order");
  const to = s.customer_details && s.customer_details.email;
  if (!to) throw new Error("The order has no email address");
  const name = ((s.customer_details && s.customer_details.name) || "").trim();
  const first = name.split(/\s+/)[0] || "there";
  const qty = (s.line_items ? s.line_items.data : []).reduce((n, li) => n + (li.quantity || 0), 0) || 1;
  const ref = sessionId.slice(-8).toUpperCase();
  const when = new Date(e.date + "T12:00:00Z").toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric" })
    + (e.start_time ? ", " + e.start_time + (e.end_time ? " to " + e.end_time : "") : "");
  const page = SITE + "/our-events/" + e.slug + "/";
  // The event's own refund / transfer note, if its description has one
  const policy = (e.body || "").split(/\n\s*\n/).find(p => /refund/i.test(p)) || "";
  const fields = (s.custom_fields || []).map(f => [f.label && f.label.custom, f.text ? f.text.value : f.dropdown ? f.dropdown.value : f.numeric ? f.numeric.value : ""]).filter(f => f[0] && f[1]);
  const rows = [["Event", e.title], ["When", when], ["Where", [e.venue, e.address].filter(Boolean).join(", ")], ["Tickets", qty + (qty > 1 ? " tickets" : " ticket") + (name ? ", under " + name : "")], ["Paid", money(s.amount_total, s.currency)], ["Order", ref], ...fields];
  const replyTo = (await getSetting(env, "nl_reply_to")) || (await getSetting(env, "admin_email")) || "";

  const html = `<!doctype html><html><body style="margin:0;background:#f7f2ec;font-family:Arial,Helvetica,sans-serif;color:#212529">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f2ec"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:14px">
<tr><td style="padding:28px 28px 8px"><img src="${SITE}/img/logo-email.png" width="140" height="60" alt="Bubble Tea Island" style="display:block;border:0"></td></tr>
<tr><td style="padding:8px 28px 0"><h1 style="font-size:24px;line-height:1.25;margin:12px 0 8px;color:#212529">You're in, ${esc(first)}!</h1>
<p style="font-size:16px;line-height:1.55;margin:0 0 18px">Thanks for your ticket${qty > 1 ? "s" : ""}. Here's everything you need for the night. Keep this email: it's your confirmation.</p></td></tr>
<tr><td style="padding:0 28px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4efe6;border-radius:10px">
${rows.map(([k, v]) => `<tr><td style="padding:10px 14px;font-size:13px;color:#6b6b6b;vertical-align:top;width:90px">${esc(k)}</td><td style="padding:10px 14px 10px 0;font-size:15px;line-height:1.45">${k === "Where" && e.map_url ? `${esc(v)}<br><a href="${esc(e.map_url)}" style="color:#41754e">Open in Google Maps</a>` : esc(v)}</td></tr>`).join("")}
</table></td></tr>
<tr><td style="padding:22px 28px 4px"><a href="${esc(gcal(e))}" style="display:inline-block;background:#41754e;color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;padding:12px 22px;border-radius:999px;margin:0 8px 8px 0">Add to calendar</a><a href="${esc(page)}" style="display:inline-block;background:#eec399;color:#212529;text-decoration:none;font-weight:bold;font-size:15px;padding:12px 22px;border-radius:999px;margin:0 0 8px">Event details</a></td></tr>
${policy ? `<tr><td style="padding:12px 28px 0"><p style="font-size:14px;line-height:1.55;color:#4a4a4a;margin:0">${esc(policy)}</p></td></tr>` : ""}
<tr><td style="padding:16px 28px 28px"><p style="font-size:15px;line-height:1.55;margin:0">Questions, food allergies or a change of plans? Just reply to this email.</p><p style="font-size:15px;line-height:1.55;margin:14px 0 0">See you there,<br>Bubble Tea Island</p></td></tr>
</table>
<p style="font-size:12px;color:#8a8a8a;margin:16px 0 0">Bubble Tea Island · Polylocal OÜ, Ahtri tn 12, 15551 Tallinn, Estonia</p>
</td></tr></table></body></html>`;
  const text = `You're in, ${first}!\n\nThanks for your ticket${qty > 1 ? "s" : ""}. Keep this email: it's your confirmation.\n\n${rows.map(([k, v]) => k + ": " + v).join("\n")}${e.map_url ? "\nMap: " + e.map_url : ""}\n\nAdd to calendar: ${gcal(e)}\nEvent details: ${page}\n${policy ? "\n" + policy + "\n" : ""}\nQuestions, food allergies or a change of plans? Just reply to this email.\n\nSee you there,\nBubble Tea Island`;

  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: "Bearer " + env.RESEND_API_KEY, "content-type": "application/json", "idempotency-key": force ? "ticket-" + sessionId + "-" + Date.now() : "ticket-" + sessionId },
    body: JSON.stringify({ from: "Bubble Tea Island <contact@bubbleteaisland.com>", to: [to], ...(replyTo ? { reply_to: replyTo } : {}), subject: `Your ticket: ${e.title}, ${new Date(e.date + "T12:00:00Z").toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "short" })}`, html, text }),
  });
  const j = await r.json().catch(() => ({}));
  const error = r.ok ? "" : String(j.message || "Resend error " + r.status).slice(0, 300);
  await env.DB.prepare("INSERT INTO ticket_emails (session_id,event_id,email,resend_id,error,sent_at) VALUES (?,?,?,?,?,datetime('now')) ON CONFLICT(session_id) DO UPDATE SET email=excluded.email,resend_id=excluded.resend_id,error=excluded.error,sent_at=excluded.sent_at")
    .bind(sessionId, e.id, to, j.id || "", error).run();
  if (error) throw new Error(error);
  return { ok: true, to };
}

// For the dashboard: when each order's ticket email went out
export async function ticketMailStatus(env) {
  const { results } = await env.DB.prepare("SELECT session_id, sent_at, error FROM ticket_emails").all();
  return Object.fromEntries(results.map(r => [r.session_id, { at: r.sent_at, error: r.error }]));
}
