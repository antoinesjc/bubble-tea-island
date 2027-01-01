import { recordLinkEvent, linkReport } from "./linkclicks.js";
// API for the website: contact form, consultation booking, and the private /admin dashboard.
// Everything else is served from ./site.
import { accessEmail } from "./access.js";
import { allSettings, getSetting, setSetting } from "./store.js";
import { authUrl, connected, exchangeCode, listCalendars } from "./google.js";
import { accept, cancel, config, decline, openSlots, requestBooking } from "./booking.js";
import { eventCover } from "./covers.js";
import { websiteStats, trafficSegments} from "./stats.js";
import { emptyBox, listMessages, messageAction, replyToMessage, spamSenders } from "./messages.js";
import { ticketSales } from "./sales.js";
import { subscribe, confirmPage, unsubscribePage, trackOpen, trackClick, nlOverview, nlSubscribers, nlSubscriberSave, nlImport, nlSettingsSave,
  campaignGet, campaignSave, campaignDelete, campaignPreview, campaignTest, campaignSend, campaignStats, briefApi, briefList, briefPage, campaignSchedule, runScheduled } from "./newsletter.js";
import { recordHit, eventStats } from "./evstats.js";
import { stripeWebhook, sendTicket, ticketMailStatus } from "./tickets.js";
import { listHosted, saveHosted, deleteHosted, savePoster, hostedApi, hostedList, hostedPage, servePoster } from "./hosted.js";
import { listVibes, saveVibe, deleteVibe } from "./vibes.js";
import { advisorState, advisorChat, advisorReset, queueSave, queueSend, queueDismiss, queueRecipients, autoSave, reportRead, runWeeklyNow, runAutomations } from "./advisor.js";
import { listEventLog, saveEventLog, deleteEventLog, setTicketGoal } from "./eventlog.js";
import { listSubscribers, removeSubscriber } from "./subscribers.js";
import { startCheckout } from "./checkout.js";
import { reserveSeat, listReservations, deleteReservation } from "./reserve.js";
import { importMedia, recoverMedia, saveOrgLogo, checkUrls, legacyRedirect, odooPage, renderLegacy, saveLegacy, serveMedia } from "./legacy.js";

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

async function contact(request, env) {
  let d;
  try { d = await request.json(); } catch { return json({ ok: false, error: "Invalid request" }, 400); }
  if (d.website) return json({ ok: true });
  const s = (v, n) => String(v ?? "").trim().slice(0, n);
  const name = s(d.name, 120), email = s(d.email, 200), message = s(d.message, 5000);
  const kind = s(d.kind, 40) || "message", topic = s(d.topic, 120), page = s(d.page, 200);
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || message.length < 5)
    return json({ ok: false, error: "Please add your name, a valid email and a message." }, 400);
  // senders marked as spam in the dashboard go straight to the spam folder
  const box = (await spamSenders(env)).includes(email.toLowerCase()) ? "spam" : "inbox";
  await env.DB.prepare("INSERT INTO messages (kind,name,email,topic,message,page,country,box,moved_at) VALUES (?,?,?,?,?,?,?,?,datetime('now'))")
    .bind(kind, name, email, topic, message, page, request.cf?.country || "", box).run();
  return json({ ok: true });
}

async function admin(request, env, url) {
  const who = await accessEmail(request, env);
  const allowed = (await getSetting(env, "admin_email")).toLowerCase();
  if (!who || who !== allowed) {
    return new Response("This page is private. Sign in through the Bubble Tea Island admin login.", { status: 403 });
  }
  const p = url.pathname, origin = url.origin;
  try {
    if (p === "/admin" ) return Response.redirect(origin + "/admin/", 302);
    if (p === "/admin/oauth/start") {
      const state = crypto.randomUUID();
      await setSetting(env, "oauth_state", state);
      return Response.redirect(authUrl(env, origin, state), 302);
    }
    if (p === "/admin/oauth/callback") {
      if (url.searchParams.get("state") !== (await getSetting(env, "oauth_state"))) return new Response("Sign-in expired. Go back to /admin and try again.", { status: 400 });
      if (url.searchParams.get("error")) return Response.redirect(origin + "/admin/?google=cancelled", 302);
      await exchangeCode(env, origin, url.searchParams.get("code"));
      return Response.redirect(origin + "/admin/?google=connected", 302);
    }
    if (p === "/admin/api/state") {
      const s = await allSettings(env), c = config(s), isOn = await connected(env);
      const { results: bookings } = await env.DB.prepare(
        "SELECT id,created_at,status,start_utc,end_utc,name,email,guest_tz,stage,topic,meet_link,note FROM bookings WHERE status IN ('pending','accepted') OR created_at > datetime('now','-30 days') ORDER BY start_utc").all();
      const messages = await listMessages(env);
      let calendars = [], calError = "";
      if (isOn) { try { calendars = await listCalendars(env); } catch (e) { calError = e.message; } }
      return json({ me: who, connected: isOn, googleEmail: s.google_email || "", settings: c, calendars, calError, bookings, messages, now: new Date().toISOString() });
    }
    if (p === "/admin/api/slots") return json(await openSlots(env, { fresh: true }));
    if (p === "/admin/api/stats") return json(await websiteStats(env, url.searchParams.get("days"), url.searchParams.get("all") === "1"));
    if (p === "/admin/api/link-clicks") { try { return json(await linkReport(env, url.searchParams.get("days"))); } catch (e) { return json({ ok: false, error: e.message }); } }
    if (p === "/admin/api/stats-segments") { try { return json(await trafficSegments(env, url.searchParams.get("days"))); } catch (e) { return json({ ok: false, error: e.message }); } }
    if (p === "/admin/api/odoo") return odooPage(url.searchParams.get("path") || "");
    if (p === "/admin/api/legacy-list") {
      const { results } = await env.DB.prepare("SELECT slug, old_path, title, length(html) AS size FROM legacy_posts ORDER BY slug").all();
      return json(results);
    }
    if (p === "/admin/api/hosted") return json(await listHosted(env));
    if (p === "/admin/api/event-stats") return json(await eventStats(env));
    if (p === "/admin/api/nl") return json(await nlOverview(env));
    if (p === "/admin/api/nl/subscribers") return json(await nlSubscribers(env));
    if (p === "/admin/api/nl/campaign") return json(await campaignGet(env, url.searchParams.get("id")));
    if (p === "/admin/api/nl/campaign-stats") return json(await campaignStats(env, url.searchParams.get("id")));
    if (p === "/admin/api/advisor") return json(await advisorState(env, url.searchParams.get("scope")));
    if (p.startsWith("/admin/api/advisor/") && request.method === "POST") {
      try {
        const d = await request.json(), a = p.slice(19);
        const fn = { chat: advisorChat, reset: advisorReset, "queue-save": queueSave, "queue-send": queueSend, "queue-dismiss": queueDismiss, "queue-count": queueRecipients, auto: autoSave, "report-read": reportRead, "weekly-now": runWeeklyNow }[a];
        if (fn) return json({ ok: true, ...(await fn(env, d)) });
        return json({ ok: false, error: "Unknown action" }, 404);
      } catch (e) { return json({ ok: false, error: e.message }); }
    }
    if (p.startsWith("/admin/api/nl/") && request.method === "POST") {
      try {
        const d = await request.json(), a = p.slice(14);
        const fn = { "subscriber-save": nlSubscriberSave, import: nlImport, settings: nlSettingsSave, "campaign-save": campaignSave, "campaign-preview": campaignPreview,
          "campaign-test": campaignTest, "campaign-schedule": campaignSchedule }[a];
        if (fn) return json({ ok: true, ...(await fn(env, d)) });
        if (a === "campaign-delete") return json(await campaignDelete(env, d.id));
        if (a === "campaign-send") return json({ ok: true, ...(await campaignSend(env, d.id)) });
        if (a === "subscriber-remove") { await env.DB.prepare("UPDATE subscribers SET brief=0, events=0, removed=1, pending='', removed_at=datetime('now') WHERE id=?").bind(+d.id).run(); return json({ ok: true }); }
      } catch (e) { return json({ ok: false, error: e.message }); }
    }
    if (p === "/admin/api/ticket-resend" && request.method === "POST") {
      const d = await request.json().catch(() => ({}));
      try { return json(await sendTicket(env, String(d.session || ""), { force: true })); } catch (e) { return json({ ok: false, error: e.message }); }
    }
    if (p === "/admin/api/ticket-sales") {
      try { const r = await ticketSales(env); if (r.events) { const m = await ticketMailStatus(env); r.events.forEach(e => (e.buyers || []).forEach(b => b.mail = m[b.sid] || null)); r.mail_ready = !!(env.STRIPE_WEBHOOK_SECRET && env.RESEND_API_KEY); } return json(r); } catch (e) { return json({ configured: true, error: e.message }); }
    }
    if (p === "/admin/api/subscribers") return json(await listSubscribers(env));
    if (p === "/admin/api/vibes") return json(await listVibes(env));
    if (p === "/admin/api/event-log") return json(await listEventLog(env, url.searchParams.get("event")));
    if (p === "/admin/api/reservations") return json(await listReservations(env, url.searchParams.get("event")));
    if (p === "/admin/api/hosted-poster" && request.method === "POST") {
      try { return json({ ok: true, ...(await savePoster(env, request)) }); }
      catch (e) { return json({ ok: false, error: e.message }, 400); }
    }
    if (p === "/admin/api/org-logo" && request.method === "POST") {
      try { return json({ ok: true, ...(await saveOrgLogo(env, request, url)) }); }
      catch (e) { return json({ ok: false, error: e.message }); }
    }
    if (request.method === "POST") {
      const d = await request.json().catch(() => ({}));
      if (p === "/admin/api/accept") return json({ ok: true, ...(await accept(env, +d.id)) });
      if (p === "/admin/api/decline") { await decline(env, +d.id, String(d.reason || "").slice(0, 1000), origin); return json({ ok: true }); }
      if (p === "/admin/api/check-urls") return json(await checkUrls(d.urls || []));
      if (p === "/admin/api/hosted-save") return json({ ok: true, ...(await saveHosted(env, d)) });
      if (p === "/admin/api/hosted-delete") { await deleteHosted(env, d.id); return json({ ok: true }); }
      if (p === "/admin/api/subscriber-remove") { await removeSubscriber(env, d.id); return json({ ok: true }); }
      if (p === "/admin/api/vibe-save") return json({ ok: true, ...(await saveVibe(env, d)) });
      if (p === "/admin/api/vibe-delete") { await deleteVibe(env, d.id); return json({ ok: true }); }
      if (p === "/admin/api/event-log-save") { try { return json({ ok: true, ...(await saveEventLog(env, d)) }); } catch (e) { return json({ ok: false, error: e.message }); } }
      if (p === "/admin/api/event-log-delete") { await deleteEventLog(env, d.id); return json({ ok: true }); }
      if (p === "/admin/api/event-goal") { await setTicketGoal(env, d.id, d.goal); return json({ ok: true }); }
      if (p === "/admin/api/reservation-delete") { await deleteReservation(env, d.id); return json({ ok: true }); }
      if (p === "/admin/api/media") return json(await importMedia(env, d.paths || []));
      if (p === "/admin/api/media-recover") return json(await recoverMedia(env, d.pages || []));
      if (p === "/admin/api/legacy") { await saveLegacy(env, d); return json({ ok: true }); }
      if (p === "/admin/api/message") { await messageAction(env, +d.id, String(d.action || "")); return json({ ok: true }); }
      if (p === "/admin/api/reply") { await replyToMessage(env, +d.id, d.body); return json({ ok: true }); }
      if (p === "/admin/api/empty") { await emptyBox(env, String(d.box || "")); return json({ ok: true }); }
      if (p === "/admin/api/cancel") { await cancel(env, +d.id); return json({ ok: true }); }
      if (p === "/admin/api/settings") {
        const map = { tz: "tz", windowDays: "window_days", minDays: "min_days", duration: "duration", buffer: "buffer", bookingCalendar: "booking_calendar", adminEmail: "admin_email" };
        for (const [k, key] of Object.entries(map)) if (d[k] !== undefined) await setSetting(env, key, String(d[k]).trim());
        if (d.hours) await setSetting(env, "hours", JSON.stringify(d.hours));
        if (d.busyCalendars) await setSetting(env, "busy_calendars", JSON.stringify(d.busyCalendars));
        return json({ ok: true });
      }
    }
    // the dashboard page itself
    if (p === "/admin/index.html") return Response.redirect(origin + "/admin/", 302);
    if (p === "/admin/") {
      // ask the static files for the folder URL itself, so no trailing-slash redirect happens
      const page = await env.ASSETS.fetch(new Request(origin + "/admin/", { headers: request.headers }));
      return new Response(page.body, { status: page.status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
    }
    if (p === "/admin/events.js" || p === "/admin/newsletter.js" || p === "/admin/advisor.js") {
      const js = await env.ASSETS.fetch(new Request(origin + p));
      return new Response(js.body, { status: js.status, headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store" } });
    }
    return json({ ok: false, error: "Not found" }, 404);
  } catch (e) {
    return json({ ok: false, error: e.message }, 500);
  }
}

// Google Analytics tag, added to the <head> of every public HTML page (never the admin dashboard).
// Visitors in the EEA, UK and Switzerland are measured without analytics cookies (no consent banner);
// ads features are off for everyone.
const CONSENT_REGIONS = ["AT","BE","BG","HR","CY","CZ","DK","EE","FI","FR","DE","GR","HU","IE","IT","LV","LT","LU","MT","NL","PL","PT","RO","SK","SI","ES","SE","IS","LI","NO","GB","CH"];
function gaTag(id) {
  return `<script async src="https://www.googletagmanager.com/gtag/js?id=${id}"></script>
<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}
gtag("consent","default",{ad_storage:"denied",ad_user_data:"denied",ad_personalization:"denied",analytics_storage:"granted"});
gtag("consent","default",{analytics_storage:"denied",region:${JSON.stringify(CONSENT_REGIONS)}});
gtag("js",new Date());gtag("config","${id}");</script>`;
}
function withAnalytics(response, env, path) {
  const id = env.GA_MEASUREMENT_ID;
  // No analytics on error pages (old deleted addresses would otherwise count as visits)
  if (!id || response.status >= 400 || path === "/admin" || path.startsWith("/admin/") || path.startsWith("/api/")) return response;
  if (!(response.headers.get("content-type") || "").includes("text/html")) return response;
  const tag = gaTag(id);
  return new HTMLRewriter().on("head", { element(el) { el.append(tag, { html: true }); } }).transform(response);
}

export default {
  // Every 5 minutes: send newsletter issues that were scheduled for now
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runScheduled(env).catch(e => console.log("scheduled send failed", e.message)));
    ctx.waitUntil(runAutomations(env).catch(e => console.log("automations failed", e.message)));
  },
  async fetch(request, env, ctx) {
    const response = await route(request, env, ctx);
    return withAnalytics(response, env, new URL(request.url).pathname);
  },
};

async function route(request, env, ctx) {
  {
    const url = new URL(request.url);
    const p = url.pathname;
    // One main address: other bubbleteaisland.com hostnames redirect to it (set CANONICAL_HOST in wrangler.jsonc)
    if (env.CANONICAL_HOST && url.hostname !== env.CANONICAL_HOST && /(^|\.)bubbleteaisland\.com$/.test(url.hostname))
      return Response.redirect(`https://${env.CANONICAL_HOST}${p}${url.search}`, 301);
    if (p === "/api/lclick" && request.method === "POST") {
      try { return await recordLinkEvent(request, env); } catch (e) { console.log("lclick", e.message); return new Response(null, { status: 204 }); }
    }
    if (p === "/api/contact") {
      if (request.method !== "POST") return json({ ok: false, error: "Use POST" }, 405);
      return contact(request, env);
    }
    // Consultation booking is paused (24 Dec 2026). To bring it back, set BOOKING_OPEN to "yes" in wrangler.jsonc
    // and restore the calendar on the contact page from commit 7f3837e.
    if (env.BOOKING_OPEN !== "yes" && p === "/api/slots") return json({ live: false });
    if (env.BOOKING_OPEN !== "yes" && p === "/api/book") return json({ ok: false, error: "Booking is paused. Please send us a message instead." }, 410);
    if (p === "/api/slots") {
      try { return json(await openSlots(env)); } catch (e) { return json({ live: false, error: "Booking is temporarily unavailable." }); }
    }
    if (p === "/api/book" && request.method === "POST") {
      const d = await request.json().catch(() => ({}));
      try { const r = await requestBooking(env, d, url.origin); return json(r, r.ok ? 200 : 400); }
      catch (e) { return json({ ok: false, error: "Booking failed. Please try again or use the message form." }, 500); }
    }
    if (p === "/api/subscribe" && request.method === "POST") {
      try { const r = await subscribe(env, await request.json(), request); return json(r, r.ok ? 200 : 400); }
      catch (e) { console.log("subscribe failed", e.message); return json({ ok: false, error: "Something went wrong. Please try again in a minute." }, 500); }
    }
    if (p === "/newsletter" || p === "/newsletter/") return Response.redirect(url.origin + "/#join", 301);
    if (p === "/newsletter/confirm") return confirmPage(env, url);
    if (p === "/newsletter/unsubscribe") return unsubscribePage(env, request, url);
    { const m = p.match(/^\/n\/o\/(\d+)\.gif$/); if (m) return trackOpen(env, m[1], url); }
    { const m = p.match(/^\/n\/c\/(\d+)$/); if (m) return trackClick(env, m[1], url); }
    if (p === "/api/brief") return briefApi(env);
    if (p === "/brief") return Response.redirect(url.origin + "/brief/", 301);
    if (p === "/brief/") return briefList(env);
    { const m = p.match(/^\/brief\/([a-z0-9-]+)\/?$/); if (m) { if (!p.endsWith("/")) return Response.redirect(url.origin + p + "/", 301); const r = await briefPage(env, m[1]); if (r) return r; } }
    if (p === "/api/ev-hit" && request.method === "POST") {
      try { await recordHit(env, request, await request.json()); } catch (e) {}
      return new Response(null, { status: 204 });
    }
    if (p === "/api/stripe-webhook" && request.method === "POST") return stripeWebhook(env, request, ctx);
    if (p === "/api/checkout" && request.method === "POST") {
      const d = await request.json().catch(() => ({}));
      try { return json(await startCheckout(env, d.slug, url.origin)); }
      catch (e) { console.log("checkout failed", e.message); return json({ ok: false, error: "Checkout is unavailable." }, 502); }
    }
    if (p === "/api/reserve" && request.method === "POST") {
      const d = await request.json().catch(() => ({}));
      try { const r = await reserveSeat(env, d, url.origin); return json(r, r.ok ? 200 : 400); }
      catch (e) { return json({ ok: false, error: "That didn't work. Please try again or write to us." }, 500); }
    }
    if (p === "/api/event-cover") return eventCover(env, url);
    if (p === "/api/our-events") return hostedApi(env);
    if (p === "/our-events") return Response.redirect(url.origin + "/our-events/", 301);
    if (p === "/our-events/") return hostedList(env);
    { const m = p.match(/^\/our-events\/([a-z0-9-]+)\/?$/);
      if (m) { if (!p.endsWith("/")) return Response.redirect(url.origin + p + "/" + url.search, 301); const r = await hostedPage(env, m[1], url); if (r) return r; } }
    { const m = p.match(/^\/media\/poster\/([a-z0-9-]+)$/); if (m) return servePoster(env, m[1]); }
    if (p === "/admin" || p.startsWith("/admin/")) return admin(request, env, url);

    if (p.startsWith("/web/image/") || p.startsWith("/unsplash/") || p.startsWith("/media/org/")) return (await serveMedia(env, p)) || env.ASSETS.fetch(request);
    // Files of the new site first; old Odoo addresses only when nothing matches
    const asset = await env.ASSETS.fetch(request);
    if (asset.status !== 404) return asset;
    const to = legacyRedirect(url);
    if (to) return Response.redirect(to.startsWith("http") ? to : url.origin + encodeURI(to), 301);
    const g = p.match(/^\/guides\/([^/]+)\/?$/);
    if (g) {
      const slug = decodeURIComponent(g[1]);
      if (!p.endsWith("/")) return Response.redirect(url.origin + p + "/", 301);
      const page = await renderLegacy(env, slug);
      if (page) return page;
    }
    // Pages that no longer exist: answer "410 Gone" so search engines drop them for good
    const h = new Headers(asset.headers); h.set("x-robots-tag", "noindex"); h.set("cache-control", "public, max-age=3600");
    return new Response(asset.body, { status: (asset.headers.get("content-type") || "").includes("text/html") ? 410 : 404, headers: h });
  }
}
