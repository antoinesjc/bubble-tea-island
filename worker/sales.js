// Admin: ticket sales for "Our events", read from Stripe with a restricted, read-only key (secret STRIPE_KEY).
// An event is matched to its Stripe Payment Link by the link's URL (the one pasted in the event form).

const API = "https://api.stripe.com/v1/";

async function stripe(env, path, params = {}) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) (Array.isArray(v) ? v : [v]).forEach(x => q.append(k, x));
  const r = await fetch(API + path + "?" + q, { headers: { authorization: "Bearer " + env.STRIPE_KEY } });
  const j = await r.json();
  if (!r.ok) throw new Error((j.error && j.error.message) || "Stripe error " + r.status);
  return j;
}

async function all(env, path, params) {
  const out = [];
  let after;
  for (let i = 0; i < 20; i++) {
    const j = await stripe(env, path, { limit: 100, ...params, ...(after ? { starting_after: after } : {}) });
    out.push(...j.data);
    if (!j.has_more) break;
    after = j.data[j.data.length - 1].id;
  }
  return out;
}

export async function ticketSales(env) {
  if (!env.STRIPE_KEY) return { configured: false };
  const { results: events } = await env.DB.prepare("SELECT id, slug, title, date, reg_type, reg_url FROM hosted_events ORDER BY date DESC").all();
  const links = await all(env, "payment_links", {});
  const byUrl = new Map(links.map(l => [l.url, l]));
  const out = [];
  let popup = null; // orders made in the popup on our site, fetched once
  for (const e of events) {
    const link = byUrl.get(e.reg_url) || links.find(l => l.metadata && l.metadata.event === e.slug);
    if (!link) { if (e.reg_type === "stripe") out.push({ id: e.id, slug: e.slug, title: e.title, date: e.date, linked: false }); continue; }
    const exp = { status: "complete", "expand[]": ["data.line_items", "data.payment_intent.latest_charge.balance_transaction"] };
    const sessions = [...await all(env, "checkout/sessions", { payment_link: link.id, ...exp }),
      ...(popup || (popup = await all(env, "checkout/sessions", exp))).filter(cs => !cs.payment_link && cs.metadata && cs.metadata.event === e.slug)];
    const s = { orders: 0, tickets: 0, gross: 0, refunded: 0, fees: 0, net: 0, currency: link.currency, payout_currency: "" };
    const buyers = [];
    for (const cs of sessions) {
      if (cs.payment_status !== "paid") continue;
      const qty = (cs.line_items ? cs.line_items.data : []).reduce((n, li) => n + (li.quantity || 0), 0) || 1;
      const ch = cs.payment_intent && cs.payment_intent.latest_charge;
      const refunded = ch ? ch.amount_refunded || 0 : 0;
      const bt = ch && ch.balance_transaction;
      s.orders++; s.tickets += qty; s.gross += cs.amount_total || 0; s.refunded += refunded;
      if (bt && typeof bt === "object") { s.fees += bt.fee || 0; s.net += bt.net || 0; s.payout_currency = bt.currency; }
      buyers.push({ sid: cs.id, name: (cs.customer_details && cs.customer_details.name) || "", email: (cs.customer_details && cs.customer_details.email) || "",
        qty, amount: cs.amount_total, refunded, at: cs.created,
        fields: (cs.custom_fields || []).map(f => [f.label && f.label.custom, f.text ? f.text.value : f.dropdown ? f.dropdown.value : ""]).filter(f => f[1]) });
    }
    const limit = link.restrictions && link.restrictions.completed_sessions ? link.restrictions.completed_sessions.limit : null;
    out.push({ id: e.id, slug: e.slug, title: e.title, date: e.date, linked: true, active: link.active, limit, ...s, buyers: buyers.sort((a, b) => b.at - a.at) });
  }
  return { configured: true, events: out, checked_at: Date.now() };
}
