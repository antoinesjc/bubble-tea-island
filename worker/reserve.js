// "Keep my seat, pay at the door" reservations for events hosted by Bubble Tea Island (D1 table: reservations).
import { getSetting } from "./store.js";
import { sendMail } from "./google.js";
import { addSubscriber } from "./subscribers.js";

// Guest emails go out from contact@bubbleteaisland.com through Resend once the RESEND_API_KEY secret is set;
// without it, or if Resend refuses, they go out from the connected Gmail instead.
async function guestMail(env, { to, subject, text }) {
  if (env.RESEND_API_KEY) {
    try {
      const r = await fetch("https://api.resend.com/emails", {
        method: "POST", headers: { authorization: "Bearer " + env.RESEND_API_KEY, "content-type": "application/json" },
        body: JSON.stringify({ from: "Bubble Tea Island <contact@bubbleteaisland.com>", to: [to], subject, text }),
      });
      if (r.ok) return;
      console.log("Resend refused", r.status);
    } catch (e) { console.log("Resend failed", e.message); }
  }
  await sendMail(env, { to, subject, text });
}

const today = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10); // Taipei
const str = (v, n) => String(v ?? "").replace(/[\r\n]+/g, " ").trim().slice(0, n);

// The privacy policy promises guest details are deleted within 30 days after the event
export async function purgeReservations(env) {
  await env.DB.prepare("DELETE FROM reservations WHERE event_id NOT IN (SELECT id FROM hosted_events WHERE date(CASE WHEN end_date<>'' THEN end_date ELSE date END,'+29 days') >= ?)").bind(today()).run();
}

export async function reserveSeat(env, d, origin) {
  if (d.website) return { ok: true };
  const name = str(d.name, 120), email = str(d.email, 200).toLowerCase(), diet = str(d.diet, 300);
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: "Please add your name and a valid email address." };
  const e = await env.DB.prepare("SELECT * FROM hosted_events WHERE slug=? AND status='published'").bind(str(d.slug, 80)).first();
  if (!e || !e.door_price || e.sold_out || (e.end_date || e.date) < today()) return { ok: false, error: "Seats can't be reserved for this event." };
  // One statement checks the limit and saves, so two people can't take the last seat
  const r = await env.DB.prepare("INSERT INTO reservations (event_id,name,email,diet) SELECT ?1,?2,?3,?4 WHERE ?5=0 OR (SELECT COUNT(*) FROM reservations WHERE event_id=?1) < ?5 ON CONFLICT(event_id,email) DO NOTHING")
    .bind(e.id, name, email, diet, +e.door_seats || 0).run();
  if (!r.meta.changes) {
    const had = await env.DB.prepare("SELECT id FROM reservations WHERE event_id=? AND email=?").bind(e.id, email).first();
    return { ok: false, error: had ? "This email address already has a seat. Each person needs their own." : "Sorry, all the pay-at-the-door seats are taken." };
  }
  if (d.mailing === "yes") { try { await addSubscriber(env, { email, name, source: e.slug }); } catch (err) { console.log("mailing list failed", err.message); } }
  const date = new Date(e.date + "T12:00:00Z").toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const page = `${origin}/our-events/${e.slug}/`;
  const place = [e.venue, e.address, e.map_url].filter(Boolean).join("\n");
  let mailed = true;
  try {
    await guestMail(env, {
      to: email, subject: `Your seat is saved: ${e.title}`,
      text: `Hi ${name},\n\nYour seat for ${e.title} is saved.\n\nWhen: ${date}${e.start_time ? ", " + e.start_time + (e.end_time ? " to " + e.end_time : "") : ""}\n${place ? "Where: " + place + "\n" : ""}To pay at the door: ${e.door_price}\n${diet ? "Dietary needs: " + diet + "\n" : ""}\nIf you can't come anymore, please tell us so someone else can have your seat: ${origin}/contact/?topic=ticket\n\nEvent details: ${page}\n\nSee you there,\nBubble Tea Island`,
    });
  } catch (err) { mailed = false; console.log("reservation mail failed", err.message); }
  try {
    const admin = await getSetting(env, "admin_email");
    if (admin) await sendMail(env, { to: admin, replyTo: email, subject: `Seat reserved: ${name}, ${e.title}`, text: `${name} (${email}) will pay at the door.\nDietary needs: ${diet || "-"}\n\nAll reservations: ${origin}/admin/` });
  } catch (err) { console.log("reservation notice failed", err.message); }
  return { ok: true, mailed };
}

export async function listReservations(env, eventId) {
  await purgeReservations(env);
  const { results } = await env.DB.prepare("SELECT id,name,email,diet,created_at FROM reservations WHERE event_id=? ORDER BY id").bind(+eventId || 0).all();
  return results;
}
export async function deleteReservation(env, id) {
  await env.DB.prepare("DELETE FROM reservations WHERE id=?").bind(+id).run();
}
