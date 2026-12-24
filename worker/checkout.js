// Ticket checkout in a popup on our own site (Stripe embedded checkout page).
// The event's Stripe Payment Link stays the source for price, questions, terms text and seat limit,
// and stays the fallback: without the two Stripe keys, or on any error, buyers go to the link itself.
// Secrets: STRIPE_SECRET_KEY (restricted: Checkout Sessions write, Payment Links read), STRIPE_PUBLISHABLE_KEY.
const API = "https://api.stripe.com/v1";
const VERSION = "2026-12-16.endive";

export const popupReady = env => !!(env.STRIPE_SECRET_KEY && env.STRIPE_PUBLISHABLE_KEY);

function form(obj, prefix = "", out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === null || v === undefined) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === "object") form(v, key, out); else out.append(key, String(v));
  }
  return out;
}
async function stripe(env, method, path, params) {
  const q = params ? form(params) : null;
  const r = await fetch(API + path + (method === "GET" && q ? "?" + q : ""), {
    method, headers: { authorization: "Bearer " + env.STRIPE_SECRET_KEY, "stripe-version": VERSION, ...(method === "POST" ? { "content-type": "application/x-www-form-urlencoded" } : {}) },
    body: method === "POST" ? q : undefined,
  });
  const j = await r.json();
  if (!r.ok) throw new Error("Stripe " + r.status + ": " + ((j.error || {}).message || ""));
  return j;
}
async function* pages(env, path, params) {
  let after;
  for (let i = 0; i < 20; i++) {
    const j = await stripe(env, "GET", path, { limit: 100, ...params, starting_after: after });
    yield* j.data;
    if (!j.has_more) return;
    after = j.data[j.data.length - 1].id;
  }
}

export async function startCheckout(env, slug, origin) {
  const e = await env.DB.prepare("SELECT * FROM hosted_events WHERE slug=? AND status='published' AND reg_type='stripe'").bind(String(slug || "").slice(0, 80)).first();
  const today = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
  if (!e || e.sold_out || (e.end_date || e.date) < today) return { ok: false, soldOut: true, error: "Tickets for this event aren't on sale." };
  if (!popupReady(env)) return { ok: false, error: "Not set up" };
  let link;
  const wanted = e.reg_url.split("?")[0];
  for await (const l of pages(env, "/payment_links", {})) if (l.url === wanted) { link = l; break; }
  if (!link) throw new Error("Payment link not found in this Stripe account");
  const gone = { ok: false, soldOut: true, error: "Online tickets are sold out." };
  if (!link.active) return gone;
  const cap = link.restrictions && link.restrictions.completed_sessions;
  if (cap) {
    // Seats sold through the link itself plus seats sold through this popup
    let sold = cap.count;
    for await (const s of pages(env, "/checkout/sessions", { status: "complete" })) if (!s.payment_link && (s.metadata || {}).event === e.slug) sold++;
    if (sold >= cap.limit) return gone;
  }
  const items = await stripe(env, "GET", `/payment_links/${link.id}/line_items`, { limit: 20 });
  const s = await stripe(env, "POST", "/checkout/sessions", {
    mode: "payment", ui_mode: "embedded_page",
    line_items: items.data.map(i => ({ price: i.price.id, quantity: i.quantity })),
    return_url: `${origin}/our-events/${e.slug}/?session_id={CHECKOUT_SESSION_ID}`,
    expires_at: Math.floor(Date.now() / 1000) + 45 * 60,
    name_collection: link.name_collection && link.name_collection.individual ? { individual: link.name_collection.individual } : undefined,
    custom_fields: (link.custom_fields || []).map(f => ({ key: f.key, label: { type: "custom", custom: f.label.custom }, type: f.type, optional: f.optional,
      dropdown: f.type === "dropdown" ? { options: f.dropdown.options.map(o => ({ label: o.label, value: o.value })) } : undefined })),
    custom_text: link.custom_text && link.custom_text.submit ? { submit: { message: link.custom_text.submit.message } } : undefined,
    branding_settings: { display_name: "Bubble Tea Island", button_color: "#41754e", background_color: "#ffffff", border_style: "rounded", font_family: "montserrat" },
    metadata: { event: e.slug },
  });
  return { ok: true, clientSecret: s.client_secret, key: env.STRIPE_PUBLISHABLE_KEY };
}

export const completedCheckouts = env => pages(env, "/checkout/sessions", { status: "complete" });

// The finished checkout for a buyer coming back to the event page, or null
export async function paidSession(env, id) {
  if (!popupReady(env) || !/^cs_[A-Za-z0-9_]{10,200}$/.test(id || "")) return null;
  try { const s = await stripe(env, "GET", "/checkout/sessions/" + id); return s.status === "complete" ? s : null; }
  catch (e) { console.log("session check failed", e.message); return null; }
}

export const POPUP = `<dialog id="buy" aria-label="Buy your ticket"><div class="buyhead"><img src="/img/logo.webp" alt="Bubble Tea Island" height="40"><button type="button" class="buyx" aria-label="Close">×</button></div>
<div id="buybox"></div><p id="buymsg" role="status">Loading the payment form…</p></dialog>
<script>{const d=document.getElementById("buy"),m=document.getElementById("buymsg");let co,busy=false;
const lib=()=>window.Stripe?Promise.resolve():new Promise((ok,no)=>{const s=document.createElement("script");s.src="https://js.stripe.com/endive/stripe.js";s.onload=ok;s.onerror=no;document.head.append(s)});
document.addEventListener("click",async ev=>{const a=ev.target.closest("a[data-buy]");if(!a||ev.ctrlKey||ev.metaKey||ev.shiftKey||!d.showModal)return;ev.preventDefault();d.showModal();if(co||busy)return;busy=true;m.hidden=false;m.textContent="Loading the payment form…";
try{const [r]=await Promise.all([fetch("/api/checkout",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({slug:a.dataset.buy})}),lib()]);const j=await r.json();
if(!j.ok){if(j.soldOut){m.textContent=j.error;return}throw 0}
co=await Stripe(j.key).createEmbeddedCheckoutPage({clientSecret:j.clientSecret});co.mount("#buybox");m.hidden=true;setTimeout(()=>{if(co){co.destroy();co=null;if(d.open){m.hidden=false;m.textContent="This form has expired. Close it and try again."}}},44*60e3)}catch(e){location.href=a.href}finally{busy=false}});
d.querySelector(".buyx").addEventListener("click",()=>d.close())}</script>`;
