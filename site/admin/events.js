// Dashboard section: "Our events" (events hosted by Bubble Tea Island, shown at /our-events/)
(() => {
const SITE = "https://www.bubbleteaisland.com";
const q = s => document.querySelector(s);
const h = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const today = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
let EVS = null, editing = null, busy = false;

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
const fdate = s => new Date(s + "T12:00:00Z").toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short", year: "numeric" });

function listView() {
  if (!EVS) return `<div class="card empty">Loading…</div>`;
  const up = EVS.filter(e => (e.end_date || e.date) >= today).reverse(), past = EVS.filter(e => (e.end_date || e.date) < today);
  const row = e => {
    const reg = { stripe: "Stripe tickets", external: "Other website", free: "Free", soon: "Coming soon" }[e.reg_type] || "";
    return `<div class="card evrow">
      <div class="evth" style="${e.poster ? `background-image:url('/media/poster/${h(e.poster)}')` : ""}"></div>
      <div><b>${h(e.title)}</b><span>${h(fdate(e.date))}${e.start_time ? " · " + h(e.start_time) : ""}${e.venue ? " · " + h(e.venue) : ""}</span>
        <span class="evbadges"><i class="${e.status === "published" ? "pub" : "dr"}">${e.status === "published" ? "Published" : "Draft"}</i><i>${reg}</i>${e.sold_out ? "<i class=so>Sold out</i>" : ""}</span></div>
      <div class="acts"><button class="btn g" type="button" data-ev-edit="${e.id}">Edit</button>
        <a class="btn s" style="display:inline-flex;align-items:center;text-decoration:none;color:var(--ink)" href="/our-events/${h(e.slug)}/${e.status === "published" ? "" : "?preview"}" target="_blank" rel="noopener">${e.status === "published" ? "View" : "Preview"}</a></div>
    </div>`;
  };
  return `<div class="evtop"><div><h2>Our events</h2><p>Events you host. Published ones appear on <a href="/our-events/" target="_blank" rel="noopener">/our-events/</a>, at the top of Events in Taipei, and in the header button while tickets are on sale.</p></div>
    <button class="btn g" type="button" data-ev-new>+ New event</button></div>
    ${up.length ? up.map(row).join("") : `<div class="card empty">No upcoming events yet. Click “New event” to add one.</div>`}
    ${past.length ? `<h3 class="evh">Past events</h3>` + past.map(row).join("") : ""}`;
}

function field(id, label, val, o = {}) {
  const attrs = `id="${id}" ${o.type ? `type="${o.type}"` : ""} ${o.ph ? `placeholder="${h(o.ph)}"` : ""} ${o.req ? "required" : ""}`;
  return `<label class="evf ${o.cls || ""}"><span>${label}${o.hint ? `<small>${o.hint}</small>` : ""}</span>${o.area ? `<textarea ${attrs} rows="${o.area}">${h(val)}</textarea>` : `<input ${attrs} value="${h(val)}">`}</label>`;
}

function formView() {
  const e = editing;
  const thanks = `${SITE}/our-events/${e.slug || "your-event"}/?paid=1`;
  return `<div class="evtop"><div><button class="btn s" type="button" data-ev-back>← All events</button></div></div>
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
    door_price: v("ev_door"), door_seats: +v("ev_dseats") || 0, sold_out: q("#ev_sold") && q("#ev_sold").checked ? 1 : 0, slug: v("ev_slug"),
  });
}

function draw() {
  q("#app").innerHTML = editing ? formView() : listView();
  if (editing) { updateRegUrl(); loadRes(); }
}
function updateRegUrl() {
  const t = (document.querySelector("[name=ev_reg]:checked") || {}).value;
  const box = q("#ev_regurl"); if (!box) return;
  box.querySelector("label").style.display = t === "stripe" || t === "external" ? "" : "none";
}

async function loadRes() {
  const box = q("#evres"); if (!box) return;
  try {
    const r = await call("/admin/api/reservations?event=" + editing.id);
    box.innerHTML = `<h2>Paying at the door (${r.length})</h2>` + (r.length ? r.map(x => `<p><b>${h(x.name)}</b> · ${h(x.email)}${x.diet ? " · " + h(x.diet) : ""} <button class="btn s" type="button" data-res-del="${x.id}">Remove</button></p>`).join("") : "<p>No reservations yet.</p>");
  } catch (err) { box.lastElementChild.textContent = err.message; }
}
async function load() { const r = await call("/admin/api/hosted"); EVS = Array.isArray(r) ? r : []; }

// Resize the poster in the browser (max 1600px on the long side) before uploading
async function upload(file) {
  const img = new Image(); img.src = URL.createObjectURL(file); await img.decode();
  const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement("canvas"); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
  const x = c.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise(r => c.toBlob(r, "image/webp", 0.86));
  const r = await fetch("/admin/api/hosted-poster", { method: "POST", headers: { "content-type": "image/webp" }, body: blob });
  const j = await r.json(); if (!j.ok) throw new Error(j.error); return j.name;
}

window.renderEvents = async () => {
  draw();
  if (!EVS) { try { await load(); } catch (err) { q("#app").innerHTML = `<div class="card empty">${h(err.message)}</div>`; return; } draw(); }
};

document.addEventListener("click", async ev => {
  const t = ev.target.closest("[data-ev-new],[data-ev-edit],[data-ev-back],[data-ev-del],[data-ev-copy],[data-ev-rmposter],#evdrop");
  if (!t) return;
  if (t.id === "evdrop") { q("#evfile").click(); return; }
  if (t.dataset.evNew !== undefined) { editing = { reg_type: "stripe", status: "draft", hosts: "" }; draw(); window.scrollTo({ top: 0 }); return; }
  if (t.dataset.evEdit) { editing = Object.assign({}, EVS.find(e => e.id === +t.dataset.evEdit)); draw(); window.scrollTo({ top: 0 }); return; }
  if (t.dataset.evBack !== undefined) { editing = null; draw(); return; }
  if (t.dataset.evCopy !== undefined) { navigator.clipboard.writeText(q("#ev_thanks").textContent).then(() => toast("Copied.")); return; }
  if (t.dataset.evRmposter !== undefined) { editing = readForm(); editing.poster = ""; draw(); return; }
  if (t.dataset.evDel) {
    if (!confirm("Delete this event and its poster for good? This can't be undone.")) return;
    try { await call("/admin/api/hosted-delete", { id: +t.dataset.evDel }); editing = null; await load(); draw(); toast("Event deleted."); } catch (err) { toast(err.message); }
  }
});
document.addEventListener("click", async ev => {
  const b = ev.target.closest("[data-res-del]"); if (!b || !confirm("Remove this reservation? The guest isn't told automatically.")) return;
  try { await call("/admin/api/reservation-delete", { id: +b.dataset.resDel }); loadRes(); } catch (err) { toast(err.message); }
});
document.addEventListener("change", async ev => {
  if (ev.target.name === "ev_reg") { editing = readForm(); draw(); return; }
  if (ev.target.id === "evfile" && ev.target.files[0]) {
    const d = q("#evdrop"); d.innerHTML = "<span>Uploading…</span>";
    try { const name = await upload(ev.target.files[0]); editing = readForm(); editing.poster = name; draw(); toast("Poster added. Remember to save."); }
    catch (err) { d.innerHTML = "<span>Upload failed. Try another image.</span>"; toast(err.message); }
  }
});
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
})();
