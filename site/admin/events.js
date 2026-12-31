// Dashboard section: "Our events" (events hosted by Bubble Tea Island, shown at /our-events/)
(() => {
const SITE = "https://www.bubbleteaisland.com";
const q = s => document.querySelector(s);
const h = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const today = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
let RES = {};
let viewing = +((location.hash.match(/^#events\/(\d+)/) || [])[1] || 0) || null, LOG = {};
let EVS = null, editing = null, busy = false, VIBES = [], vedit = null, SUBS = null, SALES = null, openBuyers = null, EST = null;

const REG = [
  ["stripe", "Sell tickets with Stripe", "Paste the Stripe Payment Link for this event."],
  ["external", "Register on another website", "Luma, Accupass, Meetup, a Google Form…"],
  ["free", "Free, no registration", "People just show up."],
  ["soon", "Coming soon", "Shows the event with a “Tickets coming soon” button."],
];

async function call(path, body) {
  const r = await fetch(path, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {});
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok === false) throw new Error(j.error || "Something went wrong (" + r.status + ")");
  return j;
}
const toast = t => window.toast ? window.toast(t) : alert(t);
const ZERO = ["jpy", "krw", "vnd", "clp", "pyg", "ugx", "xaf", "xof", "bif", "djf", "gnf", "kmf", "mga", "rwf", "vuv", "xpf"];
const money = (v, c) => c ? new Intl.NumberFormat("en-GB", { style: "currency", currency: c.toUpperCase(), maximumFractionDigits: ZERO.includes(c) || c === "twd" ? 0 : 2 }).format(ZERO.includes(c) ? v : v / 100) : "–";
const sum = (list, k, cur) => list.filter(x => x[cur] === list[0][cur]).reduce((n, x) => n + (x[k] || 0), 0);
function salesPanel() {
  if (!SALES) return `<div class="card evsales"><span class="muted">Loading ticket sales from Stripe…</span></div>`;
  if (SALES.configured === false) return `<div class="card evsales"><b>Ticket sales</b><p class="muted">Connect Stripe to see sales here: add a read-only Stripe key to the website (see the steps in our chat). Until then, sales are in your Stripe dashboard.</p></div>`;
  if (SALES.error) return `<div class="card evsales"><b>Ticket sales</b><p class="muted">Couldn't read Stripe: ${h(SALES.error)}</p></div>`;
  const ev = SALES.events.filter(e => e.linked);
  if (!ev.length) return `<div class="card evsales"><b>Ticket sales</b><p class="muted">No event is selling tickets through Stripe yet.</p></div>`;
  const cur = ev[0].currency, pc = (ev.find(e => e.payout_currency) || {}).payout_currency;
  const mixed = ev.some(e => e.currency !== cur);
  const tiles = [["Tickets sold", ev.reduce((n, e) => n + e.tickets, 0)], ["Orders", ev.reduce((n, e) => n + e.orders, 0)],
    ["Ticket revenue", money(sum(ev, "gross", "currency"), cur)], ["Refunded", money(sum(ev, "refunded", "currency"), cur)],
    ["Stripe fees", pc ? money(ev.reduce((n, e) => n + e.fees, 0), pc) : "–"], ["Net payout", pc ? money(ev.reduce((n, e) => n + e.net, 0), pc) : "–"]];
  return `<div class="card evsales"><div class="evsh"><b>Ticket sales, all events</b><span class="muted">From Stripe, ${new Date(SALES.checked_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })} · <button class="lnk" type="button" data-ev-refresh>Refresh</button></span></div>
    <div class="evtiles">${tiles.map(([k, v]) => `<div><span>${k}</span><b>${h(String(v))}</b></div>`).join("")}</div>
    ${mixed ? `<p class="muted">Totals only add up events sold in ${cur.toUpperCase()}.</p>` : ""}
    <p class="muted small">Net payout is what reaches the bank after Stripe fees, in your payout currency. Refunds don't give back Stripe's fee.</p></div>`;
}
function eventSales(e) {
  if (!SALES || !SALES.events) return "";
  const s = SALES.events.find(x => x.id === e.id);
  if (!s) return "";
  if (!s.linked) return `<span class="evsale warn">Stripe link not found. Check the link in the event.</span>`;
  const seats = s.limit ? ` · ${s.orders}/${s.limit} orders` : "";
  return `<span class="evsale"><b>${s.tickets} ticket${s.tickets === 1 ? "" : "s"}</b> · ${money(s.gross, s.currency)}${s.refunded ? " · " + money(s.refunded, s.currency) + " refunded" : ""}${s.payout_currency ? " · net " + money(s.net, s.payout_currency) : ""}${seats}${s.buyers.length ? ` · <button class="lnk" type="button" data-ev-buyers="${e.id}">${openBuyers === e.id ? "Hide" : "See"} buyers</button>` : ""}</span>`;
}
function buyersList(e, force) {
  const s = SALES && SALES.events && SALES.events.find(x => x.id === e.id);
  if (!s || (!force && openBuyers !== e.id) || !s.buyers.length) return "";
  return `<div class="card evbuyers"><table><thead><tr><th>Name</th><th>Email</th><th>Tickets</th><th>Paid</th><th>Notes</th><th>Date</th><th>Ticket email</th></tr></thead><tbody>${s.buyers.map(b => `<tr${b.refunded ? ' class="ref"' : ""}><td>${h(b.name)}</td><td>${h(b.email)}</td><td>${b.qty}</td><td>${money(b.amount, s.currency)}${b.refunded ? "<br><small>" + money(b.refunded, s.currency) + " refunded</small>" : ""}</td><td>${b.fields.map(f => `<small>${h(f[0])}: ${h(f[1])}</small>`).join("<br>")}</td><td>${new Date(b.at * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</td><td>${b.mail && !b.mail.error ? "<small>Sent " + h(b.mail.at.slice(5, 16).replace("-", "/")) + "</small><br>" : b.mail && b.mail.error ? "<small class=\"err\">Not sent: " + h(b.mail.error) + "</small><br>" : "<small>Not sent</small><br>"}<button class="lnk" type="button" data-ev-resend="${h(b.sid)}">${b.mail && !b.mail.error ? "Send again" : "Send now"}</button></td></tr>`).join("")}</tbody></table>
    <button class="btn s" type="button" data-ev-csv="${e.id}">Download list (CSV)</button></div>`;
}
function eventTraffic(e) {
  if (!EST) return "";
  const t = EST[e.slug];
  if (!t || !t.views) return `<span class="evtraf muted">No visits counted yet</span>`;
  const sale = SALES && SALES.events && SALES.events.find(x => x.id === e.id && x.linked);
  const conv = sale && t.visitors ? ` · ${Math.round(sale.orders / t.visitors * 100)}% of visitors bought` : "";
  const src = t.sources.length ? `<br><span class="muted">Top sources: ${t.sources.map(([r, n]) => h(r) + " " + n).join(", ")}</span>` : "";
  return `<span class="evtraf"><b>${t.visitors}</b> visitor${t.visitors === 1 ? "" : "s"} · <b>${t.views}</b> page view${t.views === 1 ? "" : "s"} · <b>${t.clicks}</b> ticket click${t.clicks === 1 ? "" : "s"} (${t.clickers} ${t.clickers === 1 ? "person" : "people"})${t.reserves ? ` · ${t.reserves} pay-at-door reservation${t.reserves === 1 ? "" : "s"}` : ""}${conv}${src}</span>`;
}
async function loadSales() { try { SALES = await call("/admin/api/ticket-sales"); } catch (err) { SALES = { configured: true, error: err.message }; } }
const fdate = s => new Date(s + "T12:00:00Z").toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short", year: "numeric" });

// ---- Mailing list: people who asked to hear about future events ----
function subsView() {
  if (!SUBS) return "Loading…";
  const l = SUBS.list;
  return `<p style="margin:0 0 12px"><b>${l.length} ${l.length === 1 ? "person wants" : "people want"} to hear about future events.</b><br><small>They said yes when they registered.</small></p>
    ${SUBS.warning ? `<p style="color:#b3261e;margin:0 0 12px">${h(SUBS.warning)}</p>` : ""}
    ${l.length ? `<p style="display:flex;gap:10px;flex-wrap:wrap;margin:0 0 14px"><button class="btn g" type="button" data-s-csv>Download list (CSV)</button><button class="btn s" type="button" data-s-copy>Copy emails</button></p>
    <div style="max-height:340px;overflow:auto">${l.map(x => `<p style="margin:0;padding:9px 0;border-top:1px solid #eee;display:flex;gap:10px;justify-content:space-between;align-items:center"><span><b>${h(x.name || x.email)}</b>${x.name ? " · " + h(x.email) : ""}<br><small>${h(fdate(x.consent_at.slice(0, 10)))}${x.source ? " · " + h(((EVS || []).find(e => e.slug === x.source) || {}).title || x.source) : ""}</small></span><button class="btn s" type="button" data-s-rm="${x.id}">Remove</button></p>`).join("")}</div>` : ""}`;
}
async function loadSubs() {
  try { SUBS = await call("/admin/api/subscribers"); } catch (err) { SUBS = { list: [], warning: err.message }; }
  const b = q("#evsubs"); if (b) b.innerHTML = subsView();
}
document.addEventListener("click", async ev => {
  const t = ev.target.closest("[data-s-csv],[data-s-copy],[data-s-rm]"); if (!t) return;
  if (t.dataset.sCopy !== undefined) { navigator.clipboard.writeText(SUBS.list.map(x => x.email).join(", ")).then(() => toast("Emails copied. Use BCC so people don't see each other.")); return; }
  if (t.dataset.sCsv !== undefined) {
    // a leading ' stops spreadsheets from running a name that starts like a formula
    const cell = v => { v = String(v || ""); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
    const csv = "\ufeffemail,name,event,date\r\n" + SUBS.list.map(x => [x.email, x.name, x.source, x.consent_at].map(cell).join(",")).join("\r\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); a.download = "bubble-tea-island-mailing-list.csv"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); return;
  }
  if (!confirm("Remove this person from the mailing list?")) return;
  try { await call("/admin/api/subscriber-remove", { id: +t.dataset.sRm }); await loadSubs(); toast("Removed."); } catch (err) { toast(err.message); }
});

function listView() {
  if (!EVS) return `<div class="card empty">Loading…</div>`;
  const up = EVS.filter(e => (e.end_date || e.date) >= today).reverse(), past = EVS.filter(e => (e.end_date || e.date) < today);
  const row = e => {
    const reg = { stripe: "Stripe tickets", external: "Other website", free: "Free", soon: "Coming soon" }[e.reg_type] || "";
    return `<div class="card evrow">
      <div class="evth" style="${e.poster ? `background-image:url('/media/poster/${h(e.poster)}')` : ""}"></div>
      <div><b><button class="lnk evt" type="button" data-ev-open="${e.id}">${h(e.title)}</button></b><span>${h(fdate(e.date))}${e.start_time ? " · " + h(e.start_time) : ""}${e.venue ? " · " + h(e.venue) : ""}</span>
        ${eventSales(e)}${eventTraffic(e)}
        <span class="evbadges"><i class="${e.status === "published" ? "pub" : "dr"}">${e.status === "published" ? "Published" : "Draft"}</i><i>${reg}</i>${e.sold_out ? "<i class=so>Sold out</i>" : ""}</span></div>
      <div class="acts"><button class="btn g" type="button" data-ev-open="${e.id}">Dashboard</button><button class="btn s" type="button" data-ev-edit="${e.id}">Edit</button>
        <a class="btn s" style="display:inline-flex;align-items:center;text-decoration:none;color:var(--ink)" href="/our-events/${h(e.slug)}/${e.status === "published" ? "" : "?preview"}" target="_blank" rel="noopener">${e.status === "published" ? "View" : "Preview"}</a></div>
    </div>${buyersList(e)}`;
  };
  return `<div class="evtop"><div><h2>Our events</h2><p>Events you host. Published ones appear on <a href="/our-events/" target="_blank" rel="noopener">/our-events/</a>, at the top of Events in Taipei, and in the header button while tickets are on sale.</p></div>
    <button class="btn g" type="button" data-ev-new>+ New event</button></div>
    ${salesPanel()}
    ${up.length ? up.map(row).join("") : `<div class="card empty">No upcoming events yet. Click “New event” to add one.</div>`}
    ${past.length ? `<h3 class="evh">Past events</h3>` + past.map(row).join("") : ""}
    <h3 class="evh">Mailing list</h3><div class="card" id="evsubs">${subsView()}</div>`;
}

function field(id, label, val, o = {}) {
  const attrs = `id="${id}" ${o.type ? `type="${o.type}"` : ""} ${o.ph ? `placeholder="${h(o.ph)}"` : ""} ${o.req ? "required" : ""}`;
  return `<label class="evf ${o.cls || ""}"><span>${label}${o.hint ? `<small>${o.hint}</small>` : ""}</span>${o.area ? `<textarea ${attrs} rows="${o.area}">${h(val)}</textarea>` : `<input ${attrs} value="${h(val)}">`}</label>`;
}

// ---- Vibes: themed backgrounds for the event page ----
const seg = s => [...new Intl.Segmenter("en", { granularity: "grapheme" }).segment(s)].map(x => x.segment).filter(x => x.trim());
const bit = i => i.t === "i" ? `<img src="/media/poster/${h(i.v)}" alt="">` : h(i.v);
function vibeField(e) {
  const opts = [{ key: "", name: "Neutral", bg: "#ffffff", accent: "#eec399", show: "" },
    { key: "lunar-new-year", name: "Lunar New Year", bg: "#fff4e2", accent: "#d8301c", show: "🧧🏮🍊" },
    ...VIBES.map(v => ({ key: "v" + v.id, id: v.id, name: v.name, bg: v.bg, accent: v.accent, show: v.items.slice(0, 3).map(bit).join("") }))];
  return `<fieldset class="evreg" id="evvibe"><legend>Vibe</legend>
    <p class="vhint">Changes the background and colours of this event's page.</p>
    <div class="vopts">${opts.map(o => `<label class="vopt" style="--b:${h(o.bg)};--a:${h(o.accent)}"><input type="radio" name="ev_vibe" value="${h(o.key)}" ${(e.vibe || "") === o.key ? "checked" : ""}><i>${o.show}<u></u></i><b>${h(o.name)}</b>${o.id ? `<button type="button" data-v-edit="${o.id}">Edit</button>` : ""}</label>`).join("")}
      <button type="button" class="vopt vnew" data-v-new><i>+</i><b>New vibe</b></button></div>
    ${vedit ? vibeEditor() : ""}</fieldset>`;
}
function vibeEditor() {
  const v = vedit, em = v.items.filter(i => i.t === "e").map(i => i.v).join(" "), im = v.items.filter(i => i.t === "i");
  return `<div class="vedit"><b class="vh">${v.id ? "Edit vibe" : "New vibe"}</b>
    <div class="evgrid two">${field("v_name", "Name", v.name, { ph: "Halloween" })}${field("v_emoji", "Floating emoji", em, { ph: "🎃 👻 🍂" })}</div>
    <div class="evgrid"><label class="evf"><span>Background</span><input type="color" id="v_bg" value="${h(v.bg)}"></label><label class="evf"><span>Buttons and prices</span><input type="color" id="v_accent" value="${h(v.accent)}"></label>
      <label class="evf"><span>How much floats</span><select id="v_amount">${[["few", "A little"], ["normal", "Normal"], ["many", "A lot"]].map(([k, t]) => `<option value="${k}" ${v.amount === k ? "selected" : ""}>${t}</option>`).join("")}</select></label></div>
    <div class="vimgs"><span>Your own images <small>Optional. Small PNGs with a transparent background look best.</small></span>${im.map(i => `<button type="button" title="Remove" data-v-rmimg="${h(i.v)}">${bit(i)}<em>×</em></button>`).join("")}<button type="button" class="btn s" data-v-addimg>Add image</button><input type="file" id="v_file" accept="image/png,image/webp,image/jpeg" hidden></div>
    <div class="vprev" id="v_prev"></div>
    <div class="evfoot"><button class="btn g" type="button" data-v-save>Save vibe</button><button class="btn s" type="button" data-v-cancel>Cancel</button>${v.id ? `<button class="btn r" type="button" data-v-del="${v.id}">Delete vibe</button>` : ""}</div></div>`;
}
function readVibe() {
  if (!vedit || !q("#v_name")) return;
  Object.assign(vedit, { name: q("#v_name").value, bg: q("#v_bg").value, accent: q("#v_accent").value, amount: q("#v_amount").value,
    items: [...seg(q("#v_emoji").value).map(v => ({ t: "e", v })), ...vedit.items.filter(i => i.t === "i")].slice(0, 8) });
}
function vibePreview() {
  const p = q("#v_prev"); if (!p) return;
  const spots = [[4, 14, -14], [17, 58, 10], [31, 20, 8], [66, 60, -10], [78, 16, 12], [90, 52, -8], [48, 70, 6], [57, 8, -6]];
  p.style.background = vedit.bg;
  p.innerHTML = (vedit.items.length ? spots.slice(0, { few: 4, normal: 6, many: 8 }[vedit.amount]).map(([x, y, r], i) => `<i style="left:${x}%;top:${y}%;transform:rotate(${r}deg)">${bit(vedit.items[i % vedit.items.length])}</i>`).join("") : "") + `<div><b>${h(vedit.name || "Your event")}</b><u style="background:${h(vedit.accent)}">Save your seat</u></div>`;
}

function formView() {
  const e = editing;
  const thanks = `${SITE}/our-events/${e.slug || "your-event"}/?paid=1`;
  return `<div class="evtop"><div><button class="btn s" type="button" data-ev-back>${viewing ? "← Event dashboard" : "← All events"}</button></div></div>
  <form id="evform" class="card evform" novalidate>
    <h2>${e.id ? "Edit event" : "New event"}</h2>
    <div class="evcols">
      <div class="evposter">
        <span class="lbl">Poster</span>
        <div class="evdrop" id="evdrop" style="${e.poster ? `background-image:url('/media/poster/${h(e.poster)}')` : ""}">${e.poster ? "" : "<span>Click to add the poster<br><small>JPG or PNG. Portrait (4:5) looks best.</small></span>"}</div>
        <input type="file" id="evfile" accept="image/jpeg,image/png,image/webp" hidden>
        ${e.poster ? `<button class="btn s" type="button" data-ev-rmposter>Remove poster</button>` : ""}
      </div>
      <div class="evmain">
        ${field("ev_title", "Event name", e.title, { req: 1, ph: "Chinese New Year's Eve dinner" })}
        ${field("ev_short", "Short name for the header button", e.short_title, { ph: "CNY Eve", hint: "Optional. Shown as “CNY Eve · Tickets” at the top of the site." })}
        <div class="evgrid">
          ${field("ev_date", "Date", e.date, { type: "date", req: 1 })}
          ${field("ev_start", "Starts", e.start_time, { type: "time" })}
          ${field("ev_endt", "Ends", e.end_time, { type: "time" })}
          ${field("ev_enddate", "Last day", e.end_date, { type: "date", hint: "Only for events over several days" })}
        </div>
        ${field("ev_venue", "Venue", e.venue, { ph: "Name of the restaurant or place" })}
        <div class="evgrid two">${field("ev_addr", "Address", e.address, { ph: "No. 1, Section 1, … Taipei" })}${field("ev_map", "Google Maps link", e.map_url, { ph: "https://maps.app.goo.gl/…" })}</div>
        ${field("ev_summary", "One-line summary", e.summary, { ph: "A relaxed dinner for internationals spending New Year's Eve in Taipei.", hint: "Shown on event cards and when the link is shared." })}
        ${field("ev_body", "Full description", e.body, { area: 8, hint: "Leave an empty line between paragraphs. Start lines with “- ” for a list." })}
        <div class="evgrid two">${field("ev_door", "Price at the door", e.door_price, { ph: "NT$888", hint: "Optional. Adds a “keep my seat, pay at the door” form." })}${field("ev_dseats", "Pay-at-the-door seats", e.door_seats || "", { type: "number", hint: "Leave empty for no limit" })}</div>
        <div class="evgrid two">${field("ev_price", "Price", e.price, { ph: "NT$1,200, dinner and one drink included" })}${field("ev_hosts", "Hosted by", e.hosts, { ph: "Bubble Tea Island", hint: "Optional, e.g. “Bubble Tea Island, Polylocal and friends”" })}</div>
      </div>
    </div>

    ${vibeField(e)}

    <fieldset class="evreg"><legend>Registration</legend>
      <div class="evopts">${REG.map(([v, t, d]) => `<label class="evopt"><input type="radio" name="ev_reg" value="${v}" ${e.reg_type === v ? "checked" : ""}><b>${t}</b><small>${d}</small></label>`).join("")}</div>
      <div id="ev_regurl" class="evgrid two">${field("ev_url", e.reg_type === "stripe" ? "Stripe Payment Link" : "Registration link", e.reg_url, { ph: e.reg_type === "stripe" ? "https://buy.stripe.com/…" : "https://lu.ma/…" })}${field("ev_label", "Button text", e.reg_label, { ph: e.reg_type === "stripe" ? "Get tickets" : e.reg_type === "external" ? "Register" : e.reg_type === "free" ? "Free entry, no registration needed" : "Tickets coming soon", hint: "Optional" })}</div>
      ${e.reg_type === "stripe" ? `<div class="evhelp"><b>Setting up the Stripe link</b>
        <ol><li>In Stripe, go to <b>Payment Links → New</b> and add the ticket as a product with its price. Add one product per ticket type if you have several.</li>
        <li>Open the <b>After payment</b> tab, choose <b>Don't show confirmation page</b> and redirect customers to:<br><code id="ev_thanks">${h(thanks)}</code> <button class="btn s" type="button" data-ev-copy>Copy</button></li>
        <li>Optional: under <b>Options</b>, limit the number of payments to your number of seats.</li>
        <li>Create the link, then paste it above.</li></ol></div>` : ""}
      <label class="evcheck"><input type="checkbox" id="ev_sold" ${e.sold_out ? "checked" : ""}> Sold out <small>Shows “Sold out” instead of the ticket button.</small></label>
    </fieldset>

    ${field("ev_slug", "Web address", e.slug, { ph: "made from the name if left empty", hint: SITE + "/our-events/…/" })}

    <div class="evfoot">
      <button class="btn g" type="submit" data-status="published">${e.status === "published" ? "Save changes" : "Publish"}</button>
      <button class="btn s" type="submit" data-status="draft">${e.status === "published" ? "Unpublish (back to draft)" : "Save as draft"}</button>
      ${e.id ? `<button class="btn r" type="button" data-ev-del="${e.id}">Delete event</button>` : ""}
    </div>
  </form>${e.id && e.door_price ? `<div class="card" id="evres"><h2>Paying at the door</h2><div>Loading…</div></div>` : ""}`;
}

function readForm() {
  const v = id => (q("#" + id) || {}).value || "";
  return Object.assign({}, editing, {
    title: v("ev_title"), short_title: v("ev_short"), date: v("ev_date"), start_time: v("ev_start"), end_time: v("ev_endt"), end_date: v("ev_enddate"),
    venue: v("ev_venue"), address: v("ev_addr"), map_url: v("ev_map"), summary: v("ev_summary"), body: v("ev_body"), price: v("ev_price"), hosts: v("ev_hosts"),
    reg_type: (document.querySelector("[name=ev_reg]:checked") || {}).value || "soon", reg_url: v("ev_url"), reg_label: v("ev_label"),
    vibe: (document.querySelector("[name=ev_vibe]:checked") || { value: editing.vibe || "" }).value, door_price: v("ev_door"), door_seats: +v("ev_dseats") || 0, sold_out: q("#ev_sold") && q("#ev_sold").checked ? 1 : 0, slug: v("ev_slug"),
  });
}

function draw() {
  q("#app").innerHTML = editing ? formView() : viewing && EVS ? dashView() : listView();
  sideList();
  if (!editing && viewing && EVS) { if (!LOG[viewing]) loadLog(viewing); drawChartTip(); loadRes(viewing); if (window.advisorMount) window.advisorMount(q("#evadv"), "event:" + viewing); }
  if (!editing && EVS && !SUBS) loadSubs();
  if (editing) { updateRegUrl(); loadRes(editing.id); vibePreview(); }
}
function updateRegUrl() {
  const t = (document.querySelector("[name=ev_reg]:checked") || {}).value;
  const box = q("#ev_regurl"); if (!box) return;
  box.querySelector("label").style.display = t === "stripe" || t === "external" ? "" : "none";
}

async function loadRes(id) {
  const box = q("#evres"); if (!box || !id) return;
  try {
    const r = await call("/admin/api/reservations?event=" + id);
    const first = RES[id] === undefined; RES[id] = r.length; if (first && viewing === id && !editing) setTimeout(draw, 0);
    box.innerHTML = `<h2 class="dh">Paying at the door (${r.length})</h2>` + (r.length ? r.map(x => `<p><b>${h(x.name)}</b> · ${h(x.email)}${x.diet ? " · " + h(x.diet) : ""} <button class="btn s" type="button" data-res-del="${x.id}">Remove</button></p>`).join("") : "<p>No reservations yet.</p>");
  } catch (err) { box.lastElementChild.textContent = err.message; }
}
async function load() { const r = await call("/admin/api/hosted"); EVS = Array.isArray(r) ? r : []; VIBES = await call("/admin/api/vibes"); }

// Resize the poster in the browser (max 1600px on the long side) before uploading
async function upload(file, max = 1600) {
  const img = new Image(); img.src = URL.createObjectURL(file); await img.decode();
  const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement("canvas"); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
  const x = c.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise(r => c.toBlob(r, "image/webp", 0.86));
  const r = await fetch("/admin/api/hosted-poster", { method: "POST", headers: { "content-type": "image/webp" }, body: blob });
  const j = await r.json(); if (!j.ok) throw new Error(j.error); return j.name;
}

window.renderEvents = async () => {
  draw();
  if (!EVS) { try { await load(); } catch (err) { q("#app").innerHTML = `<div class="card empty">${h(err.message)}</div>`; return; } draw(); }
  if (!SALES) { await Promise.all([loadSales(), call("/admin/api/event-stats").then(r => { EST = r; }).catch(() => { EST = {}; })]); if (!editing) draw(); }
};

document.head.insertAdjacentHTML("beforeend", `<style>
.vhint{margin:0 0 12px;font-size:14px;color:#666}
.vopts{display:flex;flex-wrap:wrap;gap:12px}
.vopt{position:relative;width:148px;border:1.5px solid #e2dbd2;border-radius:14px;background:#fff;padding:0 0 10px;cursor:pointer;text-align:center;font-family:Poppins,sans-serif;overflow:hidden;color:var(--ink)}
.vopt input{position:absolute;opacity:0}
.vopt:has(input:checked){border-color:var(--green);box-shadow:0 0 0 2px var(--green)}
.vopt:has(input:focus-visible){outline:2px solid var(--green);outline-offset:3px}
.vopt i{font-style:normal;display:flex;align-items:center;justify-content:center;gap:4px;height:76px;background:var(--b);font-size:22px;border-bottom:1px solid #eee;margin-bottom:8px;position:relative}
.vopt i u{position:absolute;bottom:7px;width:44px;height:8px;border-radius:9px;background:var(--a)}
.vopt i img{width:26px;height:26px;object-fit:contain}
.vopt b{font-weight:600;font-size:14px;display:block;padding:0 6px}
.vopt button{border:0;background:none;color:var(--green);font:500 13px Poppins,sans-serif;text-decoration:underline;cursor:pointer;padding:2px 6px}
.vnew i{font-size:30px;color:var(--green);background:#f7f4f0}
.vedit{margin-top:16px;border:1px solid #e2dbd2;border-radius:14px;padding:18px;display:grid;gap:14px;background:#fcfaf7}
.vedit .vh{font:600 17px Poppins,sans-serif}
.vedit input[type=color]{padding:4px;height:46px;cursor:pointer}
.vedit select{width:100%;height:46px;border:1px solid #d6d6d6;border-radius:10px;padding:0 10px;font:400 15px Roboto,sans-serif;background:#fff}
.vimgs{display:flex;flex-wrap:wrap;gap:10px;align-items:center;font:500 14px Poppins,sans-serif}
.vimgs small{display:block;font:400 13px Roboto,sans-serif;color:#777}
.vimgs button[data-v-rmimg]{position:relative;width:48px;height:48px;border:1px solid #ddd;border-radius:10px;background:#fff;padding:4px;cursor:pointer}
.vimgs button img{width:100%;height:100%;object-fit:contain}
.vimgs em{position:absolute;top:-7px;right:-7px;width:18px;height:18px;border-radius:50%;background:#b3261e;color:#fff;font:600 13px/18px Roboto,sans-serif}
.vprev{position:relative;height:150px;border-radius:14px;overflow:hidden;box-shadow:inset 0 0 0 1px rgba(0,0,0,.08);display:grid;place-items:center;text-align:center;color:#22252a}
.vprev>i{position:absolute;font-style:normal;font-size:30px;line-height:1}
.vprev>i img{width:36px;height:36px;object-fit:contain}
.vprev>div{position:relative}
.vprev b{display:block;font:700 22px Poppins,sans-serif;margin-bottom:8px}
.vprev u{display:inline-block;text-decoration:none;border-radius:99px;padding:7px 18px;font:600 14px Poppins,sans-serif;color:#fff}
</style>`);
document.addEventListener("click", async ev => {
  const rs = ev.target.closest("[data-ev-resend]");
  if (rs) {
    if (!confirm("Send the ticket confirmation email to this buyer?")) return;
    rs.disabled = true; rs.textContent = "Sending…";
    try { const j = await (await fetch("/admin/api/ticket-resend", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ session: rs.dataset.evResend }) })).json();
      if (!j.ok) throw new Error(j.error || "Failed");
      rs.textContent = "Sent to " + j.to; SALES = null; }
    catch (err) { rs.disabled = false; rs.textContent = "Try again"; alert("The email wasn't sent: " + err.message); }
    return;
  }
  const b = ev.target.closest("[data-ev-buyers],[data-ev-refresh],[data-ev-csv]");
  if (b) {
    if (b.dataset.evBuyers) { openBuyers = openBuyers === +b.dataset.evBuyers ? null : +b.dataset.evBuyers; draw(); }
    else if (b.dataset.evRefresh !== undefined) { SALES = null; draw(); await Promise.all([loadSales(), call("/admin/api/event-stats").then(r => { EST = r; }).catch(() => {})]); draw(); }
    else if (b.dataset.evCsv) {
      const s = SALES.events.find(x => x.id === +b.dataset.evCsv), cell = v => '"' + String(v ?? "").replace(/"/g, '""') + '"';
      const keys = [...new Set(s.buyers.flatMap(x => x.fields.map(f => f[0])))];
      const rows = [["Name", "Email", "Tickets", "Paid", "Refunded", "Date", ...keys], ...s.buyers.map(x => [x.name, x.email, x.qty, money(x.amount, s.currency), x.refunded ? money(x.refunded, s.currency) : "", new Date(x.at * 1000).toISOString().slice(0, 10), ...keys.map(k => (x.fields.find(f => f[0] === k) || [])[1] || "")])];
      const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([rows.map(r => r.map(cell).join(",")).join("\n")], { type: "text/csv" })); a.download = s.slug + "-buyers.csv"; a.click();
    }
    return;
  }
  const t = ev.target.closest("[data-ev-new],[data-ev-edit],[data-ev-back],[data-ev-del],[data-ev-copy],[data-ev-rmposter],#evdrop");
  if (!t) return;
  if (t.id === "evdrop") { q("#evfile").click(); return; }
  if (t.dataset.evNew !== undefined) { editing = { reg_type: "stripe", status: "draft", hosts: "" }; draw(); window.scrollTo({ top: 0 }); return; }
  if (t.dataset.evEdit) { editing = Object.assign({}, EVS.find(e => e.id === +t.dataset.evEdit)); draw(); window.scrollTo({ top: 0 }); return; }
  if (t.dataset.evBack !== undefined) { editing = null; vedit = null; draw(); window.scrollTo({ top: 0 }); return; }
  if (t.dataset.evCopy !== undefined) { navigator.clipboard.writeText(q("#ev_thanks").textContent).then(() => toast("Copied.")); return; }
  if (t.dataset.evRmposter !== undefined) { editing = readForm(); editing.poster = ""; draw(); return; }
  if (t.dataset.evDel) {
    if (!confirm("Delete this event and its poster for good? This can't be undone.")) return;
    try { await call("/admin/api/hosted-delete", { id: +t.dataset.evDel }); editing = null; await load(); draw(); toast("Event deleted."); } catch (err) { toast(err.message); }
  }
});
document.addEventListener("click", async ev => {
  const b = ev.target.closest("[data-res-del]"); if (!b || !confirm("Remove this reservation? The guest isn't told automatically.")) return;
  try { await call("/admin/api/reservation-delete", { id: +b.dataset.resDel }); loadRes(editing ? editing.id : viewing); } catch (err) { toast(err.message); }
});
document.addEventListener("change", async ev => {
  if (ev.target.name === "ev_reg") { editing = readForm(); draw(); return; }
  if (ev.target.id === "evfile" && ev.target.files[0]) {
    const d = q("#evdrop"); d.innerHTML = "<span>Uploading…</span>";
    try { const name = await upload(ev.target.files[0]); editing = readForm(); editing.poster = name; draw(); toast("Poster added. Remember to save."); }
    catch (err) { d.innerHTML = "<span>Upload failed. Try another image.</span>"; toast(err.message); }
  }
});
const keep = () => { editing = readForm(); readVibe(); };
document.addEventListener("click", async ev => {
  const t = ev.target.closest("[data-v-new],[data-v-edit],[data-v-save],[data-v-cancel],[data-v-del],[data-v-addimg],[data-v-rmimg]");
  if (!t) return;
  ev.preventDefault(); keep();
  if (t.dataset.vNew !== undefined) { vedit = { name: "", bg: "#fff3e0", accent: "#c2500f", amount: "normal", items: [] }; draw(); q("#v_name").focus(); return; }
  if (t.dataset.vEdit) { vedit = JSON.parse(JSON.stringify(VIBES.find(v => v.id === +t.dataset.vEdit))); draw(); q("#v_name").focus(); return; }
  if (t.dataset.vCancel !== undefined) { vedit = null; draw(); return; }
  if (t.dataset.vAddimg !== undefined) { q("#v_file").click(); return; }
  if (t.dataset.vRmimg) { vedit.items = vedit.items.filter(i => i.v !== t.dataset.vRmimg); draw(); return; }
  try {
    if (t.dataset.vSave !== undefined) {
      const r = await call("/admin/api/vibe-save", vedit); VIBES = await call("/admin/api/vibes"); editing.vibe = "v" + r.id; vedit = null; draw(); toast("Vibe saved. Save the event to use it.");
    } else if (t.dataset.vDel) {
      if (!confirm("Delete this vibe? Events that use it go back to Neutral.")) return;
      await call("/admin/api/vibe-delete", { id: +t.dataset.vDel }); if (editing.vibe === "v" + t.dataset.vDel) editing.vibe = "";
      for (const e of EVS) if (e.vibe === "v" + t.dataset.vDel) e.vibe = "";
      VIBES = await call("/admin/api/vibes"); vedit = null; draw(); toast("Vibe deleted.");
    }
  } catch (err) { toast(err.message); }
});
document.addEventListener("change", async ev => {
  if (ev.target.id === "v_file" && ev.target.files[0]) {
    try { const name = await upload(ev.target.files[0], 200); keep(); if (vedit.items.length >= 8) vedit.items.pop(); vedit.items.push({ t: "i", v: name }); draw(); }
    catch (err) { toast(err.message || "Upload failed. Try another image."); }
  }
});
document.addEventListener("keydown", ev => { if (ev.key === "Enter" && /^v_(name|emoji)$/.test(ev.target.id)) ev.preventDefault(); });
document.addEventListener("input", ev => { if (vedit && /^v_/.test(ev.target.id) && ev.target.id !== "v_file") { readVibe(); vibePreview(); } });
document.addEventListener("input", ev => {
  if (ev.target.id === "ev_slug" || ev.target.id === "ev_title") {
    const el = q("#ev_thanks"); if (!el) return;
    const s = (q("#ev_slug").value || (q("#ev_title").value + "-" + (q("#ev_date").value || "").slice(0, 4))).toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 70);
    el.textContent = `${SITE}/our-events/${s || "your-event"}/?paid=1`;
  }
});
document.addEventListener("submit", async ev => {
  if (ev.target.id !== "evform") return;
  ev.preventDefault(); if (busy) return;
  const d = readForm(); d.status = (ev.submitter && ev.submitter.dataset.status) || "draft";
  busy = true;
  try {
    const r = await call("/admin/api/hosted-save", d);
    await load(); editing = Object.assign({}, EVS.find(e => e.id === r.id)); draw();
    toast(d.status === "published" ? "Published. It's live on the site within a couple of minutes." : "Saved as a draft. Use Preview to check it.");
  } catch (err) { toast(err.message); }
  busy = false;
});
// ---- Event dashboard: sales over time, goal, where it's promoted, to-dos, notes, costs ----
const CHANNELS = ["Instagram", "Facebook group", "Facebook page", "LinkedIn", "Threads", "LINE group", "WhatsApp group", "Newsletter", "Meetup", "Luma / Accupass", "Partner organisation", "Discord", "Reddit", "Email", "Flyer or poster", "Word of mouth", "Other"];
const tpeDay = sec => new Date((sec + 8 * 3600) * 1000).toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const dayDiff = (a, b) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 864e5);
const short = d => new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "short" });
const nt = n => (n < 0 ? "−" : "") + "NT$" + Math.abs(Math.round(n)).toLocaleString("en-GB");
const drawChartTip = () => {};
let promoDraft = null;

async function loadLog(id) {
  try { LOG[id] = await call("/admin/api/event-log?event=" + id); } catch (err) { LOG[id] = { error: err.message }; }
  if (viewing === id && !editing) draw();
}
function sideList() {
  const box = q("#sideev"); if (!box) return;
  if (!EVS) { box.innerHTML = ""; return; }
  const list = EVS.filter(e => (e.end_date || e.date) >= addDays(today, -14)).slice().reverse();
  box.innerHTML = list.map(e => `<button type="button" data-ev-open="${e.id}" aria-current="${viewing === e.id && !editing && document.querySelector('[data-section="events"][aria-current="true"]') ? "true" : "false"}">${h(e.short_title || e.title)}<small>${h(short(e.date))}</small></button>`).join("");
}
function items(id, kind) { const l = LOG[id]; return Array.isArray(l) ? l.filter(x => x.kind === kind) : []; }
function saleOf(e) { return SALES && SALES.events ? SALES.events.find(x => x.id === e.id && x.linked) : null; }

function chart(e, s, t, promos, goal) {
  const sales = {};
  if (s) for (const b of s.buyers) { if (b.refunded && b.refunded >= b.amount) continue; const d = tpeDay(b.at); sales[d] = (sales[d] || 0) + b.qty; }
  const visits = Object.fromEntries((t && t.days) || []);
  const known = [...Object.keys(sales), ...Object.keys(visits), ...promos.map(p => p.day).filter(Boolean)].sort();
  let start = known[0] && known[0] < addDays(today, -21) ? known[0] : addDays(today, -21);
  if (e.created_at && e.created_at.slice(0, 10) > start && !known.length) start = e.created_at.slice(0, 10);
  const end = e.date > today ? e.date : (known[known.length - 1] > e.date ? known[known.length - 1] : e.date);
  const n = Math.max(1, dayDiff(start, end));
  const W = 760, H = 230, L = 34, R = 34, T = 16, B = 46, pw = W - L - R, ph = H - T - B;
  const days = Array.from({ length: n + 1 }, (_, i) => addDays(start, i));
  let cum = 0; const cumv = days.map(d => d > today ? null : (cum += sales[d] || 0));
  const top = Math.max(goal || 0, cum, 4) * 1.12, vmax = Math.max(1, ...days.map(d => visits[d] || 0));
  const x = i => L + i / n * pw, y = v => T + ph - v / top * ph, bw = Math.max(2, pw / (n + 1) * .6);
  const pts = cumv.map((v, i) => v === null ? null : [x(i), y(v)]).filter(Boolean);
  const ti = dayDiff(start, today);
  const ticks = days.map((d, i) => [d, i]).filter(([, i]) => i % Math.ceil(n / 7) === 0 || i === n);
  const pm = promos.filter(p => p.day && p.day >= start && p.day <= end);
  return `<svg class="dchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Tickets sold over time, with page visitors and promotion dates">
    ${[0, .5, 1].map(f => `<line x1="${L}" x2="${W - R}" y1="${T + ph * (1 - f)}" y2="${T + ph * (1 - f)}" class="gl"/><text x="${L - 6}" y="${T + ph * (1 - f) + 4}" class="ax" text-anchor="end">${Math.round(top * f)}</text>`).join("")}
    ${days.map((d, i) => visits[d] ? `<rect x="${x(i) - bw / 2}" y="${T + ph - visits[d] / vmax * ph * .35}" width="${bw}" height="${visits[d] / vmax * ph * .35}" class="vb"><title>${short(d)}: ${visits[d]} visitor${visits[d] === 1 ? "" : "s"} on the event page</title></rect>` : "").join("")}
    ${goal ? `<line x1="${L}" x2="${W - R}" y1="${y(goal)}" y2="${y(goal)}" class="goal"/><text x="${W - R}" y="${y(goal) - 6}" class="ax gt" text-anchor="end">Goal ${goal}</text>` : ""}
    ${pts.length ? `<path d="M${pts[0][0]},${T + ph} ${pts.map(p => "L" + p.join(",")).join(" ")} L${pts[pts.length - 1][0]},${T + ph}Z" class="ar"/><path d="M${pts.map(p => p.join(",")).join(" L")}" class="ln"/>` : ""}
    ${days.map((d, i) => sales[d] ? `<circle cx="${x(i)}" cy="${y(cumv[i])}" r="3.5" class="dot"><title>${short(d)}: ${sales[d]} ticket${sales[d] === 1 ? "" : "s"} (total ${cumv[i]})</title></circle>` : "").join("")}
    ${ti >= 0 && ti <= n ? `<line x1="${x(ti)}" x2="${x(ti)}" y1="${T}" y2="${T + ph}" class="today"/><text x="${x(ti)}" y="${T + 10}" class="ax" text-anchor="${ti > n * .85 ? "end" : "start"}" dx="${ti > n * .85 ? -4 : 4}">Today</text>` : ""}
    ${pm.map((p, k) => { const i = dayDiff(start, p.day); return `<g class="pm ${p.status === "posted" ? "" : "pl"}"><line x1="${x(i)}" x2="${x(i)}" y1="${T}" y2="${T + ph + 8}"/><circle cx="${x(i)}" cy="${T + ph + 14}" r="7"/><text x="${x(i)}" y="${T + ph + 17.5}" text-anchor="middle">${k + 1}</text><title>${short(p.day)} · ${h(p.channel)}${p.place ? ": " + h(p.place) : ""}${p.status === "posted" ? "" : " (planned)"}</title></g>`; }).join("")}
    ${ticks.map(([d, i]) => `<text x="${x(i)}" y="${H - 6}" class="ax" text-anchor="middle">${short(d)}</text>`).join("")}
  </svg>`;
}

function dashView() {
  const e = EVS.find(x => x.id === viewing);
  if (!e) { viewing = null; return listView(); }
  const s = saleOf(e), t = EST && EST[e.slug], log = LOG[e.id];
  const promos = items(e.id, "promo"), tasks = items(e.id, "task"), notes = items(e.id, "note").slice().reverse(), costs = items(e.id, "cost");
  const goal = e.ticket_goal || (s && s.limit) || 0, sold = s ? s.tickets : 0;
  const left = dayDiff(today, e.date), costSum = costs.reduce((n, c) => n + c.amount, 0);
  const when = left > 1 ? `In ${left} days` : left === 1 ? "Tomorrow" : left === 0 ? "Today" : `Ended ${-left} day${left === -1 ? "" : "s"} ago`;
  const pc = s && s.payout_currency, net = s && pc ? (ZERO.includes(pc) ? s.net : s.net / 100) : null;
  const door = RES[e.id];
  const tile = (k, v, sub) => `<div><span>${k}</span><b>${v}</b>${sub ? `<small>${sub}</small>` : ""}</div>`;
  const tiles = [
    tile("Tickets sold", SALES ? String(sold) : "…", goal ? `of ${goal} · ${Math.round(sold / goal * 100)}%` : (s ? `${s.orders} order${s.orders === 1 ? "" : "s"}` : "")),
    tile("Ticket revenue", s ? money(s.gross, s.currency) : SALES ? "–" : "…", s && s.refunded ? money(s.refunded, s.currency) + " refunded" : ""),
    tile("Net payout", s && pc ? money(s.net, pc) : SALES ? "–" : "…", "after Stripe fees"),
    tile("Costs", nt(costSum), `${costs.length} item${costs.length === 1 ? "" : "s"}`),
    tile("Profit", net !== null && pc === "twd" ? nt(net - costSum) : "–", net !== null && pc === "twd" ? "net payout minus costs" : "needs Stripe payouts in NT$"),
    tile("Page visitors", t ? String(t.visitors) : EST ? "0" : "…", t && t.visitors && s ? `${Math.round(s.orders / t.visitors * 100)}% bought` : t ? `${t.clickers} clicked tickets` : ""),
  ];
  if (e.door_price) tiles.push(tile("Pay at the door", door === undefined ? "…" : String(door), "reservations"));
  const perDay = goal && left > 0 && sold < goal ? Math.ceil((goal - sold) / left * 10) / 10 : 0;
  const used = new Set(promos.map(p => p.channel)), ideas = CHANNELS.filter(c => !used.has(c) && c !== "Other").slice(0, 8);
  const pd = promoDraft && promoDraft.event_id === e.id ? promoDraft : { event_id: e.id, channel: "", place: "", day: today, url: "", status: "posted", body: "" };
  const err = log && log.error ? `<p class="err">${h(log.error)}</p>` : "";
  const loading = !Array.isArray(log) && !err ? `<p class="muted">Loading…</p>` : "";
  return `<div class="evtop"><div><button class="btn s" type="button" data-ev-home>← All events</button></div></div>
  <div class="card dhead">
    <div class="evth" style="${e.poster ? `background-image:url('/media/poster/${h(e.poster)}')` : ""}"></div>
    <div><h2>${h(e.title)}</h2><p>${h(fdate(e.date))}${e.start_time ? " · " + h(e.start_time) : ""}${e.venue ? " · " + h(e.venue) : ""}</p>
      <span class="evbadges"><i class="when ${left < 0 ? "" : left <= 7 ? "soon" : ""}">${when}</i><i class="${e.status === "published" ? "pub" : "dr"}">${e.status === "published" ? "Published" : "Draft"}</i>${e.sold_out ? "<i class=so>Sold out</i>" : ""}</span></div>
    <div class="acts"><button class="btn g" type="button" data-ev-edit="${e.id}">Edit event</button><a class="btn s" style="display:inline-flex;align-items:center;text-decoration:none;color:var(--ink)" href="/our-events/${h(e.slug)}/${e.status === "published" ? "" : "?preview"}" target="_blank" rel="noopener">${e.status === "published" ? "View page" : "Preview"}</a><button class="lnk" type="button" data-ev-refresh>Refresh</button></div>
  </div>
  <div class="dtiles">${tiles.join("")}</div>
  <div class="dgrid">
    <div class="dcol">
      <section class="card"><div class="dhrow"><h3 class="dh">Sales over time</h3><span class="dleg"><i class="l1"></i>Tickets (total) <i class="l2"></i>Page visitors <i class="l3"></i>Promotion</span></div>
        ${SALES ? chart(e, s, t, promos, goal) : `<p class="muted">Loading sales from Stripe…</p>`}
        <div class="goalrow">${goal ? `<div class="gbar"><i style="width:${Math.min(100, sold / goal * 100)}%"></i></div><span>${sold >= goal ? "Goal reached 🎉" : left > 0 ? `${goal - sold} to go · about ${perDay} a day until the event` : `${goal - sold} short of the goal`}</span>` : `<span class="muted">Set a ticket goal to track progress.</span>`}
          <label class="gset">Goal <input id="d_goal" type="number" min="0" value="${e.ticket_goal || ""}" placeholder="${s && s.limit ? s.limit : "25"}"></label><button class="btn s" type="button" data-d-goal="${e.id}">Save</button></div>
      </section>
      <section class="card"><div class="dhrow"><h3 class="dh">Where it's promoted</h3><span class="muted">${promos.filter(p => p.status === "posted").length} posted · ${promos.filter(p => p.status !== "posted").length} planned</span></div>
        ${err}${loading}
        ${promos.length ? `<div class="plist">${promos.map((p, k) => `<div class="prow ${p.status === "posted" ? "" : "pl"}"><span class="pn">${p.day ? k + 1 : ""}</span><span class="pd">${p.day ? h(short(p.day)) : "No date"}</span><span class="pc">${h(p.channel)}</span><span class="pp">${p.url ? `<a href="${h(p.url)}" target="_blank" rel="noopener">${h(p.place || "Link")}</a>` : h(p.place)}${p.body ? `<small>${h(p.body)}</small>` : ""}</span><button type="button" class="pst" data-d-toggle="${p.id}" title="Switch between planned and posted">${p.status === "posted" ? "Posted" : "Planned"}</button><button type="button" class="px" data-d-del="${p.id}" aria-label="Delete">×</button></div>`).join("")}</div>` : Array.isArray(log) ? `<p class="muted">Nothing logged yet. Add each post, group or partner below, so you can see what brought sales.</p>` : ""}
        <div class="padd">
          <select id="p_ch"><option value="">Channel…</option>${CHANNELS.map(c => `<option ${pd.channel === c ? "selected" : ""}>${c}</option>`).join("")}</select>
          <input id="p_place" placeholder="Where: group, page or partner name" value="${h(pd.place)}">
          <input id="p_day" type="date" value="${h(pd.day)}">
          <input id="p_url" placeholder="Link to the post (optional)" value="${h(pd.url)}">
          <input id="p_body" placeholder="Remarks: reach, who shared it… (optional)" value="${h(pd.body)}">
          <select id="p_st"><option value="posted" ${pd.status === "posted" ? "selected" : ""}>Posted</option><option value="planned" ${pd.status === "planned" ? "selected" : ""}>Planned</option></select>
          <button class="btn g" type="button" data-d-addpromo="${e.id}">Add</button>
        </div>
        ${ideas.length ? `<p class="ideas"><span>Not used yet:</span>${ideas.map(c => `<button type="button" data-d-idea="${h(c)}">${h(c)}</button>`).join("")}</p>` : ""}
        ${t && t.sources && t.sources.length ? `<p class="srcs"><span>Visitors from other websites:</span> ${t.sources.map(([r, n]) => `<b>${h(r)}</b> ${n}`).join(" · ")}</p>` : ""}
      </section>
      ${s && s.buyers.length ? `<section><h3 class="dh" style="margin:6px 0 10px">Buyers (${s.buyers.length})</h3>${buyersList(e, true)}</section>` : ""}
      ${e.door_price ? `<div class="card" id="evres"><h3 class="dh">Paying at the door</h3><div>Loading…</div></div>` : ""}
    </div>
    <div class="dcol">
      <section class="card adv" id="evadv"></section>
      <section class="card"><h3 class="dh">To-dos</h3>
        ${tasks.length ? `<div class="tlist">${tasks.map(x => `<label class="trow ${x.done ? "done" : ""}"><input type="checkbox" data-d-done="${x.id}" ${x.done ? "checked" : ""}><span>${h(x.body)}${x.day ? `<small>${h(short(x.day))}</small>` : ""}</span><button type="button" class="px" data-d-del="${x.id}" aria-label="Delete">×</button></label>`).join("")}</div>` : `<p class="muted">${Array.isArray(log) ? "Nothing to do yet." : ""}</p>`}
        <div class="tadd"><input id="t_body" placeholder="Add a to-do, e.g. confirm the menu"><input id="t_day" type="date" title="Due date (optional)"><button class="btn s" type="button" data-d-addtask="${e.id}">Add</button></div>
      </section>
      <section class="card"><h3 class="dh">Notes</h3>
        <textarea id="n_body" rows="3" placeholder="Anything worth remembering: what guests asked, what to change next time…"></textarea>
        <button class="btn s" type="button" data-d-addnote="${e.id}">Add note</button>
        ${notes.map(x => `<div class="nrow"><small>${h(new Date(x.created_at.replace(" ", "T") + "Z").toLocaleString("en-GB", { timeZone: "Asia/Taipei", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }))}<button type="button" class="px" data-d-del="${x.id}" aria-label="Delete">×</button></small><p>${h(x.body).replace(/\n/g, "<br>")}</p></div>`).join("")}
      </section>
      <section class="card"><h3 class="dh">Costs</h3>
        ${costs.map(c => `<div class="crow"><span>${h(c.place)}</span><b>${nt(c.amount)}</b><button type="button" class="px" data-d-del="${c.id}" aria-label="Delete">×</button></div>`).join("")}
        ${costs.length ? `<div class="crow tot"><span>Total</span><b>${nt(costSum)}</b><i></i></div>` : ""}
        <div class="tadd"><input id="c_place" placeholder="What for, e.g. venue deposit"><input id="c_amt" type="number" min="0" placeholder="NT$"><button class="btn s" type="button" data-d-addcost="${e.id}">Add</button></div>
      </section>
    </div>
  </div>`;
}

async function saveItem(d, msg) {
  try { await call("/admin/api/event-log-save", d); await loadLog(d.event_id); if (msg) toast(msg); return true; } catch (err) { toast(err.message); return false; }
}
document.addEventListener("click", async ev => {
  const t = ev.target.closest("[data-ev-open],[data-ev-home],[data-d-goal],[data-d-addpromo],[data-d-idea],[data-d-toggle],[data-d-del],[data-d-addtask],[data-d-addnote],[data-d-addcost]");
  if (!t) return;
  const v = id => (q("#" + id) || {}).value || "";
  if (t.dataset.evOpen) {
    viewing = +t.dataset.evOpen; editing = null; vedit = null;
    history.replaceState(null, "", "#events/" + viewing);
    if (window.goSection) window.goSection("events"); else draw();
    window.scrollTo({ top: 0 }); return;
  }
  if (t.dataset.evHome !== undefined) { viewing = null; history.replaceState(null, "", "#events"); draw(); window.scrollTo({ top: 0 }); return; }
  if (t.dataset.dIdea) { promoDraft = { event_id: viewing, channel: t.dataset.dIdea, place: v("p_place"), day: v("p_day") || today, url: v("p_url"), status: v("p_st") || "posted", body: v("p_body") }; draw(); q("#p_place").focus(); return; }
  if (t.dataset.dGoal) {
    try { await call("/admin/api/event-goal", { id: +t.dataset.dGoal, goal: +v("d_goal") || 0 }); EVS.find(e => e.id === +t.dataset.dGoal).ticket_goal = +v("d_goal") || 0; draw(); toast("Goal saved."); } catch (err) { toast(err.message); }
    return;
  }
  if (t.dataset.dAddpromo) {
    const d = { kind: "promo", event_id: +t.dataset.dAddpromo, channel: v("p_ch"), place: v("p_place"), day: v("p_day"), url: v("p_url").trim(), status: v("p_st"), body: v("p_body") };
    if (d.url && !/^https?:\/\//i.test(d.url)) d.url = "https://" + d.url;
    promoDraft = d;
    if (await saveItem(d, d.status === "posted" ? "Logged." : "Added to the plan.")) { promoDraft = null; draw(); }
    return;
  }
  if (t.dataset.dAddtask) { if (await saveItem({ kind: "task", event_id: +t.dataset.dAddtask, body: v("t_body"), day: v("t_day") })) q("#t_body") && q("#t_body").focus(); return; }
  if (t.dataset.dAddnote) { await saveItem({ kind: "note", event_id: +t.dataset.dAddnote, body: v("n_body") }, "Note added."); return; }
  if (t.dataset.dAddcost) { await saveItem({ kind: "cost", event_id: +t.dataset.dAddcost, place: v("c_place"), amount: v("c_amt") }); return; }
  const item = (Array.isArray(LOG[viewing]) ? LOG[viewing] : []).find(x => x.id === +(t.dataset.dToggle || t.dataset.dDel));
  if (t.dataset.dToggle && item) { await saveItem({ ...item, status: item.status === "posted" ? "planned" : "posted" }); return; }
  if (t.dataset.dDel && item) {
    if (!confirm(item.kind === "note" ? "Delete this note?" : "Delete this item?")) return;
    try { await call("/admin/api/event-log-delete", { id: item.id }); await loadLog(viewing); } catch (err) { toast(err.message); }
  }
});
document.addEventListener("change", async ev => {
  const id = ev.target.dataset && ev.target.dataset.dDone; if (!id) return;
  const item = (Array.isArray(LOG[viewing]) ? LOG[viewing] : []).find(x => x.id === +id); if (!item) return;
  await saveItem({ ...item, done: ev.target.checked ? 1 : 0 });
});
document.addEventListener("keydown", ev => {
  if (ev.key !== "Enter" || !/^(t_body|t_day|c_place|c_amt|p_place|p_url|p_body)$/.test(ev.target.id)) return;
  ev.preventDefault();
  const b = { t: "[data-d-addtask]", c: "[data-d-addcost]", p: "[data-d-addpromo]" }[ev.target.id[0]];
  const btn = q(b); if (btn) btn.click();
});
window.evSide = () => sideList();
window.evRefreshLog = id => { delete LOG[id]; if (viewing === id && !editing && q("#evadv")) loadLog(id); };
window.addEventListener("hashchange", () => { const m = location.hash.match(/^#events\/(\d+)/); if (m && +m[1] !== viewing) { viewing = +m[1]; editing = null; if (window.goSection) window.goSection("events"); } });
window.evHome = () => { viewing = null; editing = null; vedit = null; };
document.head.insertAdjacentHTML("beforeend", `<style>
.lnk.evt{font:inherit;color:inherit;text-decoration:none;padding:0;text-align:left}
.lnk.evt:hover{color:var(--green);text-decoration:underline}
.dhead{display:grid;grid-template-columns:76px minmax(0,1fr) auto;gap:20px;align-items:center}
.dhead .evth{width:76px;height:95px;border-radius:10px;background:#eee center/cover}
.dhead h2{font-size:26px;margin:0 0 4px}
.dhead p{margin:0 0 8px;color:#666;font-weight:400}
.dhead .acts{display:flex;gap:10px;align-items:center;justify-content:flex-end}
.evbadges i.when{background:#eef4ef;color:var(--green)}.evbadges i.when.soon{background:#fde8d4;color:#9a4b10}
.dtiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin:0 0 14px}
.dtiles>div{background:#fff;border-radius:14px;box-shadow:0 0 0 1px #ece6df;padding:14px 16px}
.dtiles span{display:block;font:500 13px Poppins,sans-serif;color:#7d756d}
.dtiles b{display:block;font:700 24px/1.25 Poppins,sans-serif;margin-top:2px}
.dtiles small{display:block;font-size:12.5px;color:#8a8178;margin-top:2px}
.dgrid{display:grid;grid-template-columns:minmax(0,1.65fr) minmax(280px,1fr);gap:14px;align-items:start}
.dcol>section,.dcol>.card{margin-bottom:14px}
.dh{font:600 18px Poppins,sans-serif;margin:0 0 12px}
.dhrow{display:flex;justify-content:space-between;align-items:baseline;gap:12px;flex-wrap:wrap}
.dleg{font-size:12.5px;color:#7d756d;display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.dleg i{display:inline-block;width:14px;height:8px;border-radius:3px;margin-left:8px}
.dleg .l1{background:var(--green)}.dleg .l2{background:#ead6bf}.dleg .l3{background:#c0392b;width:8px;height:8px;border-radius:50%}
.dchart{width:100%;height:auto;display:block;font-family:Roboto,sans-serif}
.dchart .gl{stroke:#f0ebe5}.dchart .ax{font-size:11px;fill:#9a9088}.dchart .gt{fill:var(--green);font-weight:500}
.dchart .vb{fill:#efe0cf}.dchart .ar{fill:var(--green);opacity:.1}.dchart .ln{fill:none;stroke:var(--green);stroke-width:2.5;stroke-linejoin:round}
.dchart .dot{fill:#fff;stroke:var(--green);stroke-width:2}.dchart .goal{stroke:var(--green);stroke-dasharray:5 4;opacity:.6}
.dchart .today{stroke:#c9bfb4;stroke-dasharray:2 3}
.dchart .pm line{stroke:#c0392b;stroke-dasharray:2 3;opacity:.45}.dchart .pm circle{fill:#c0392b}.dchart .pm text{fill:#fff;font-size:9.5px;font-weight:700}
.dchart .pm.pl circle{fill:#fff;stroke:#c0392b;stroke-width:1.5}.dchart .pm.pl text{fill:#c0392b}
.goalrow{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-top:12px;font-size:14px}
.gbar{flex:1 1 160px;height:10px;border-radius:9px;background:#f0ebe5;overflow:hidden}.gbar i{display:block;height:100%;background:var(--green);border-radius:9px}
.gset{display:flex;align-items:center;gap:6px;font:500 13px Poppins,sans-serif;color:#7d756d;margin-left:auto}
.gset input{width:72px;height:34px;border:1px solid #ddd5cc;border-radius:8px;padding:0 8px}
.plist{display:flex;flex-direction:column;margin-bottom:12px}
.prow{display:grid;grid-template-columns:22px 62px 130px minmax(0,1fr) auto auto;gap:10px;align-items:center;padding:9px 0;border-top:1px solid #f1ece6;font-size:14.5px}
.prow .pn{width:20px;height:20px;border-radius:50%;background:#c0392b;color:#fff;font:700 11px/20px Roboto,sans-serif;text-align:center}
.prow .pn:empty{background:none}
.prow.pl .pn{background:#fff;color:#c0392b;box-shadow:inset 0 0 0 1.5px #c0392b}
.prow .pd{color:#7d756d;font-size:13.5px}.prow .pc{font:500 14px Poppins,sans-serif}
.prow .pp small{display:block;color:#8a8178;font-size:12.5px}
.pst{border:0;border-radius:99px;padding:4px 11px;font:500 12.5px Poppins,sans-serif;cursor:pointer;background:#e7f1ea;color:var(--green)}
.prow.pl .pst{background:#fdf0e1;color:#9a4b10}
.px{border:0;background:none;color:#b3a99f;font-size:20px;line-height:1;cursor:pointer;padding:0 4px}.px:hover{color:#b3261e}
.padd{display:grid;grid-template-columns:150px minmax(0,1fr) 140px;gap:8px;padding-top:12px;border-top:1px solid #f1ece6}
.padd #p_url,.padd #p_body{grid-column:span 1}.padd #p_url{grid-column:1/3}.padd #p_body{grid-column:1/3}
.padd #p_st{grid-row:2;grid-column:3}.padd .btn{grid-row:3;grid-column:3}
.padd input,.padd select,.tadd input,#n_body{height:40px;border:1px solid #ddd5cc;border-radius:9px;padding:0 10px;font:400 14.5px Roboto,sans-serif;background:#fff;min-width:0}
#n_body{height:auto;width:100%;padding:10px;resize:vertical;margin-bottom:8px}
.ideas{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:12px 0 0;font-size:13px;color:#7d756d}
.ideas button{border:1px dashed #d8cfc5;background:#fff;border-radius:99px;padding:4px 11px;font:400 13px Roboto,sans-serif;cursor:pointer;color:#5c554e}
.ideas button:hover{border-color:var(--green);color:var(--green)}
.srcs{margin:10px 0 0;font-size:13.5px;color:#5c554e}.srcs span{color:#7d756d}
.tlist{display:flex;flex-direction:column;margin-bottom:10px}
.trow{display:grid;grid-template-columns:20px minmax(0,1fr) auto;gap:10px;align-items:start;padding:8px 0;border-top:1px solid #f1ece6;font-size:14.5px;cursor:pointer}
.trow input{accent-color:var(--green);width:17px;height:17px;margin-top:2px}
.trow small{display:block;color:#8a8178;font-size:12.5px}
.trow.done span{text-decoration:line-through;color:#a39a91}
.tadd{display:grid;grid-template-columns:minmax(0,1fr) 120px auto;gap:8px;margin-top:6px}
.nrow{border-top:1px solid #f1ece6;padding:10px 0 2px;margin-top:10px}
.nrow small{display:flex;justify-content:space-between;color:#8a8178;font-size:12.5px}
.nrow p{margin:4px 0 6px;font-size:14.5px;font-weight:400;line-height:1.55}
.crow{display:grid;grid-template-columns:minmax(0,1fr) auto 24px;gap:10px;align-items:center;padding:7px 0;border-top:1px solid #f1ece6;font-size:14.5px}
.crow.tot{font-weight:600}
@media(max-width:1100px){.dgrid{grid-template-columns:1fr}}
@media(max-width:640px){.dhead{grid-template-columns:60px minmax(0,1fr)}.dhead .evth{width:60px;height:75px}.dhead .acts{grid-column:1/-1;justify-content:flex-start}.dhead h2{font-size:21px}
  .prow{grid-template-columns:22px 54px minmax(0,1fr) auto;}.prow .pc{grid-column:3}.prow .pp{grid-column:2/4}.prow .pst{grid-row:1;grid-column:4}.prow .px{grid-row:2;grid-column:4}
  .padd{grid-template-columns:1fr 1fr}.padd #p_place,.padd #p_url,.padd #p_body{grid-column:1/-1}.padd #p_st,.padd .btn{grid-row:auto;grid-column:auto}
  .tadd{grid-template-columns:1fr 110px}.tadd .btn{grid-column:1/-1}.dtiles b{font-size:20px}}
</style>`);
load().then(() => sideList()).catch(() => {});
})();
