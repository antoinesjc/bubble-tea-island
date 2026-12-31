// Admin: AI advisor (Claude API, secret ANTHROPIC_API_KEY) and event automations.
// The advisor reads the events, ticket sales, visits and promotion log, and can add to-dos, notes and planned
// posts, draft newsletter issues, and prepare emails to ticket buyers. Nothing reaches guests or subscribers
// without Antoine clicking "Send" in the dashboard (table advisor_queue).
// Automations run from the cron: reminder and thank-you emails for buyers (prepared for approval),
// a Monday check-in email to Antoine, and alerts when an event is behind its ticket goal.
import { getSetting, setSetting } from "./store.js";
import { ticketSales } from "./sales.js";
import { eventStats } from "./evstats.js";
import { listEventLog, saveEventLog } from "./eventlog.js";
import { campaignSave, md } from "./newsletter.js";

const SITE = "https://www.bubbleteaisland.com";
const ADDRESS = "Polylocal OÜ, Ahtri tn 12, 15551 Tallinn, Estonia";
const tpe = () => new Date(Date.now() + 8 * 3600e3);
const today = () => tpe().toISOString().slice(0, 10);
const dayDiff = (a, b) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 864e5);
const addDays = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const longDate = d => new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const DEFAULT_AUTO = { reminder: true, reminder_days: 3, thanks: true, weekly: true, alerts: true };

// ---------- Claude ----------
async function claude(env, body) {
  if (!env.ANTHROPIC_API_KEY) throw new Error("The advisor isn't connected yet: add the ANTHROPIC_API_KEY secret in Cloudflare.");
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: env.ADVISOR_MODEL || "claude-sonnet-5-5", max_tokens: 2000, ...body }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("Claude: " + ((j.error && j.error.message) || r.status));
  return j;
}

const VOICE = `Bubble Tea Island is a hub for internationals in Taipei: an events calendar, its own ticketed events, jobs, guides and a newsletter. It's run by Antoine (Belgian, 6+ years in Taiwan, fluent Mandarin). Selling tickets to its own events is the main business.
Voice for anything written for the public: plain, practical, warm and honest, like a friend who has lived in Taipei for years. Sentence case. No em dashes (use commas, periods or parentheses). No hype words, no corporate filler, never invent facts, quotes, numbers or personal anecdotes. Public copy says "we" or stays neutral, never "I". Instagram is relaxed; LinkedIn is professional (company page posts Tuesdays 16:00); Facebook groups want a short, friendly, non-salesy post with the link.
Newsletter and email bodies use a light Markdown: blank line between paragraphs, "## " headings, "- " lists, **bold**, [text](https://link), and a button as a line on its own: [[Button text|https://link]].`;

// ---------- data the advisor sees (no buyer names or emails) ----------
async function snapshot(env, eventId) {
  const { results: evs } = await env.DB.prepare("SELECT * FROM hosted_events ORDER BY date").all();
  let sales = null; try { sales = await ticketSales(env); } catch (e) { sales = { error: e.message }; }
  let st = {}; try { st = await eventStats(env); } catch {}
  const subs = await env.DB.prepare("SELECT SUM(brief=1 AND bounced=0) AS newsletter, SUM(events=1 AND removed=0) AS event_list FROM subscribers").first().catch(() => ({}));
  const t = today();
  const events = [];
  for (const e of evs) {
    if ((e.end_date || e.date) < addDays(t, -30) && e.id !== eventId) continue;
    const s = sales && sales.events ? sales.events.find(x => x.id === e.id) : null;
    const byDay = {};
    if (s && s.buyers) for (const b of s.buyers) { if (b.refunded && b.refunded >= b.amount) continue; const d = new Date((b.at + 8 * 3600) * 1000).toISOString().slice(0, 10); byDay[d] = (byDay[d] || 0) + b.qty; }
    const log = await listEventLog(env, e.id);
    const res = await env.DB.prepare("SELECT COUNT(*) n FROM reservations WHERE event_id=?").bind(e.id).first().catch(() => ({ n: 0 }));
    const v = st[e.slug] || {};
    const goal = e.ticket_goal || (s && s.limit) || 0;
    const sold = s && s.linked ? s.tickets : 0;
    events.push({
      id: e.id, title: e.title, date: e.date, start_time: e.start_time, venue: e.venue, address: e.address, status: e.status, page: `${SITE}/our-events/${e.slug}/`,
      price: e.price, door_price: e.door_price, summary: e.summary, description: e.id === eventId ? (e.body || "").slice(0, 3000) : undefined,
      days_until: dayDiff(t, e.date), ticket_goal: goal, sold_out: !!e.sold_out, registration: e.reg_type,
      sales: s ? (s.linked ? { tickets: sold, orders: s.orders, gross: s.gross / 100, refunded: s.refunded / 100, currency: s.currency, tickets_by_day: byDay } : "Stripe link not found") : sales && sales.error ? "Stripe error: " + sales.error : "no Stripe sales",
      pay_at_door_reservations: res.n,
      event_page: { visitors: v.visitors || 0, views: v.views || 0, ticket_clicks: v.clicks || 0, people_who_clicked: v.clickers || 0, sources: v.sources || [], visitors_by_day: v.days || [] },
      promotion_log: log.filter(x => x.kind === "promo").map(x => ({ id: x.id, day: x.day, channel: x.channel, where: x.place, status: x.status, remarks: x.body, url: x.url })),
      todos: log.filter(x => x.kind === "task").map(x => ({ id: x.id, text: x.body, due: x.day, done: !!x.done })),
      notes: log.filter(x => x.kind === "note").map(x => ({ at: x.created_at, text: x.body })),
      costs_ntd: log.filter(x => x.kind === "cost").map(x => ({ what: x.place, amount: x.amount })),
    });
  }
  return { today_taipei: t, weekday: tpe().toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "long" }), subscribers: subs, events };
}

// ---------- tools ----------
const TOOLS = [
  { name: "add_todo", description: "Add a to-do to an event's dashboard.", input_schema: { type: "object", properties: { event_id: { type: "integer" }, text: { type: "string" }, due: { type: "string", description: "YYYY-MM-DD, optional" } }, required: ["event_id", "text"] } },
  { name: "add_note", description: "Add a note to an event's dashboard.", input_schema: { type: "object", properties: { event_id: { type: "integer" }, text: { type: "string" } }, required: ["event_id", "text"] } },
  { name: "plan_promo", description: "Add a planned promotion (a post, group, partner or channel to use on a given day) to an event's promotion log. Use it to build a promotion plan.", input_schema: { type: "object", properties: { event_id: { type: "integer" }, channel: { type: "string", enum: ["Instagram", "Facebook group", "Facebook page", "LinkedIn", "Threads", "LINE group", "WhatsApp group", "Newsletter", "Meetup", "Luma / Accupass", "Partner organisation", "Discord", "Reddit", "Email", "Flyer or poster", "Word of mouth", "Other"] }, where: { type: "string", description: "Group, page or partner name" }, day: { type: "string", description: "YYYY-MM-DD" }, remarks: { type: "string", description: "What to post or say, briefly" } }, required: ["event_id", "channel", "day"] } },
  { name: "draft_newsletter", description: "Save a newsletter issue as a draft in the dashboard's Newsletter section. It is NOT sent; Antoine reviews and sends it himself.", input_schema: { type: "object", properties: { subject: { type: "string" }, preheader: { type: "string" }, body: { type: "string", description: "Light Markdown body" }, audience: { type: "string", enum: ["brief", "events", "all"], description: "brief = newsletter subscribers, events = people who asked to hear about our events, all = both" } }, required: ["subject", "body"] } },
  { name: "prepare_buyer_email", description: "Prepare an email to everyone who bought a ticket for an event (and optionally pay-at-the-door reservations). It waits in the approval queue; nothing is sent until Antoine clicks Send. Use {first_name} for the person's first name.", input_schema: { type: "object", properties: { event_id: { type: "integer" }, subject: { type: "string" }, body: { type: "string", description: "Light Markdown body, starts with a greeting like 'Hi {first_name},'" }, include_door: { type: "boolean" } }, required: ["event_id", "subject", "body"] } },
];

async function runTool(env, name, a) {
  if (name === "add_todo") { const r = await saveEventLog(env, { kind: "task", event_id: a.event_id, body: a.text, day: a.due }); return { ok: true, id: r.id, label: "Added to-do: " + a.text, event_id: a.event_id }; }
  if (name === "add_note") { await saveEventLog(env, { kind: "note", event_id: a.event_id, body: a.text }); return { ok: true, label: "Added a note", event_id: a.event_id }; }
  if (name === "plan_promo") { await saveEventLog(env, { kind: "promo", status: "planned", event_id: a.event_id, channel: a.channel, place: a.where, day: a.day, body: a.remarks }); return { ok: true, label: `Planned: ${a.channel}${a.where ? " (" + a.where + ")" : ""}, ${a.day}`, event_id: a.event_id }; }
  if (name === "draft_newsletter") { const r = await campaignSave(env, { subject: a.subject, preheader: a.preheader || "", body: a.body, audience: a.audience || "brief" }); return { ok: true, id: r.id, label: "Newsletter draft saved: " + a.subject, link: "newsletter" }; }
  if (name === "prepare_buyer_email") {
    const e = await env.DB.prepare("SELECT id FROM hosted_events WHERE id=?").bind(+a.event_id || 0).first();
    if (!e) return { ok: false, error: "No such event" };
    const r = await env.DB.prepare("INSERT INTO advisor_queue (kind, event_id, title, subject, body, source, meta) VALUES ('buyer_email',?,?,?,?,'advisor',?)")
      .bind(e.id, "Email to ticket buyers", String(a.subject || "").slice(0, 200), String(a.body || ""), JSON.stringify({ include_door: !!a.include_door })).run();
    return { ok: true, id: r.meta.last_row_id, label: "Email to buyers ready for your approval: " + a.subject, event_id: e.id, queue: true };
  }
  return { ok: false, error: "Unknown tool" };
}

// ---------- chat ----------
async function loadChat(env, scope) {
  const r = await env.DB.prepare("SELECT messages FROM advisor_chats WHERE scope=?").bind(scope).first();
  try { return r ? JSON.parse(r.messages) : []; } catch { return []; }
}
async function saveChat(env, scope, msgs) {
  await env.DB.prepare("INSERT INTO advisor_chats (scope, messages, updated_at) VALUES (?,?,datetime('now')) ON CONFLICT(scope) DO UPDATE SET messages=excluded.messages, updated_at=excluded.updated_at")
    .bind(scope, JSON.stringify(msgs.slice(-40))).run();
}
const scopeEvent = scope => { const m = /^event:(\d+)$/.exec(scope || ""); return m ? +m[1] : null; };

export async function advisorState(env, scope) {
  scope = scope || "general";
  const ev = scopeEvent(scope);
  const q = await env.DB.prepare(`SELECT q.*, e.title AS event_title FROM advisor_queue q LEFT JOIN hosted_events e ON e.id=q.event_id WHERE q.status='pending' ${ev ? "AND q.event_id=" + ev : ""} ORDER BY q.id DESC`).all();
  const rep = await env.DB.prepare(`SELECT * FROM advisor_reports ${ev ? "WHERE event_id=" + ev : ""} ORDER BY id DESC LIMIT 12`).all();
  let auto = DEFAULT_AUTO; try { auto = { ...DEFAULT_AUTO, ...JSON.parse(await getSetting(env, "advisor_auto", "{}")) }; } catch {}
  return { configured: !!env.ANTHROPIC_API_KEY, messages: await loadChat(env, scope), queue: q.results, reports: rep.results, auto, admin_email: await getSetting(env, "admin_email") };
}

export async function advisorChat(env, d) {
  const scope = /^(general|event:\d+)$/.test(d.scope || "") ? d.scope : "general";
  const text = String(d.text || "").trim().slice(0, 4000);
  if (!text) throw new Error("Write a question first.");
  const eventId = scopeEvent(scope);
  const history = await loadChat(env, scope);
  const snap = await snapshot(env, eventId);
  const system = `You are the business advisor inside Bubble Tea Island's private dashboard, talking with Antoine. Be concrete and brief: lead with the answer, then a short list of actions. Base every claim on the data below; say when data is missing instead of guessing. Plain text with simple Markdown (short paragraphs, "- " lists, **bold**). No em dashes.
When Antoine asks you to do something you have a tool for, do it with the tool rather than only describing it. You may add to-dos, notes and planned promotions freely. Newsletter issues are only saved as drafts, and emails to buyers only go to the approval queue: say so when you prepare one. You cannot post on social media; write the post text in your reply instead, ready to copy.
${eventId ? `This conversation is about event id ${eventId}.` : "This is the general conversation, about all events and the business."}

${VOICE}

DATA (live, ${snap.today_taipei}, ${snap.weekday}, Taipei time):
${JSON.stringify(snap)}`;
  const convo = history.map(m => ({ role: m.role, content: m.role === "assistant" && m.actions && m.actions.length ? m.content + "\n\n[Done in the dashboard: " + m.actions.map(a => a.label).join("; ") + "]" : m.content }));
  convo.push({ role: "user", content: text });
  const actions = [];
  let reply = "";
  for (let i = 0; i < 8; i++) {
    const r = await claude(env, { system, messages: convo, tools: TOOLS });
    const said = r.content.filter(c => c.type === "text").map(c => c.text).join("\n").trim();
    if (said) reply = reply ? reply + "\n\n" + said : said;
    const uses = r.content.filter(c => c.type === "tool_use");
    if (r.stop_reason !== "tool_use" || !uses.length) break;
    convo.push({ role: "assistant", content: r.content });
    const results = [];
    for (const u of uses) {
      let out; try { out = await runTool(env, u.name, u.input || {}); } catch (e) { out = { ok: false, error: e.message }; }
      if (out.ok) actions.push({ label: out.label, link: out.link || null, event_id: out.event_id || null, queue: !!out.queue });
      results.push({ type: "tool_result", tool_use_id: u.id, content: JSON.stringify(out), ...(out.ok ? {} : { is_error: true }) });
    }
    convo.push({ role: "user", content: results });
  }
  const msgs = [...history, { role: "user", content: text, at: new Date().toISOString() }, { role: "assistant", content: reply || "Done.", actions, at: new Date().toISOString() }];
  await saveChat(env, scope, msgs);
  return { reply, actions, messages: msgs };
}

export async function advisorReset(env, d) { await env.DB.prepare("DELETE FROM advisor_chats WHERE scope=?").bind(String(d.scope || "general")).run(); return {}; }

// ---------- approval queue: emails to buyers ----------
async function recipients(env, eventId, includeDoor) {
  const sales = await ticketSales(env);
  const s = sales.events && sales.events.find(x => x.id === eventId && x.linked);
  const list = new Map();
  for (const b of (s && s.buyers) || []) if (b.email && !(b.refunded && b.refunded >= b.amount)) list.set(b.email.toLowerCase(), { email: b.email, name: b.name });
  if (includeDoor) {
    const { results } = await env.DB.prepare("SELECT name, email FROM reservations WHERE event_id=?").bind(eventId).all();
    for (const r of results) if (!list.has(r.email.toLowerCase())) list.set(r.email.toLowerCase(), { email: r.email, name: r.name });
  }
  return [...list.values()];
}
const MAILSTYLE = { p: "margin:0 0 16px;font:16px/1.6 Arial,Helvetica,sans-serif;color:#2b2f33", a: "color:#41754e;text-decoration:underline",
  h1: "margin:22px 0 10px;font:bold 24px/1.25 Arial,Helvetica,sans-serif;color:#1d2124", h2: "margin:22px 0 10px;font:bold 20px/1.3 Arial,Helvetica,sans-serif;color:#1d2124",
  h3: "margin:18px 0 8px;font:bold 17px/1.35 Arial,Helvetica,sans-serif;color:#41754e", ul: "margin:0 0 16px;padding-left:22px;font:16px/1.6 Arial,Helvetica,sans-serif;color:#2b2f33",
  li: "margin:0 0 6px", hr: "border:0;border-top:1px solid #ece6df;margin:24px 0", img: "max-width:100%;height:auto;border-radius:10px;display:block",
  btn: "display:inline-block;background:#41754e;color:#ffffff;text-decoration:none;font:bold 15px Arial,Helvetica,sans-serif;padding:12px 22px;border-radius:999px" };
function guestMail(body) {
  return `<!doctype html><html><body style="margin:0;background:#f7f2ec"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f2ec"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:14px"><tr><td style="padding:26px 28px 6px"><img src="${SITE}/img/logo-email.png" width="140" height="60" alt="Bubble Tea Island" style="display:block;border:0"></td></tr>
<tr><td style="padding:10px 28px 18px">${md(body, MAILSTYLE)}</td></tr></table>
<p style="font:12px Arial,Helvetica,sans-serif;color:#8a8a8a;margin:16px 0 0">You get this because you have a ticket for a Bubble Tea Island event.<br>${ADDRESS}</p></td></tr></table></body></html>`;
}
async function resendSend(env, payload, idem) {
  if (!env.RESEND_API_KEY) throw new Error("Email sending isn't set up (RESEND_API_KEY).");
  const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { authorization: "Bearer " + env.RESEND_API_KEY, "content-type": "application/json", ...(idem ? { "idempotency-key": idem } : {}) }, body: JSON.stringify(payload) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.message || "Resend error " + r.status);
  return j;
}

export async function queueRecipients(env, d) {
  const item = await env.DB.prepare("SELECT * FROM advisor_queue WHERE id=?").bind(+d.id || 0).first();
  if (!item) throw new Error("Not found.");
  const meta = JSON.parse(item.meta || "{}");
  const list = await recipients(env, item.event_id, meta.include_door);
  return { count: list.length };
}
export async function queueSave(env, d) {
  const item = await env.DB.prepare("SELECT * FROM advisor_queue WHERE id=? AND status='pending'").bind(+d.id || 0).first();
  if (!item) throw new Error("This email isn't waiting any more.");
  const meta = { ...JSON.parse(item.meta || "{}"), include_door: !!d.include_door };
  await env.DB.prepare("UPDATE advisor_queue SET subject=?, body=?, meta=? WHERE id=?").bind(String(d.subject || "").slice(0, 200), String(d.body || ""), JSON.stringify(meta), item.id).run();
  return {};
}
export async function queueDismiss(env, d) { await env.DB.prepare("UPDATE advisor_queue SET status='dismissed', done_at=datetime('now') WHERE id=? AND status='pending'").bind(+d.id || 0).run(); return {}; }
export async function queueSend(env, d) {
  if (d.subject !== undefined) await queueSave(env, d);
  const item = await env.DB.prepare("SELECT * FROM advisor_queue WHERE id=? AND status='pending'").bind(+d.id || 0).first();
  if (!item) throw new Error("This email was already sent or dismissed.");
  if (!item.subject.trim() || !item.body.trim()) throw new Error("The email needs a subject and a message.");
  const meta = JSON.parse(item.meta || "{}");
  const list = await recipients(env, item.event_id, meta.include_door);
  if (!list.length) throw new Error("Nobody to send it to yet: this event has no buyers.");
  await env.DB.prepare("UPDATE advisor_queue SET status='sending' WHERE id=?").bind(item.id).run();
  const replyTo = (await getSetting(env, "nl_reply_to")) || (await getSetting(env, "admin_email"));
  let sent = 0; const failed = [];
  for (const p of list) {
    const first = (p.name || "").trim().split(/\s+/)[0] || "there";
    const body = item.body.replace(/\{first_name\}/g, first);
    try {
      await resendSend(env, { from: "Bubble Tea Island <contact@bubbleteaisland.com>", to: [p.email], ...(replyTo ? { reply_to: replyTo } : {}), subject: item.subject.replace(/\{first_name\}/g, first), html: guestMail(body),
        text: body.replace(/\[\[([^|\]]+)\|([^\]]+)\]\]/g, "$1: $2").replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)").replace(/\*\*/g, "") + "\n\n" + ADDRESS }, `q${item.id}-${p.email.toLowerCase()}`);
      sent++;
    } catch (e) { failed.push(p.email + ": " + e.message); }
  }
  await env.DB.prepare("UPDATE advisor_queue SET status='sent', done_at=datetime('now'), result=? WHERE id=?").bind(`Sent to ${sent} of ${list.length}` + (failed.length ? ". Failed: " + failed.join("; ").slice(0, 500) : ""), item.id).run();
  return { sent, failed: failed.length };
}

// ---------- automations ----------
export async function autoSave(env, d) {
  const a = { reminder: !!d.reminder, reminder_days: Math.min(14, Math.max(1, +d.reminder_days || 3)), thanks: !!d.thanks, weekly: !!d.weekly, alerts: !!d.alerts };
  await setSetting(env, "advisor_auto", JSON.stringify(a)); return { auto: a };
}
export async function reportRead(env, d) { await env.DB.prepare("UPDATE advisor_reports SET read_at=datetime('now') WHERE id=?").bind(+d.id || 0).run(); return {}; }

async function once(env, key) { if (await getSetting(env, "auto:" + key)) return false; await setSetting(env, "auto:" + key, new Date().toISOString()); return true; }
async function notifyAdmin(env, subject, bodyMd) {
  const to = await getSetting(env, "admin_email"); if (!to || !env.RESEND_API_KEY) return;
  await resendSend(env, { from: "Bubble Tea Island dashboard <contact@bubbleteaisland.com>", to: [to], subject, html: guestMail(bodyMd).replace("You get this because you have a ticket for a Bubble Tea Island event.<br>", "Sent by your Bubble Tea Island dashboard.<br>"), text: bodyMd });
}
async function addReport(env, kind, eventId, title, body) {
  await env.DB.prepare("INSERT INTO advisor_reports (kind, event_id, title, body) VALUES (?,?,?,?)").bind(kind, eventId, title, body).run();
}
function reminderBody(e) {
  return `Hi {first_name},

See you on **${longDate(e.date)}**${e.start_time ? " at " + e.start_time : ""} for ${e.title}!

- **Where:** ${[e.venue, e.address].filter(Boolean).join(", ") || "see the event page"}${e.map_url ? `\n- **Map:** [Open in Google Maps](${e.map_url})` : ""}
- **Your ticket:** your confirmation email is your ticket. Your name on the list is enough at the door.

Food allergies, or can't make it any more? Just reply to this email and let us know.

[[Event details|${SITE}/our-events/${e.slug}/]]

See you soon,
Bubble Tea Island`;
}
function thanksBody(e, next) {
  return `Hi {first_name},

Thank you for coming to ${e.title}! We hope you had a great time and met some good people.

We'd love to hear what you thought: what you liked, and what we should change next time. Just reply to this email, even a line helps.
${next ? `\nOur next event is **${next.title}** on ${longDate(next.date)}.\n\n[[See the next event|${SITE}/our-events/${next.slug}/]]\n` : `\nTo hear about the next one, keep an eye on the [events calendar](${SITE}/events/).\n`}
Thanks again,
Bubble Tea Island`;
}

async function weeklyCheckin(env) {
  const snap = await snapshot(env, null);
  const up = snap.events.filter(e => e.days_until >= 0);
  let body;
  if (!up.length) body = "No upcoming events are in the dashboard. A good week to plan the next one.";
  else if (env.ANTHROPIC_API_KEY) {
    const r = await claude(env, { max_tokens: 1200, system: `You write Antoine's Monday check-in for Bubble Tea Island's events. For each upcoming event: tickets vs goal and pace, what seems to be working (promotion log vs sales and visits), and 3 to 5 concrete things to do this week with suggested days. End with one line on the most important thing. Light Markdown ("## " per event, "- " lists, **bold**). Brief, direct, no em dashes, no invented facts.\n\n${VOICE}`,
      messages: [{ role: "user", content: "Data: " + JSON.stringify(snap) }] });
    body = r.content.filter(c => c.type === "text").map(c => c.text).join("\n").trim();
  } else body = up.map(e => `## ${e.title}\n\n- ${e.days_until} days to go\n- Tickets: ${typeof e.sales === "object" ? e.sales.tickets : 0}${e.ticket_goal ? " of " + e.ticket_goal : ""}\n- Page visitors: ${e.event_page.visitors}`).join("\n\n");
  const title = "Monday check-in, " + longDate(snap.today_taipei);
  await addReport(env, "weekly", null, title, body);
  await notifyAdmin(env, title, body + `\n\n[[Open the dashboard|${SITE}/admin/#advisor]]`);
  return { title };
}
export async function runWeeklyNow(env) { return weeklyCheckin(env); }

async function lowSalesCheck(env) {
  const snap = await snapshot(env, null);
  for (const e of snap.events) {
    if (e.status !== "published" || e.registration !== "stripe" || !e.ticket_goal || e.days_until < 2 || e.days_until > 45 || typeof e.sales !== "object") continue;
    const ev = await env.DB.prepare("SELECT created_at FROM hosted_events WHERE id=?").bind(e.id).first();
    const start = (ev && ev.created_at || "").slice(0, 10) || addDays(e.date, -30);
    const total = Math.max(21, dayDiff(start, e.date)), elapsed = Math.max(0, total - e.days_until);
    const expected = e.ticket_goal * elapsed / total, sold = e.sales.tickets;
    if (elapsed < 7 || sold >= expected * 0.75) continue;
    const last = await getSetting(env, "auto:alert-last:" + e.id);
    if (last && Date.now() - Date.parse(last) < 3 * 864e5) continue;
    await setSetting(env, "auto:alert-last:" + e.id, new Date().toISOString());
    let tips = "";
    if (env.ANTHROPIC_API_KEY) {
      const r = await claude(env, { max_tokens: 700, system: `In 4 to 6 short bullet points, tell Antoine what to do in the next 3 days to catch up on ticket sales for this event. Use the promotion log, visits and sources. Concrete (which channel, which group, what to say), no em dashes, no invented facts.\n\n${VOICE}`,
        messages: [{ role: "user", content: JSON.stringify(e) }] });
      tips = r.content.filter(c => c.type === "text").map(c => c.text).join("\n").trim();
    }
    const title = `${e.title} is behind its goal`;
    const body = `**${sold} of ${e.ticket_goal} tickets** sold with ${e.days_until} days to go. At a steady pace you'd be around ${Math.round(expected)} by now.\n\n${tips}`;
    await addReport(env, "alert", e.id, title, body);
    await notifyAdmin(env, title, body + `\n\n[[Open the event dashboard|${SITE}/admin/#events/${e.id}]]`);
  }
}

export async function runAutomations(env) {
  const now = tpe(), hour = now.getUTCHours(), t = today();
  const slot = t + "T" + hour;
  if ((await getSetting(env, "auto:last-slot")) === slot) return;
  await setSetting(env, "auto:last-slot", slot);
  let auto = DEFAULT_AUTO; try { auto = { ...DEFAULT_AUTO, ...JSON.parse(await getSetting(env, "advisor_auto", "{}")) }; } catch {}
  const { results: evs } = await env.DB.prepare("SELECT * FROM hosted_events WHERE status='published' ORDER BY date").all();
  if (hour >= 9) for (const e of evs) {
    if (e.reg_type !== "stripe" && !e.door_price) continue;
    const left = dayDiff(t, e.date);
    if (auto.reminder && left >= 1 && left <= auto.reminder_days && await once(env, "reminder:" + e.id)) {
      await env.DB.prepare("INSERT INTO advisor_queue (kind, event_id, title, subject, body, source, meta) VALUES ('buyer_email',?,?,?,?,'auto-reminder',?)")
        .bind(e.id, "Reminder before the event", `See you ${left === 1 ? "tomorrow" : "on " + longDate(e.date).split(" ")[0]}: ${e.title}`, reminderBody(e), JSON.stringify({ include_door: !!e.door_price })).run();
      await notifyAdmin(env, `Reminder email ready to approve: ${e.title}`, `A reminder for everyone with a ticket for **${e.title}** (${longDate(e.date)}) is ready. Check it and click Send.\n\n[[Review and send|${SITE}/admin/#events/${e.id}]]`);
    }
    if (auto.thanks && dayDiff(e.end_date || e.date, t) === 1 && hour >= 10 && await once(env, "thanks:" + e.id)) {
      const next = evs.find(x => x.date > t && x.id !== e.id);
      await env.DB.prepare("INSERT INTO advisor_queue (kind, event_id, title, subject, body, source, meta) VALUES ('buyer_email',?,?,?,?,'auto-thanks',?)")
        .bind(e.id, "Thank-you after the event", `Thanks for coming to ${e.title}`, thanksBody(e, next), JSON.stringify({ include_door: !!e.door_price })).run();
      await notifyAdmin(env, `Thank-you email ready to approve: ${e.title}`, `A thank-you email for the guests of **${e.title}** is ready. Check it and click Send.\n\n[[Review and send|${SITE}/admin/#events/${e.id}]]`);
    }
  }
  if (auto.weekly && now.getUTCDay() === 1 && hour >= 9 && await once(env, "weekly:" + t)) await weeklyCheckin(env).catch(e => console.log("weekly failed", e.message));
  if (auto.alerts && hour === 10) await lowSalesCheck(env).catch(e => console.log("alerts failed", e.message));
}
