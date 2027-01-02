// Website stats for the admin dashboard, read from Google Analytics (GA4) with the owner's Google connection.
import { connected, gaBatch, gaRealtime, gaTimeZone, hasAnalyticsAccess } from "./google.js";
import { getSetting } from "./store.js";

const rows = (rep, nDims) => (rep.rows || []).map(r => ({
  dims: (r.dimensionValues || []).slice(0, nDims).map(d => d.value),
  vals: (r.metricValues || []).map(m => +m.value),
}));

function table(name, dim, metric, limit, extra = {}) {
  return {
    dateRanges: [{ startDate: `${extra.days}daysAgo`, endDate: "today" }],
    dimensions: [{ name: dim }],
    metrics: [].concat(metric).map(m => ({ name: m })),
    orderBys: [{ metric: { metricName: [].concat(metric)[0] }, desc: true }],
    limit, ...(extra.filter ? { dimensionFilter: extra.filter } : {}),
  };
}

// Leave out views of the "page not found" page (old addresses that no longer exist) from every report
const NOT_404 = { notExpression: { filter: { fieldName: "pageTitle", stringFilter: { matchType: "BEGINS_WITH", value: "Page not found" } } } };
// Automated traffic: desktop visits with no source ("Direct") from outside Taiwan. In Dec 2026 these were
// 725 visits with only 10 engaged (Singapore data centres alone sent 542 with zero seconds on the site).
const eq = (f, v) => ({ filter: { fieldName: f, stringFilter: { matchType: "EXACT", value: v } } });
const BOTS = { andGroup: { expressions: [eq("deviceCategory", "desktop"), eq("sessionDefaultChannelGroup", "Direct"), { notExpression: eq("country", "Taiwan") }] } };
const NOT_BOTS = { notExpression: BOTS };
const clean = (reqs, real) => reqs.map(r => {
  const ex = [NOT_404].concat(real ? [NOT_BOTS] : []).concat(r.dimensionFilter ? [r.dimensionFilter] : []);
  return { ...r, dimensionFilter: ex.length > 1 ? { andGroup: { expressions: ex } } : ex[0] };
});
async function batch(env, property, reqs, real) {
  try { return await gaBatch(env, property, clean(reqs, real)); }
  catch { try { return await gaBatch(env, property, clean(reqs, false)); } catch { return await gaBatch(env, property, reqs); } }
}

export async function websiteStats(env, days, all) {
  const real = !all;
  days = [1, 7, 28, 90].includes(+days) ? +days : 28;
  const hourly = days === 1;
  const property = (await getSetting(env, "ga_property_id")) || env.GA_PROPERTY_ID || "";
  const base = { property, measurementId: env.GA_MEASUREMENT_ID || "", days };
  if (!property) return { ...base, state: "no-property" };
  if (!(await connected(env))) return { ...base, state: "not-connected" };
  if (!(await hasAnalyticsAccess(env))) return { ...base, state: "needs-reconnect" };

  const KPI = ["activeUsers", "newUsers", "sessions", "screenPageViews", "averageSessionDuration", "engagementRate"];
  const cur = { startDate: hourly ? "today" : `${days - 1}daysAgo`, endDate: "today", name: "cur" };
  const prev = { startDate: `${2 * days - 1}daysAgo`, endDate: `${days}daysAgo`, name: "prev" };
  const d = { days: days - 1 };

  const [a, b] = await Promise.all([
    batch(env, property, [
      { dateRanges: [cur, prev], metrics: KPI.map(name => ({ name })),
        // Today: compare with yesterday up to the same hour, not the whole of yesterday
        ...(hourly ? { dimensionFilter: { filter: { fieldName: "hour", inListFilter: { values: Array.from({ length: new Date(Date.now() + 8 * 3600e3).getUTCHours() + 1 }, (_, h) => String(h).padStart(2, "0")) } } } } : {}) },
      { dateRanges: [cur], dimensions: [{ name: hourly ? "hour" : "date" }], metrics: [{ name: "activeUsers" }, { name: "screenPageViews" }],
        orderBys: [{ dimension: { dimensionName: hourly ? "hour" : "date" } }], limit: 100 },
      { dateRanges: [cur], dimensions: [{ name: "pagePath" }, { name: "pageTitle" }],
        metrics: [{ name: "screenPageViews" }, { name: "activeUsers" }, { name: "userEngagementDuration" }],
        orderBys: [{ metric: { metricName: "screenPageViews" }, desc: true }], limit: 15 },
      table("channels", "sessionDefaultChannelGroup", ["sessions", "engagedSessions"], 10, d),
      table("countries", "country", "activeUsers", 10, d),
    ], real),
    batch(env, property, [
      table("sources", "sessionSource", "sessions", 10, d),
      table("devices", "deviceCategory", "sessions", 5, d),
      table("events", "eventName", "eventCount", 10, { ...d,
        filter: { filter: { fieldName: "eventName", inListFilter: { values: ["generate_lead", "contact_form", "click", "file_download", "form_submit"] } } } }),
      table("landing", "landingPagePlusQueryString", "sessions", 10, d),
    ], real),
  ]);

  // KPI totals: one row per date range (the API adds a dateRange dimension)
  const tot = {};
  for (const r of a[0].rows || []) {
    const which = r.dimensionValues?.[0]?.value || "cur";
    tot[which] = Object.fromEntries(KPI.map((k, i) => [k, +r.metricValues[i].value]));
  }
  let botVisits = null;
  if (real) { try { const [bv] = await gaBatch(env, property, [{ dateRanges: [cur], metrics: [{ name: "sessions" }], dimensionFilter: { andGroup: { expressions: [NOT_404, BOTS] } } }]); botVisits = +(bv.rows?.[0]?.metricValues?.[0]?.value || 0); } catch {} }
  let active = null, timeZone = "";
  try { active = await gaRealtime(env, property); } catch {}
  try { timeZone = await gaTimeZone(env, property); } catch (e) { timeZone = "unknown: " + e.message.slice(0, 120); }

  // Fill missing days with zeros so the chart has one point per day
  const byDate = Object.fromEntries(rows(a[1], 1).map(r => [r.dims[0], r.vals]));
  const daily = [];
  if (hourly) {
    // Today, hour by hour (Taipei time), up to the current hour
    const nowH = Math.max(new Date(Date.now() + 8 * 3600e3).getUTCHours(), ...Object.keys(byDate).map(Number).filter(n => n < 24));
    for (let h = 0; h <= nowH; h++) { const key = String(h).padStart(2, "0"); const v = byDate[key] || [0, 0]; daily.push({ hour: key, users: v[0], views: v[1] }); }
  } else for (let i = days - 1; i >= 0; i--) {
    const t = new Date(Date.now() - i * 864e5);
    const key = t.toISOString().slice(0, 10).replace(/-/g, "");
    const v = byDate[key] || [0, 0];
    daily.push({ date: key, users: v[0], views: v[1] });
  }

  // Real form submissions from the site's own database over the same period
  const since = new Date(Date.now() + 8 * 3600e3 - (days - 1) * 864e5).toISOString().slice(0, 10);
  const own = await env.DB.prepare(
    `SELECT (SELECT COUNT(*) FROM bookings WHERE date(created_at) >= ?1) AS bookings,
            (SELECT COUNT(*) FROM messages WHERE date(created_at) >= ?1) AS messages`).bind(since).first();

  return {
    ...base, state: "ok", active, real, botVisits, hourly, timeZone,
    totals: tot.cur || Object.fromEntries(KPI.map(k => [k, 0])),
    previous: tot.prev || null,
    daily,
    pages: rows(a[2], 2).map(r => ({ path: r.dims[0], title: r.dims[1], views: r.vals[0], users: r.vals[1], time: r.vals[1] ? r.vals[2] / r.vals[1] : 0 })),
    channels: rows(a[3], 1).map(r => ({ name: r.dims[0], sessions: r.vals[0], engaged: r.vals[1] })),
    countries: rows(a[4], 1).map(r => ({ name: r.dims[0], users: r.vals[0] })),
    sources: rows(b[0], 1).map(r => ({ name: r.dims[0], sessions: r.vals[0] })),
    devices: rows(b[1], 1).map(r => ({ name: r.dims[0], sessions: r.vals[0] })),
    events: Object.fromEntries(rows(b[2], 1).map(r => [r.dims[0], r.vals[0]])),
    landing: rows(b[3], 1).map(r => ({ path: r.dims[0], sessions: r.vals[0] })),
    own: { bookings: own?.bookings || 0, messages: own?.messages || 0 },
  };
}

// Breakdown used to tell real visitors from automated traffic: visits and engaged visits by country, city, device and channel
export async function trafficSegments(env, days) {
  days = [1, 7, 28, 90].includes(+days) ? +days : 28;
  const property = (await getSetting(env, "ga_property_id")) || env.GA_PROPERTY_ID || "";
  const [r] = await gaBatch(env, property, [{
    dateRanges: [{ startDate: `${days - 1}daysAgo`, endDate: "today" }],
    dimensions: [{ name: "country" }, { name: "city" }, { name: "deviceCategory" }, { name: "sessionDefaultChannelGroup" }],
    metrics: [{ name: "sessions" }, { name: "engagedSessions" }, { name: "activeUsers" }, { name: "averageSessionDuration" }],
    orderBys: [{ metric: { metricName: "sessions" }, desc: true }], limit: 60 }]);
  return rows(r, 4).map(x => ({ country: x.dims[0], city: x.dims[1], device: x.dims[2], channel: x.dims[3], sessions: x.vals[0], engaged: x.vals[1], users: x.vals[2], avg: Math.round(x.vals[3]) }));
}
