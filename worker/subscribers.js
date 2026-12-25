// Mailing list for future events (D1 table: subscribers). Only people who said yes when registering are on it.
// Seat reservations add people directly. Ticket buyers answer on Stripe's form (custom field "mailing"),
// so their answers are read from Stripe when the buyer comes back to the site and when the dashboard opens.
import { completedCheckouts, popupReady } from "./checkout.js";

const iso = d => d.toISOString().slice(0, 19).replace("T", " ");

export async function addSubscriber(env, { email, name, source, at }) {
  email = String(email || "").trim().toLowerCase().slice(0, 200);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return;
  // Someone who was removed only comes back if they say yes again later
  await env.DB.prepare(`INSERT INTO subscribers (email,name,source,consent_at,events) VALUES (?,?,?,?,1)
    ON CONFLICT(email) DO UPDATE SET removed=0, events=1, name=CASE WHEN excluded.name<>'' THEN excluded.name ELSE subscribers.name END, source=excluded.source, consent_at=excluded.consent_at
    WHERE subscribers.events=0 AND (subscribers.removed_at='' OR excluded.consent_at > subscribers.removed_at)`)
    .bind(email, String(name || "").trim().slice(0, 120), String(source || "").slice(0, 80), iso(at || new Date())).run();
}

export async function addFromCheckout(env, s) {
  const f = (s.custom_fields || []).find(x => x.key === "mailing");
  if (s.status !== "complete" || !f || !f.dropdown || f.dropdown.value !== "yes") return;
  const c = s.customer_details || {}, i = (s.collected_information || {}).individual_name;
  await addSubscriber(env, { email: c.email, name: i || c.name, source: (s.metadata || {}).event, at: new Date(s.created * 1000) });
}

export async function listSubscribers(env) {
  let warning = "";
  if (popupReady(env)) {
    try { for await (const s of completedCheckouts(env)) await addFromCheckout(env, s); }
    catch (e) { console.log("subscriber sync failed", e.message); warning = "Couldn't check Stripe for new sign-ups just now."; }
  } else warning = "The Stripe keys are missing, so ticket buyers can't be checked.";
  const { results } = await env.DB.prepare("SELECT id,email,name,source,consent_at FROM subscribers WHERE removed=0 AND events=1 ORDER BY consent_at DESC, id DESC").all();
  return { list: results, warning };
}

// Keeps the address marked as removed, so the Stripe check doesn't add it again
export async function removeSubscriber(env, id) {
  await env.DB.prepare("UPDATE subscribers SET events=0, removed=CASE WHEN brief=1 THEN 0 ELSE 1 END, removed_at=? WHERE id=?").bind(iso(new Date()), +id).run();
}
