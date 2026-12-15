// Free consultation bookings: open slots, requests, and the owner's accept / decline actions.
import { allSettings } from "./store.js";
import { busy, connected, createMeeting, deleteMeeting, sendMail } from "./google.js";

const pad = n => String(n).padStart(2, "0");

// Minutes that a time zone is ahead of UTC at a given moment
function offsetMin(tz, date) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(date).map(x => [x.type, x.value]));
  return (Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - date.getTime()) / 60000;
}
function zonedToUtc(dateStr, timeStr, tz) {
  const [y, m, d] = dateStr.split("-").map(Number), [h, mi] = timeStr.split(":").map(Number);
  let t = Date.UTC(y, m - 1, d, h, mi);
  t -= offsetMin(tz, new Date(t)) * 60000;
  t = Date.UTC(y, m - 1, d, h, mi) - offsetMin(tz, new Date(t)) * 60000;
  return new Date(t);
}
function todayIn(tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(new Date()).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
function addDays(s, n) { const d = new Date(s + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
const weekday = s => new Date(s + "T00:00:00Z").getUTCDay();
const toMin = t => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
const fromMin = m => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;

export function config(s) {
  return {
    tz: s.tz || "Asia/Taipei",
    hours: JSON.parse(s.hours || "{}"),
    windowDays: +(s.window_days || 7), minDays: +(s.min_days || 1),
    duration: +(s.duration || 30), buffer: +(s.buffer || 0),
    busyCalendars: JSON.parse(s.busy_calendars || "[]"),
    bookingCalendar: s.booking_calendar || "",
    adminEmail: s.admin_email || "",
  };
}

// All open slots in the booking window, as {date, slots:[ISO start]}
export async function openSlots(env, { fresh = false } = {}) {
  const s = await allSettings(env), c = config(s);
  if (!(await connected(env))) return { live: false };
  const today = todayIn(c.tz), first = addDays(today, c.minDays), last = addDays(today, c.windowDays);
  const from = zonedToUtc(first, "00:00", c.tz).toISOString(), to = zonedToUtc(addDays(last, 1), "00:00", c.tz).toISOString();

  // Busy times from Google, cached for two minutes
  const cache = caches.default, key = new Request(`https://cache.bti/busy/${from}/${to}/${c.busyCalendars.length}`);
  let busyList;
  const hit = !fresh && await cache.match(key);
  if (hit) busyList = await hit.json();
  else {
    busyList = await busy(env, c.busyCalendars, from, to);
    await cache.put(key, new Response(JSON.stringify(busyList), { headers: { "cache-control": "max-age=120" } }));
  }
  const { results: held } = await env.DB.prepare(
    "SELECT start_utc, end_utc FROM bookings WHERE status IN ('pending','accepted') AND end_utc > ? AND start_utc < ?").bind(from, to).all();
  const blocks = [...busyList, ...held.map(b => ({ start: b.start_utc, end: b.end_utc }))]
    .map(b => [new Date(b.start).getTime() - c.buffer * 60000, new Date(b.end).getTime() + c.buffer * 60000]);

  const days = [];
  for (let d = first; d <= last; d = addDays(d, 1)) {
    const ranges = c.hours[weekday(d)] || [];
    const slots = [];
    for (const [a, b] of ranges) {
      for (let m = toMin(a); m + c.duration <= toMin(b); m += c.duration) {
        const st = zonedToUtc(d, fromMin(m), c.tz).getTime(), en = st + c.duration * 60000;
        if (blocks.some(([x, y]) => st < y && en > x)) continue;
        slots.push(new Date(st).toISOString());
      }
    }
    days.push({ date: d, slots });
  }
  return { live: true, tz: c.tz, duration: c.duration, days };
}

const fmtFor = (iso, tz) => new Date(iso).toLocaleString("en-GB", { timeZone: tz, weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

export async function requestBooking(env, d, origin) {
  if (d.website) return { ok: true };
  const str = (v, n) => String(v ?? "").trim().slice(0, n);
  const name = str(d.name, 120), email = str(d.email, 200), stage = str(d.stage, 1000), topic = str(d.topic, 2000);
  const start = str(d.start, 40), guestTz = str(d.tz, 60) || "UTC";
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: "Please add your name and a valid email address." };
  const avail = await openSlots(env, { fresh: true });
  if (!avail.live) return { ok: false, error: "Online booking isn't open yet. Please use the message form below." };
  if (!avail.days.some(day => day.slots.includes(start))) return { ok: false, error: "Sorry, that time was just taken. Please pick another one.", taken: true };
  const s = await allSettings(env), c = config(s);
  const end = new Date(new Date(start).getTime() + c.duration * 60000).toISOString();
  const r = await env.DB.prepare("INSERT INTO bookings (start_utc,end_utc,name,email,guest_tz,stage,topic) VALUES (?,?,?,?,?,?,?)")
    .bind(start, end, name, email, guestTz, stage, topic).run();
  const when = fmtFor(start, c.tz), whenGuest = fmtFor(start, guestTz);
  try {
    await sendMail(env, {
      to: c.adminEmail, replyTo: email, subject: `New consultation request: ${name}, ${when}`,
      text: `${name} (${email}) asked for a free consultation.\n\nWhen: ${when} (${c.tz})\nTheir time zone: ${guestTz}\n\nWhere they are in their move:\n${stage || "-"}\n\nWhat they'd like help with:\n${topic || "-"}\n\nAccept or decline: ${origin}/admin/`,
    });
    await sendMail(env, {
      to: email, subject: "We've received your consultation request",
      text: `Hi ${name},\n\nThanks for booking a free 30-minute consultation with Bubble Tea Island.\n\nRequested time: ${whenGuest} (${guestTz})\n\nWe'll confirm it shortly. Once confirmed, you'll receive a calendar invitation with a Google Meet link.\n\nBubble Tea Island\n${origin}`,
    });
  } catch (e) { console.log("mail failed", e.message); }
  return { ok: true, id: r.meta.last_row_id, when: whenGuest };
}

export async function accept(env, id) {
  const b = await env.DB.prepare("SELECT * FROM bookings WHERE id=?").bind(id).first();
  if (!b || b.status !== "pending") throw new Error("This request is no longer pending.");
  const c = config(await allSettings(env));
  const desc = `Free consultation with Bubble Tea Island.\n\nWhere they are in their move:\n${b.stage || "-"}\n\nWhat they'd like help with:\n${b.topic || "-"}\n\nGuest time zone: ${b.guest_tz}`;
  const { eventId, meet } = await createMeeting(env, c.bookingCalendar, b, `Bubble Tea Island consultation: ${b.name}`, desc);
  await env.DB.prepare("UPDATE bookings SET status='accepted', event_id=?, meet_link=? WHERE id=?").bind(eventId, meet, id).run();
  return { meet };
}

export async function decline(env, id, reason, origin) {
  const b = await env.DB.prepare("SELECT * FROM bookings WHERE id=?").bind(id).first();
  if (!b || b.status !== "pending") throw new Error("This request is no longer pending.");
  await env.DB.prepare("UPDATE bookings SET status='declined', note=? WHERE id=?").bind(reason || "", id).run();
  await sendMail(env, {
    to: b.email, subject: "About your consultation request",
    text: `Hi ${b.name},\n\nThanks for your interest in a consultation with Bubble Tea Island. Unfortunately we can't take the time you requested (${fmtFor(b.start_utc, b.guest_tz)}).\n\n${reason ? reason + "\n\n" : ""}You're welcome to pick another time here: ${origin}/contact/#book\n\nBubble Tea Island`,
  });
}

export async function cancel(env, id) {
  const b = await env.DB.prepare("SELECT * FROM bookings WHERE id=?").bind(id).first();
  if (!b || b.status !== "accepted") throw new Error("Only confirmed calls can be cancelled.");
  const c = config(await allSettings(env));
  if (b.event_id) await deleteMeeting(env, c.bookingCalendar, b.event_id);
  await env.DB.prepare("UPDATE bookings SET status='cancelled' WHERE id=?").bind(id).run();
}
