// Newsletter on our own site (replaces Substack): subscribers in D1 (table subscribers, flag "brief"),
// issues in campaigns, one row per recipient in sends. Email goes out through Resend (secret RESEND_API_KEY).
// Opens and clicks are counted first-party: a tiny image and signed redirect links in each email.
import { getSetting, setSetting } from "./store.js";
import { PAGE } from "./page_template.js";

const SITE = "https://www.bubbleteaisland.com";
const ADDRESS = "Polylocal OÜ, Ahtri tn 12, 15551 Tallinn, Estonia";
const iso = d => d.toISOString().slice(0, 19).replace("T", " ");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const okEmail = e => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && e.length <= 200;
const token = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, "0")).join("");
const slugify = s => String(s).toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 70);

async function settings(env) {
  return {
    from_name: await getSetting(env, "nl_from_name", "Bubble Tea Island"),
    from_email: await getSetting(env, "nl_from_email", "brief@bubbleteaisland.com"),
    reply_to: await getSetting(env, "nl_reply_to", ""),
  };
}
async function secret(env) {
  let s = await getSetting(env, "nl_secret");
  if (!s) { s = token() + token(); await setSetting(env, "nl_secret", s); }
  return s;
}
async function sign(env, msg) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(await secret(env)), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].slice(0, 10).map(b => b.toString(16).padStart(2, "0")).join("");
}

// ---------- writing format: a light Markdown ----------
// # / ## / ### headings, blank line between paragraphs, "- " lists, "1. " lists, **bold**, *italic*,
// [text](https://link), ![alt](https://image), [[Button text|https://link]], --- for a divider
export function md(src, S) {
  const inline = t => esc(t)
    .replace(/!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/g, (_, a, u) => `<img src="${u}" alt="${a}" style="${S.img}">`)
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|\/[^\s)]*)\)/g, (_, t, u) => `<a href="${u.startsWith("/") ? SITE + u : u}" style="${S.a}">${t}</a>`)
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>")
    .replace(/(^|\s)(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g, (_, p, u) => `${p}<a href="${u}" style="${S.a}">${u}</a>`);
  return String(src || "").replace(/\r/g, "").trim().split(/\n\s*\n/).map(block => {
    const b = block.trim(), lines = b.split("\n").map(l => l.trim());
    let m;
    if ((m = b.match(/^(#{1,3})\s+(.+)$/))) return `<h${m[1].length + 1} style="${S["h" + m[1].length]}">${inline(m[2])}</h${m[1].length + 1}>`;
    if (b === "---") return `<hr style="${S.hr}">`;
    if ((m = b.match(/^\[\[([^|\]]+)\|([^\]]+)\]\]$/))) return `<p style="${S.p}"><a href="${esc(m[2].startsWith("/") ? SITE + m[2] : m[2])}" ${S.btn ? `style="${S.btn}"` : 'class="pill big"'}>${esc(m[1])}</a></p>`;
    if (lines.every(l => /^[-•*]\s+/.test(l))) return `<ul style="${S.ul}">${lines.map(l => `<li style="${S.li}">${inline(l.replace(/^[-•*]\s+/, ""))}</li>`).join("")}</ul>`;
    if (lines.every(l => /^\d+[.)]\s+/.test(l))) return `<ol style="${S.ul}">${lines.map(l => `<li style="${S.li}">${inline(l.replace(/^\d+[.)]\s+/, ""))}</li>`).join("")}</ol>`;
    if (lines.length === 1 && /^!\[[^\]]*\]\([^)]+\)$/.test(b)) return `<p style="${S.p}">${inline(b)}</p>`;
    return `<p style="${S.p}">${lines.map(inline).join("<br>")}</p>`;
  }).join("\n");
}
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const MAIL = {
  p: `margin:0 0 16px;font:16px/1.65 ${FONT};color:#2b2f33`, a: "color:#41754e;text-decoration:underline",
  h1: `margin:28px 0 12px;font:700 26px/1.25 ${FONT};color:#1d2124`, h2: `margin:26px 0 10px;font:700 21px/1.3 ${FONT};color:#1d2124`,
  h3: `margin:22px 0 8px;font:700 17px/1.35 ${FONT};color:#41754e`, ul: `margin:0 0 16px;padding-left:22px;font:16px/1.65 ${FONT};color:#2b2f33`,
  li: "margin:0 0 6px", hr: "border:0;border-top:1px solid #ece6df;margin:28px 0", img: "max-width:100%;height:auto;border-radius:10px;display:block",
  btn: `display:inline-block;background:#41754e;color:#ffffff;text-decoration:none;font:600 16px ${FONT};padding:13px 26px;border-radius:999px`,
};
const WEB = { p: "", a: "", h1: "", h2: "", h3: "", ul: "", li: "", hr: "", img: "", btn: "" };

function wrapEmail({ subject, preheader, body, footer }) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#f6f3ee">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preheader || "")}&nbsp;&#8204;&nbsp;&#8204;&nbsp;&#8204;&nbsp;&#8204;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f3ee"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:620px;background:#ffffff;border-radius:16px">
<tr><td style="padding:30px 34px 26px">${body}</td></tr></table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:620px"><tr><td align="center" style="padding:22px 34px 0"><a href="${SITE}/"><img src="${SITE}/img/logo-email-t.png" width="94" height="40" alt="Bubble Tea Island" style="display:block;border:0;width:94px;height:auto;margin:0 auto"></a></td></tr>
<tr><td style="padding:10px 34px 20px;font:13px/1.6 ${FONT};color:#7a746d;text-align:center">${footer}</td></tr></table>
</td></tr></table></body></html>`;
}
const plain = s => String(s || "").replace(/\[\[([^|\]]+)\|([^\]]+)\]\]/g, "$1: $2").replace(/!\[[^\]]*\]\([^)]+\)/g, "")
  .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)").replace(/\*\*([^*]+)\*\*/g, "$1").replace(/^#{1,3}\s+/gm, "").trim();

// Build the email for one recipient. sendId=null for previews and tests (no tracking).
async function render(env, c, sub, sendId) {
  let body = md(c.body, MAIL);
  const unsub = sub && sub.token ? `${SITE}/newsletter/unsubscribe?t=${sub.token}` : `${SITE}/#join`;
  if (sendId) {
    const links = new Map();
    for (const m of body.matchAll(/href="([^"]+)"/g)) links.set(m[1], null);
    for (const u of links.keys()) links.set(u, `${SITE}/n/c/${sendId}?u=${encodeURIComponent(u)}&k=${await sign(env, sendId + "|" + u)}`);
    body = body.replace(/href="([^"]+)"/g, (_, u) => `href="${links.get(u)}"`);
    body += `<img src="${SITE}/n/o/${sendId}.gif?k=${await sign(env, sendId + "|o")}" width="1" height="1" alt="" style="display:block;border:0;width:1px;height:1px">`;
  }
  const footer = `You get this because you subscribed to the Bubble Tea Island newsletter from Bubble Tea Island.<br>
<a href="${unsub}" style="color:#7a746d">Unsubscribe</a> · ${c.slug && c.archive ? `<a href="${SITE}/brief/${c.slug}/" style="color:#7a746d">Read it on the web</a> · ` : ""}<a href="${SITE}/" style="color:#7a746d">bubbleteaisland.com</a><br>${ADDRESS}`;
  return {
    html: wrapEmail({ subject: c.subject, preheader: c.preheader, body, footer }),
    text: plain(c.body) + `\n\n---\nUnsubscribe: ${unsub}\n${ADDRESS}`,
    unsub,
  };
}

async function resend(env, path, payload, idem) {
  if (!env.RESEND_API_KEY) throw new Error("Email sending isn't set up yet: the RESEND_API_KEY secret is missing.");
  const r = await fetch("https://api.resend.com" + path, {
    method: "POST", headers: { authorization: "Bearer " + env.RESEND_API_KEY, "content-type": "application/json", ...(idem ? { "idempotency-key": idem } : {}) },
    body: JSON.stringify(payload),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("Resend: " + (j.message || r.status));
  return j;
}
async function fromLine(env) {
  const s = await settings(env);
  return { from: `${s.from_name} <${s.from_email}>`, ...(s.reply_to ? { reply_to: s.reply_to } : {}) };
}
async function sendOne(env, msg) { return resend(env, "/emails", { ...(await fromLine(env)), ...msg }); }

// ---------- public: sign up, confirm, unsubscribe ----------
export async function subscribe(env, d, request) {
  if (d.website) return { ok: true }; // honeypot
  const email = String(d.email || "").trim().toLowerCase(), name = String(d.name || "").trim().slice(0, 120);
  if (!okEmail(email)) return { ok: false, error: "Please enter a valid email address." };
  const cur = await env.DB.prepare("SELECT id, brief, token, pending FROM subscribers WHERE email=?").bind(email).first();
  if (cur && cur.brief) return { ok: true, already: true };
  // Single opt-in (Dec 2026): signing up subscribes straight away, no confirmation email
  const now = iso(new Date());
  if (cur) await env.DB.prepare("UPDATE subscribers SET brief=1, removed=0, removed_at='', pending='', consent_at=?, source=CASE WHEN source='' THEN 'website' ELSE source END, token=CASE WHEN token='' OR token IS NULL THEN ? ELSE token END, name=CASE WHEN name='' THEN ? ELSE name END WHERE id=?").bind(now, token(), name, cur.id).run();
  else await env.DB.prepare("INSERT INTO subscribers (email,name,source,consent_at,brief,events,token,pending,removed,country) VALUES (?,?,?,?,1,0,?,'',0,?)")
    .bind(email, name, "website", now, token(), (request.cf && request.cf.country) || "").run();
  return { ok: true, subscribed: true };
}

function msgPage(title, html) {
  const body = `<section style="padding:80px 0 100px"><div class="wrap" style="max-width:640px"><h1 style="font:700 40px/1.15 Poppins,sans-serif;margin:0 0 16px">${title}</h1>${html}</div></section>`;
  return new Response(PAGE.replace("{{TITLE}}", esc(title) + " · Bubble Tea Island").replace(/\{\{DESC\}\}/g, "Bubble Tea Island newsletter newsletter").replace("{{OG}}", '<meta name="robots" content="noindex">').replace("{{BODY}}", body),
    { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}
const P = s => `<p style="font-size:18px;color:#4a4f54;margin:0 0 18px">${s}</p>`;

export async function confirmPage(env, url) {
  const t = url.searchParams.get("t") || "";
  const s = /^[0-9a-f]{32}$/.test(t) && await env.DB.prepare("SELECT id, brief FROM subscribers WHERE token=?").bind(t).first();
  if (!s) return msgPage("This link doesn't work", P("It may be old or incomplete. You can <a href=\"/#join\">sign up again</a> in a few seconds."));
  await env.DB.prepare("UPDATE subscribers SET brief=1, removed=0, removed_at='', pending='', consent_at=? WHERE id=?").bind(iso(new Date()), s.id).run();
  return msgPage("You're subscribed", P("Thanks! The next Bubble Tea Island newsletter will land in your inbox. In the meantime, see what's on in Taipei.") +
    `<p><a class="pill big" href="/events/">More events in Taipei</a> <a class="pill big line" href="/brief/">Read past issues</a></p>`);
}

export async function unsubscribePage(env, request, url) {
  const t = url.searchParams.get("t") || "";
  const s = /^[0-9a-f]{32}$/.test(t) && await env.DB.prepare("SELECT id, email, brief FROM subscribers WHERE token=?").bind(t).first();
  if (!s) return msgPage("This link doesn't work", P("Reply to any of our emails and we'll take you off the list by hand."));
  if (request.method === "POST") {
    await env.DB.prepare("UPDATE subscribers SET brief=0, removed=CASE WHEN events=1 THEN 0 ELSE 1 END, removed_at=? WHERE id=?").bind(iso(new Date()), s.id).run();
    if ((request.headers.get("content-type") || "").includes("application/x-www-form-urlencoded") && !url.searchParams.has("web")) return new Response("Unsubscribed", { status: 200 }); // one-click from the inbox
    return msgPage("You're unsubscribed", P(`${esc(s.email)} won't get the Bubble Tea Island newsletter any more. Sorry to see you go.`) + P(`Changed your mind? <a href="/#join">Subscribe again</a>.`));
  }
  if (!s.brief) return msgPage("You're already unsubscribed", P(`${esc(s.email)} doesn't get the Bubble Tea Island newsletter.`) + P(`<a href="/#join">Subscribe again</a>`));
  return msgPage("Unsubscribe?", P(`Stop sending the Bubble Tea Island newsletter to ${esc(s.email)}?`) +
    `<form method="post" action="/newsletter/unsubscribe?t=${t}&web=1"><button class="pill big" type="submit">Unsubscribe</button> <a class="pill big line" href="/">Keep me subscribed</a></form>`);
}

// ---------- tracking ----------
const GIF = Uint8Array.from(atob("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"), c => c.charCodeAt(0));
export async function trackOpen(env, id, url) {
  if (/^\d+$/.test(id) && url.searchParams.get("k") === await sign(env, id + "|o")) {
    const now = iso(new Date());
    await env.DB.prepare("UPDATE sends SET opens=opens+1, first_open=CASE WHEN first_open='' THEN ? ELSE first_open END WHERE id=?").bind(now, +id).run();
    await env.DB.prepare("UPDATE subscribers SET last_open=? WHERE id=(SELECT subscriber_id FROM sends WHERE id=?)").bind(now, +id).run();
  }
  return new Response(GIF, { headers: { "content-type": "image/gif", "cache-control": "no-store, private" } });
}
export async function trackClick(env, id, url) {
  const u = url.searchParams.get("u") || "";
  if (!/^\d+$/.test(id) || !/^(https?:|mailto:)/.test(u) || url.searchParams.get("k") !== await sign(env, id + "|" + u)) return Response.redirect(SITE + "/", 302);
  const now = iso(new Date());
  await env.DB.prepare("UPDATE sends SET clicks=clicks+1, first_click=CASE WHEN first_click='' THEN ? ELSE first_click END, opens=CASE WHEN opens=0 THEN 1 ELSE opens END, first_open=CASE WHEN first_open='' THEN ? ELSE first_open END WHERE id=?").bind(now, now, +id).run();
  return Response.redirect(u, 302);
}

// ---------- admin ----------
const AUD = { brief: "brief=1", events: "events=1 AND removed=0", all: "(brief=1 OR (events=1 AND removed=0))" };

export async function nlOverview(env) {
  const q = (sql, ...b) => env.DB.prepare(sql).bind(...b).first();
  const [brief, events, pending, month] = await Promise.all([
    q("SELECT COUNT(*) n FROM subscribers WHERE brief=1"), q("SELECT COUNT(*) n FROM subscribers WHERE events=1 AND removed=0"),
    q("SELECT COUNT(*) n FROM subscribers WHERE pending<>'' AND brief=0"), q("SELECT COUNT(*) n FROM subscribers WHERE brief=1 AND consent_at >= datetime('now','-30 days')"),
  ]);
  const { results: campaigns } = await env.DB.prepare(`SELECT c.id, c.subject, c.preheader, c.audience, c.status, c.slug, c.archive, c.created_at, c.updated_at, c.sent_at, c.scheduled_at, c.recipients,
    (SELECT COUNT(*) FROM sends s WHERE s.campaign_id=c.id AND s.error='') delivered, (SELECT COUNT(*) FROM sends s WHERE s.campaign_id=c.id AND s.opens>0) opened,
    (SELECT COUNT(*) FROM sends s WHERE s.campaign_id=c.id AND s.clicks>0) clicked, (SELECT COUNT(*) FROM sends s WHERE s.campaign_id=c.id AND s.error<>'') failed
    FROM campaigns c ORDER BY CASE c.status WHEN 'sent' THEN 1 ELSE 0 END, COALESCE(NULLIF(c.sent_at,''), c.updated_at) DESC`).all();
  return { counts: { brief: brief.n, events: events.n, pending: pending.n, new30: month.n }, campaigns, settings: await settings(env), ready: !!env.RESEND_API_KEY };
}

export async function nlSubscribers(env) {
  const { results } = await env.DB.prepare(`SELECT id, email, name, source, consent_at, brief, events, removed, pending, country, last_open FROM subscribers
    WHERE brief=1 OR (events=1 AND removed=0) OR (pending<>'' AND brief=0) ORDER BY consent_at DESC`).all();
  return results;
}

export async function nlSubscriberSave(env, d) {
  const email = String(d.email || "").trim().toLowerCase();
  if (!okEmail(email)) throw new Error("That email address doesn't look right.");
  const brief = d.brief ? 1 : 0, events = d.events ? 1 : 0, name = String(d.name || "").trim().slice(0, 120);
  if (d.id) await env.DB.prepare("UPDATE subscribers SET email=?, name=?, brief=?, events=?, removed=?, pending='' WHERE id=?").bind(email, name, brief, events, brief || events ? 0 : 1, +d.id).run();
  else await env.DB.prepare(`INSERT INTO subscribers (email,name,source,consent_at,brief,events,token,removed) VALUES (?,?,?,?,?,?,?,0)
    ON CONFLICT(email) DO UPDATE SET name=CASE WHEN excluded.name<>'' THEN excluded.name ELSE name END, brief=MAX(brief,excluded.brief), events=MAX(events,excluded.events), removed=0, pending=''`)
    .bind(email, name, String(d.source || "added by hand").slice(0, 80), iso(new Date()), brief, events, token()).run();
  return { ok: true };
}

export async function nlImport(env, d) {
  if (!d.consent) throw new Error("Confirm that these people agreed to get the newsletter.");
  let added = 0, skipped = 0;
  const rows = (d.rows || []).slice(0, 5000);
  for (let i = 0; i < rows.length; i += 50) {
    const stmts = [];
    for (const r of rows.slice(i, i + 50)) {
      const email = String(r.email || "").trim().toLowerCase();
      if (!okEmail(email)) { skipped++; continue; }
      stmts.push(env.DB.prepare(`INSERT INTO subscribers (email,name,source,consent_at,brief,events,token,removed,country) VALUES (?,?,?,?,1,0,?,0,?)
        ON CONFLICT(email) DO UPDATE SET brief=1, removed=0, pending=''`).bind(email, String(r.name || "").slice(0, 120), String(d.source || "import").slice(0, 80),
        /^\d{4}-\d{2}-\d{2}/.test(r.date || "") ? String(r.date).slice(0, 19).replace("T", " ") : iso(new Date()), token(), String(r.country || "").slice(0, 2)));
      added++;
    }
    if (stmts.length) await env.DB.batch(stmts);
  }
  return { ok: true, added, skipped };
}

export async function nlSettingsSave(env, d) {
  const fe = String(d.from_email || "").trim().toLowerCase();
  if (!/^[^\s@]+@bubbleteaisland\.com$/.test(fe)) throw new Error("The sender address must end in @bubbleteaisland.com (the domain set up for sending).");
  if (d.reply_to && !okEmail(String(d.reply_to).trim())) throw new Error("The reply-to address doesn't look right.");
  await setSetting(env, "nl_from_name", String(d.from_name || "Bubble Tea Island").trim().slice(0, 60));
  await setSetting(env, "nl_from_email", fe);
  await setSetting(env, "nl_reply_to", String(d.reply_to || "").trim());
  return { ok: true };
}

export async function campaignGet(env, id) {
  return env.DB.prepare("SELECT * FROM campaigns WHERE id=?").bind(+id).first();
}
export async function campaignSave(env, d) {
  const subject = String(d.subject || "").trim().slice(0, 200), audience = AUD[d.audience] ? d.audience : "brief";
  const id = +d.id || 0;
  if (id) {
    const c = await campaignGet(env, id);
    if (!c) throw new Error("Issue not found.");
    if (c.status !== "draft") throw new Error("This issue has already been sent and can't be edited.");
    await env.DB.prepare("UPDATE campaigns SET subject=?, preheader=?, body=?, audience=?, archive=?, updated_at=datetime('now') WHERE id=?")
      .bind(subject, String(d.preheader || "").slice(0, 200), String(d.body || ""), audience, d.archive ? 1 : 0, id).run();
    return { id };
  }
  const r = await env.DB.prepare("INSERT INTO campaigns (subject, preheader, body, audience, archive) VALUES (?,?,?,?,?)")
    .bind(subject, String(d.preheader || "").slice(0, 200), String(d.body || ""), audience, d.archive === false ? 0 : 1).run();
  return { id: r.meta.last_row_id };
}
export async function campaignDelete(env, id) {
  const c = await campaignGet(env, id);
  if (c && c.status !== "draft") throw new Error("Sent issues stay in the history.");
  await env.DB.prepare("DELETE FROM campaigns WHERE id=? AND status='draft'").bind(+id).run();
  return { ok: true };
}
export async function campaignPreview(env, d) {
  const c = { subject: d.subject || "", preheader: d.preheader || "", body: d.body || "", slug: "", archive: 0 };
  return { html: (await render(env, c, null, null)).html };
}
export async function campaignTest(env, d) {
  const c = await campaignGet(env, d.id);
  if (!c) throw new Error("Save the issue first.");
  const to = String(d.to || "").trim().toLowerCase();
  if (!okEmail(to)) throw new Error("Enter the address to send the test to.");
  const r = await render(env, c, null, null);
  await sendOne(env, { to, subject: "[Test] " + (c.subject || "(no subject)"), html: r.html, text: r.text });
  return { ok: true };
}

// Sends the next batch (up to 300 people). The dashboard calls this again until nothing is left.
export async function campaignSend(env, id) {
  const c = await campaignGet(env, id);
  if (!c) throw new Error("Issue not found.");
  if (!c.subject.trim() || !c.body.trim()) throw new Error("Add a subject and some content first.");
  if (c.status === "sent") return { done: true, sent: 0, remaining: 0 };
  if (c.status === "draft") {
    let slug = slugify(c.subject) || "issue-" + c.id;
    if (await env.DB.prepare("SELECT 1 FROM campaigns WHERE slug=? AND id<>?").bind(slug, c.id).first()) slug += "-" + c.id;
    const n = await env.DB.prepare(`SELECT COUNT(*) n FROM subscribers WHERE ${AUD[c.audience]} AND bounced=0`).first();
    await env.DB.prepare("UPDATE campaigns SET status='sending', slug=?, recipients=?, sent_at=datetime('now') WHERE id=?").bind(slug, n.n, c.id).run();
    c.slug = slug; c.status = "sending";
  }
  const { results: subs } = await env.DB.prepare(`SELECT id, email, name, token FROM subscribers WHERE ${AUD[c.audience]} AND bounced=0
    AND id NOT IN (SELECT subscriber_id FROM sends WHERE campaign_id=?) ORDER BY id LIMIT 300`).bind(c.id).all();
  const head = await fromLine(env);
  let sent = 0;
  for (let i = 0; i < subs.length; i += 100) {
    const chunk = subs.slice(i, i + 100), msgs = [];
    for (const s of chunk) {
      if (!s.token) { s.token = token(); await env.DB.prepare("UPDATE subscribers SET token=? WHERE id=?").bind(s.token, s.id).run(); }
      const row = await env.DB.prepare("INSERT INTO sends (campaign_id, subscriber_id, email) VALUES (?,?,?) ON CONFLICT DO NOTHING RETURNING id").bind(c.id, s.id, s.email).first();
      if (!row) continue;
      const r = await render(env, c, s, row.id);
      msgs.push({ row: row.id, msg: { ...head, to: s.email, subject: c.subject, html: r.html, text: r.text,
        headers: { "List-Unsubscribe": `<${r.unsub}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } } });
    }
    if (!msgs.length) continue;
    try {
      const j = await resend(env, "/emails/batch", msgs.map(m => m.msg), `campaign-${c.id}-${msgs[0].row}`);
      const ids = (j.data || []);
      await env.DB.batch(msgs.map((m, k) => env.DB.prepare("UPDATE sends SET resend_id=? WHERE id=?").bind((ids[k] || {}).id || "", m.row)));
      sent += msgs.length;
    } catch (e) {
      await env.DB.batch(msgs.map(m => env.DB.prepare("UPDATE sends SET error=? WHERE id=?").bind(e.message.slice(0, 200), m.row)));
      throw e;
    }
  }
  const left = await env.DB.prepare(`SELECT COUNT(*) n FROM subscribers WHERE ${AUD[c.audience]} AND bounced=0 AND id NOT IN (SELECT subscriber_id FROM sends WHERE campaign_id=?)`).bind(c.id).first();
  if (!left.n) await env.DB.prepare("UPDATE campaigns SET status='sent' WHERE id=?").bind(c.id).run();
  return { done: !left.n, sent, remaining: left.n };
}

export async function campaignStats(env, id) {
  const { results } = await env.DB.prepare(`SELECT s.email, COALESCE(u.name,'') name, s.opens, s.first_open, s.clicks, s.first_click, s.error
    FROM sends s LEFT JOIN subscribers u ON u.id=s.subscriber_id WHERE s.campaign_id=? ORDER BY s.clicks DESC, s.opens DESC, s.email`).bind(+id).all();
  return results;
}

// ---------- public archive (/brief/) ----------
export async function briefApi(env) {
  const { results } = await env.DB.prepare("SELECT subject, preheader, slug, sent_at FROM campaigns WHERE status='sent' AND archive=1 AND audience<>'events' ORDER BY sent_at DESC LIMIT 30").all();
  return new Response(JSON.stringify(results), { headers: { "content-type": "application/json", "cache-control": "public, max-age=300" } });
}
const fmt = s => new Date(s.replace(" ", "T") + "Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Taipei" });
export async function briefList(env) {
  const { results } = await env.DB.prepare("SELECT subject, preheader, slug, sent_at FROM campaigns WHERE status='sent' AND archive=1 AND audience<>'events' ORDER BY sent_at DESC").all();
  const body = `<section class="bhead"><div class="wrap"><h1>Bubble Tea Island newsletter</h1><p>Twice a month: the best upcoming events in Taipei, who is hiring, and what changed for foreigners in Taiwan. Here are the past issues.</p>
  <form class="nlform" data-subscribe><input type="email" name="email" placeholder="you@example.com" required aria-label="Your email"><input type="text" name="website" tabindex="-1" autocomplete="off" class="hp" aria-hidden="true"><button class="pill big" type="submit">Subscribe for free</button><p class="nlmsg" role="status"></p></form></div></section>
  <section class="blist"><div class="wrap">${results.length ? results.map(r => `<a class="bitem" href="/brief/${esc(r.slug)}/"><span>${fmt(r.sent_at)}</span><b>${esc(r.subject)}</b>${r.preheader ? `<em>${esc(r.preheader)}</em>` : ""}</a>`).join("") : `<p class="muted">The first issue on our new home is on its way.</p>`}</div></section>`;
  return archivePage("Bubble Tea Island newsletter · Bubble Tea Island", "Past issues of the Bubble Tea Island newsletter: events in Taipei, jobs and news for foreigners in Taiwan.", body, "");
}
export async function briefPage(env, slug) {
  const c = await env.DB.prepare("SELECT * FROM campaigns WHERE slug=? AND status='sent' AND archive=1").bind(slug).first();
  if (!c) return null;
  const body = `<article class="bissue"><div class="wrap"><a class="bback" href="/brief/">← All issues</a><span class="bdate">${fmt(c.sent_at)}</span><h1>${esc(c.subject)}</h1>
  <div class="btext">${md(c.body, WEB)}</div>
  <div class="bsub"><h2>Get the next one in your inbox</h2><form class="nlform" data-subscribe><input type="email" name="email" placeholder="you@example.com" required aria-label="Your email"><input type="text" name="website" tabindex="-1" autocomplete="off" class="hp" aria-hidden="true"><button class="pill big" type="submit">Subscribe for free</button><p class="nlmsg" role="status"></p></form></div></div></article>`;
  return archivePage(c.subject + " · Bubble Tea Island newsletter", c.preheader || c.subject, body, `<meta property="og:title" content="${esc(c.subject)}"><meta property="og:image" content="${SITE}/img/logo.webp">`);
}
const ARCH_CSS = `<style>.bhead{padding:64px 0 24px}.bhead h1{font:700 clamp(36px,5vw,54px)/1.1 Poppins,sans-serif;margin:0 0 12px}.bhead p{font-size:18px;color:#4a4f54;max-width:40em;margin:0 0 20px}
.blist{padding:12px 0 80px}.bitem{display:block;padding:20px 0;border-top:1px solid #ece6df;text-decoration:none;color:var(--ink);max-width:760px}.bitem:hover b{color:var(--green)}
.bitem span{display:block;font:500 14px Poppins,sans-serif;color:var(--green)}.bitem b{display:block;font:600 21px/1.35 Poppins,sans-serif;margin:4px 0}.bitem em{font-style:normal;color:#666}
.bissue{padding:48px 0 80px}.bissue .wrap{max-width:760px}.bback{font:500 15px Poppins,sans-serif;color:#666;text-decoration:none}.bdate{display:block;margin-top:24px;font:500 14px Poppins,sans-serif;color:var(--green)}
.bissue h1{font:700 clamp(30px,4vw,44px)/1.15 Poppins,sans-serif;margin:8px 0 24px}.btext{font-size:18px;line-height:1.7;color:#33383c}.btext h2{font:600 26px Poppins,sans-serif;margin:34px 0 12px}.btext h3{font:600 21px Poppins,sans-serif;margin:28px 0 10px}.btext h4{font:600 18px Poppins,sans-serif;color:var(--green);margin:24px 0 8px}
.btext img{max-width:100%;border-radius:12px}.btext hr{border:0;border-top:1px solid #ece6df;margin:32px 0}.btext a[style]{}.btext p a:only-child{}
.bsub{margin-top:48px;background:var(--tint);border-radius:18px;padding:28px}.bsub h2{font:600 22px Poppins,sans-serif;margin:0 0 12px}</style>`;
function archivePage(title, desc, body, og) {
  return new Response(PAGE.replace("{{TITLE}}", esc(title)).replace(/\{\{DESC\}\}/g, esc(desc)).replace("{{OG}}", og).replace("{{BODY}}", ARCH_CSS + body),
    { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=300" } });
}

// ---------- scheduled issues ----------
// scheduled_at is stored in UTC ("YYYY-MM-DD HH:MM:SS"); '' means not scheduled. The issue stays an editable draft until then.
export async function campaignSchedule(env, d) {
  const c = await campaignGet(env, +d.id);
  if (!c) throw new Error("Issue not found.");
  if (c.status !== "draft") throw new Error("This issue has already been sent.");
  if (!d.at) { await env.DB.prepare("UPDATE campaigns SET scheduled_at='' WHERE id=?").bind(c.id).run(); return { ok: true, scheduled_at: "" }; }
  const t = new Date(d.at);
  if (isNaN(t)) throw new Error("Pick a valid date and time.");
  if (t.getTime() < Date.now() + 2 * 60e3) throw new Error("Pick a time at least a few minutes from now.");
  if (!c.subject.trim() || !c.body.trim()) throw new Error("Add a subject and some content first.");
  const at = t.toISOString().slice(0, 19).replace("T", " ");
  await env.DB.prepare("UPDATE campaigns SET scheduled_at=? WHERE id=?").bind(at, c.id).run();
  return { ok: true, scheduled_at: at };
}
// Runs every few minutes (Cloudflare cron): sends issues whose time has come, and finishes any that stopped halfway
export async function runScheduled(env) {
  const { results } = await env.DB.prepare("SELECT id FROM campaigns WHERE (status='draft' AND scheduled_at<>'' AND scheduled_at<=datetime('now')) OR status='sending' ORDER BY id").all();
  for (const { id } of results) {
    for (let i = 0; i < 20; i++) { const r = await campaignSend(env, id); if (r.done) break; }
  }
  return results.length;
}
