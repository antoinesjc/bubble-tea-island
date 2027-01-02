// Google Calendar + Gmail access through the owner's one-time "Connect Google" approval.
// The refresh token lives in the D1 settings table, never in the code.
import { getSetting, setSetting } from "./store.js";

export const SCOPES = [
  "https://www.googleapis.com/auth/calendar",
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/analytics.readonly",
  "openid", "email",
].join(" ");

export function authUrl(env, origin, state) {
  const p = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID, redirect_uri: origin + "/admin/oauth/callback",
    response_type: "code", scope: SCOPES, access_type: "offline", prompt: "consent", state,
  });
  return "https://accounts.google.com/o/oauth2/v2/auth?" + p;
}

export async function exchangeCode(env, origin, code) {
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: origin + "/admin/oauth/callback", grant_type: "authorization_code",
    }),
  });
  const j = await r.json();
  if (!r.ok || !j.refresh_token) throw new Error(j.error_description || j.error || "Google did not return a refresh token");
  await setSetting(env, "google_refresh_token", j.refresh_token);
  await setSetting(env, "google_scopes", j.scope || "");
  cached = { token: "", exp: 0 };
  let email = "";
  try { email = JSON.parse(atob(j.id_token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).email || ""; } catch {}
  await setSetting(env, "google_email", email);
  return email;
}

let cached = { token: "", exp: 0 };
async function accessToken(env) {
  if (cached.token && Date.now() < cached.exp - 60000) return cached.token;
  const refresh = await getSetting(env, "google_refresh_token");
  if (!refresh) throw new Error("Google is not connected yet");
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET,
      refresh_token: refresh, grant_type: "refresh_token",
    }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error("Google connection expired: reconnect Google in the dashboard (" + (j.error || r.status) + ")");
  cached = { token: j.access_token, exp: Date.now() + j.expires_in * 1000 };
  return cached.token;
}

async function api(env, url, init = {}) {
  const t = await accessToken(env);
  const r = await fetch(url, { ...init, headers: { authorization: "Bearer " + t, "content-type": "application/json", ...(init.headers || {}) } });
  const text = await r.text();
  const j = text ? JSON.parse(text) : {};
  if (!r.ok) throw new Error((j.error && j.error.message) || "Google error " + r.status);
  return j;
}

export async function connected(env) { return !!(await getSetting(env, "google_refresh_token")); }

export async function listCalendars(env) {
  const j = await api(env, "https://www.googleapis.com/calendar/v3/users/me/calendarList?maxResults=250");
  return (j.items || []).map(c => ({ id: c.id, name: c.summaryOverride || c.summary, role: c.accessRole, primary: !!c.primary, color: c.backgroundColor }));
}

// Busy periods across the chosen calendars, as [{start, end}] ISO strings
export async function busy(env, calendarIds, fromISO, toISO) {
  if (!calendarIds.length) return [];
  const out = [];
  for (let i = 0; i < calendarIds.length; i += 50) {
    const j = await api(env, "https://www.googleapis.com/calendar/v3/freeBusy", {
      method: "POST",
      body: JSON.stringify({ timeMin: fromISO, timeMax: toISO, items: calendarIds.slice(i, i + 50).map(id => ({ id })) }),
    });
    for (const cal of Object.values(j.calendars || {})) for (const b of cal.busy || []) out.push(b);
  }
  return out;
}

export async function createMeeting(env, calendarId, b, title, description) {
  const j = await api(env,
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events?conferenceDataVersion=1&sendUpdates=all`, {
      method: "POST",
      body: JSON.stringify({
        summary: title, description,
        start: { dateTime: b.start_utc }, end: { dateTime: b.end_utc },
        attendees: [{ email: b.email, displayName: b.name }],
        conferenceData: { createRequest: { requestId: "bti-" + b.id + "-" + Date.now(), conferenceSolutionKey: { type: "hangoutsMeet" } } },
        reminders: { useDefault: true },
      }),
    });
  const meet = j.hangoutLink || ((j.conferenceData || {}).entryPoints || []).find(e => e.entryPointType === "video")?.uri || "";
  return { eventId: j.id, meet };
}

export async function deleteMeeting(env, calendarId, eventId) {
  try {
    await api(env, `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}?sendUpdates=all`, { method: "DELETE" });
  } catch (e) { if (!/404|410|deleted/i.test(e.message)) throw e; }
}

const b64url = s => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const encWord = s => /^[\x20-\x7e]*$/.test(s) ? s : "=?UTF-8?B?" + btoa(unescape(encodeURIComponent(s))) + "?=";

export async function sendMail(env, { to, subject, text, replyTo }) {
  const from = await getSetting(env, "google_email");
  const head = [`From: Bubble Tea Island <${from}>`, `To: ${to}`, `Subject: ${encWord(subject)}`];
  if (replyTo) head.push(`Reply-To: ${replyTo}`);
  head.push("MIME-Version: 1.0", "Content-Type: text/plain; charset=UTF-8");
  const raw = head.join("\r\n") + "\r\n\r\n" + text.replace(/\r?\n/g, "\r\n");
  await api(env, "https://gmail.googleapis.com/gmail/v1/users/me/messages/send", { method: "POST", body: JSON.stringify({ raw: b64url(raw) }) });
}

// ---- Google Analytics (GA4 Data API, read only) ----
export async function hasAnalyticsAccess(env) {
  return (await getSetting(env, "google_scopes")).includes("analytics.readonly");
}
export async function gaBatch(env, property, requests) {
  const j = await api(env, `https://analyticsdata.googleapis.com/v1beta/properties/${property}:batchRunReports`, {
    method: "POST", body: JSON.stringify({ requests }),
  });
  return j.reports || [];
}
// The property's reporting time zone (GA decides what "today" means in this zone)
export async function gaTimeZone(env, property) {
  const j = await api(env, `https://analyticsadmin.googleapis.com/v1beta/properties/${property}`);
  return j.timeZone || "";
}
export async function gaRealtime(env, property) {
  const j = await api(env, `https://analyticsdata.googleapis.com/v1beta/properties/${property}:runRealtimeReport`, {
    method: "POST", body: JSON.stringify({ metrics: [{ name: "activeUsers" }] }),
  });
  return +((j.rows || [])[0]?.metricValues?.[0]?.value || 0);
}
