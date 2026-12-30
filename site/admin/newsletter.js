// Dashboard section: "Newsletter" (Bubble Tea Island newsletter): issues, subscribers, settings
(() => {
const q = s => document.querySelector(s);
const h = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const toast = t => window.toast ? window.toast(t) : alert(t);
const CSV = "https://docs.google.com/spreadsheets/d/e/2PACX-1vTLqj3zEUAcQnqZ_zY0eUTSl1aOH71JWYHNOHmdHkQo7J4_kpDlG8rEDTRJ8BdDgjVigbc5HWELlbr0/pub?gid=1&single=true&output=csv";
let O = null, SUBS = null, view = "issues", ed = null, stats = null, filter = "brief", search = "", previewTimer = null, sending = false;

async function call(path, body) {
  const r = await fetch(path, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {});
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok === false) throw new Error(j.error || "Something went wrong (" + r.status + ")");
  return j;
}
const pct = (a, b) => b ? Math.round(a / b * 100) + "%" : "–";
const day = s => s ? new Date(s.replace(" ", "T") + "Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "";
const AUD = { brief: "Newsletter subscribers", events: "Event updates list", all: "Both lists" };

function tabs() {
  return `<div class="nltabs">${[["issues", "Issues"], ["subscribers", "Subscribers"], ["settings", "Settings"]].map(([k, t]) => `<button type="button" data-nl-view="${k}" aria-current="${view === k}">${t}</button>`).join("")}</div>`;
}
function head() {
  const c = O.counts;
  return `<div class="evtop"><div><h2>Bubble Tea Island newsletter</h2><p>Your newsletter, sent from bubbleteaisland.com. Everyone who signs up on the site lands here straight away.</p></div>
    <button class="btn g" type="button" data-nl-new>+ New issue</button></div>
    ${O.ready ? "" : `<div class="card nlwarn"><b>Sending isn't connected yet.</b> Add the RESEND_API_KEY secret to the website (see our chat). You can already write issues and manage subscribers.</div>`}
    <div class="evtiles nltiles"><div><span>Subscribers</span><b>${c.brief}</b></div><div><span>New in 30 days</span><b>${c.new30}</b></div><div><span>Event updates list</span><b>${c.events}</b></div></div>`;
}

// Times are shown and picked in Taipei time (UTC+8), stored in UTC
const when = utc => new Date(utc.replace(" ", "T") + "Z").toLocaleString("en-GB", { timeZone: "Asia/Taipei", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) + " (Taipei)";
function issuesView() {
  const drafts = O.campaigns.filter(c => c.status === "draft"), sent = O.campaigns.filter(c => c.status !== "draft");
  const row = c => {
    const st = c.status === "draft" ? (c.scheduled_at ? `<i class="so">Scheduled ${h(when(c.scheduled_at))}</i>` : `<i class="dr">Draft</i>`) : c.status === "sending" ? `<i class="so">Sending…</i>` : `<i class="pub">Sent ${h(day(c.sent_at))}</i>`;
    const nums = c.status === "draft" ? `<span class="muted">Last edited ${h(day(c.updated_at))} · to ${h(AUD[c.audience])}</span>` :
      `<span><b>${c.delivered}</b> sent · <b>${pct(c.opened, c.delivered)}</b> opened (${c.opened}) · <b>${pct(c.clicked, c.delivered)}</b> clicked (${c.clicked})${c.failed ? ` · <span class="warn">${c.failed} failed</span>` : ""}</span>`;
    return `<div class="card nlrow"><div><b>${h(c.subject || "(no subject yet)")}</b>${nums}<span class="evbadges">${st}</span></div>
      <div class="acts">${c.status === "draft" ? `<button class="btn g" type="button" data-nl-edit="${c.id}">Edit</button>` : `<button class="btn s" type="button" data-nl-stats="${c.id}">Results</button>`}
      ${c.status === "sent" && c.archive && c.slug ? `<a class="btn s" style="display:inline-flex;align-items:center;text-decoration:none;color:var(--ink)" href="/brief/${h(c.slug)}/" target="_blank" rel="noopener">View</a>` : ""}${c.status === "sending" ? `<button class="btn g" type="button" data-nl-resume="${c.id}">Finish sending</button>` : ""}</div></div>`;
  };
  return (drafts.length ? `<h3 class="evh">Drafts</h3>${drafts.map(row).join("")}` : "") +
    `<h3 class="evh">Sent</h3>${sent.length ? sent.map(row).join("") : `<div class="card empty">Nothing sent from here yet. Your Substack issues stay on Substack; new ones will be listed here with their results.</div>`}`;
}

function editorView() {
  const e = ed;
  return `<div class="evtop"><div><button class="btn s" type="button" data-nl-back>← All issues</button></div></div>
  <div class="nled">
    <div class="card nlform2">
      <label class="evf"><span>Subject</span><input id="nl_subject" value="${h(e.subject)}" placeholder="Bubble Tea Island newsletter #12: events, jobs and the new Gold Card rules"></label>
      <label class="evf"><span>Preview text<small>The grey line inboxes show after the subject.</small></span><input id="nl_pre" value="${h(e.preheader)}" placeholder="Lunar New Year dinner, 8 jobs and what's new for APRC holders"></label>
      <div class="evgrid two">
        <label class="evf"><span>Send to</span><select id="nl_aud">${Object.entries(AUD).map(([k, t]) => `<option value="${k}"${e.audience === k ? " selected" : ""}>${t}</option>`).join("")}</select></label>
        <label class="evcheck" style="align-self:end;padding-bottom:10px"><input type="checkbox" id="nl_arch" ${e.archive ? "checked" : ""}> Also publish it on the website (/brief/)</label>
      </div>
      <div class="nltools" role="toolbar" aria-label="Formatting">
        <button type="button" data-md="h2" title="Section title">Title</button><button type="button" data-md="h3" title="Small title">Subtitle</button>
        <button type="button" data-md="b" title="Bold"><b>B</b></button><button type="button" data-md="i" title="Italic"><i>I</i></button>
        <button type="button" data-md="link">Link</button><button type="button" data-md="list">List</button><button type="button" data-md="btn">Button</button>
        <button type="button" data-md="img">Image</button><button type="button" data-md="hr">Divider</button>
        <button type="button" data-nl-events class="nlev">+ Upcoming events</button>
      </div>
      <textarea id="nl_body" rows="22" spellcheck="true" placeholder="Hi everyone,&#10;&#10;## Events this fortnight&#10;&#10;- **Fri 5 Feb**: [Chinese New Year's Eve dinner](https://www.bubbleteaisland.com/our-events/chinese-new-years-eve-dinner-2027/)&#10;&#10;[[See all events|/events/]]">${h(e.body)}</textarea>
      <p class="muted small">Formatting: <code>## Title</code>, <code>**bold**</code>, <code>[text](link)</code>, <code>- list</code>, <code>[[Button|link]]</code>, <code>![alt](image link)</code>, <code>---</code>. Leave an empty line between paragraphs.</p>
      <div class="evfoot">
        <button class="btn g" type="button" data-nl-save>Save draft</button>
        <span class="nltest"><input id="nl_testto" type="email" placeholder="your@email.com" value="${h(localStorage.getItem("nl_test") || "")}"><button class="btn s" type="button" data-nl-test>Send me a test</button></span>
        <button class="btn g nlsend" type="button" data-nl-send>Send to ${h(AUD[e.audience] || AUD.brief).toLowerCase()}…</button>
        <span class="nlsched">${e.scheduled_at ? `<b>Scheduled for ${h(when(e.scheduled_at))}</b> <button class="btn s" type="button" data-nl-unsched>Cancel schedule</button>` : `<input id="nl_when" type="datetime-local" aria-label="Send at (Taipei time)"><button class="btn s" type="button" data-nl-sched>Schedule</button>`}</span>
        ${e.id ? `<button class="btn r" type="button" data-nl-del="${e.id}">Delete draft</button>` : ""}
      </div>
      <div id="nl_progress" class="muted"></div>
    </div>
    <div class="nlprev"><div class="nlprevh"><b>Preview</b><span class="muted">${h(e.subject || "")}</span></div><iframe id="nl_frame" title="Email preview"></iframe></div>
  </div>`;
}

function statsView() {
  const c = O.campaigns.find(x => x.id === stats.id) || {};
  const rows = stats.rows || [];
  return `<div class="evtop"><div><button class="btn s" type="button" data-nl-back>← All issues</button></div></div>
  <div class="card"><h2 style="font:600 22px Poppins,sans-serif;margin:0 0 4px">${h(c.subject)}</h2><p class="muted">Sent ${h(day(c.sent_at))} to ${h(AUD[c.audience])}</p>
  <div class="evtiles nltiles"><div><span>Sent</span><b>${c.delivered}</b></div><div><span>Opened</span><b>${pct(c.opened, c.delivered)}</b></div><div><span>Clicked</span><b>${pct(c.clicked, c.delivered)}</b></div><div><span>Failed</span><b>${c.failed}</b></div></div>
  <p class="muted small">Opens are an estimate: some email apps (Apple Mail especially) load images automatically, others block them.</p>
  <div class="evbuyers" style="margin:14px 0 0"><table><thead><tr><th>Email</th><th>Name</th><th>Opens</th><th>Clicks</th><th>First opened</th></tr></thead><tbody>
  ${rows.map(r => `<tr${r.error ? ' class="ref"' : ""}><td>${h(r.email)}${r.error ? `<br><small>${h(r.error)}</small>` : ""}</td><td>${h(r.name)}</td><td>${r.opens}</td><td>${r.clicks}</td><td>${h(day(r.first_open))}</td></tr>`).join("")}</tbody></table></div></div>`;
}

function subsView() {
  if (!SUBS) return `<div class="card empty">Loading…</div>`;
  const f = SUBS.filter(s => (filter === "brief" ? s.brief : filter === "events" ? s.events && !s.removed : filter === "pending" ? s.pending && !s.brief : true)
    && (!search || (s.email + " " + s.name).toLowerCase().includes(search.toLowerCase())));
  const n = k => SUBS.filter(s => k === "brief" ? s.brief : k === "events" ? s.events && !s.removed : s.pending && !s.brief).length;
  return `<div class="card nlsubs">
    <div class="nlsubtop"><div class="nlfilters">${[["brief", "Newsletter"], ["events", "Event updates"]].map(([k, t]) => `<button type="button" data-nl-filter="${k}" aria-pressed="${filter === k}">${t} <span>${n(k)}</span></button>`).join("")}</div>
      <input id="nl_search" type="search" placeholder="Search email or name" value="${h(search)}"></div>
    <div class="evbuyers"><table><thead><tr><th>Email</th><th>Name</th><th>Lists</th><th>Since</th><th>Last opened</th><th></th></tr></thead><tbody>
    ${f.slice(0, 500).map(s => `<tr><td>${h(s.email)}</td><td>${h(s.name)}</td><td>${[s.brief ? "Newsletter" : "", s.events && !s.removed ? "Events" : ""].filter(Boolean).join(", ")}</td><td>${h(day(s.consent_at))}${s.source ? `<br><small>${h(s.source)}</small>` : ""}</td><td>${h(day(s.last_open))}</td>
      <td><button class="lnk" type="button" data-nl-rm="${s.id}">Remove</button></td></tr>`).join("") || `<tr><td colspan="6" class="muted">Nobody here.</td></tr>`}</tbody></table></div>
    <div class="evfoot"><button class="btn s" type="button" data-nl-export>Download as CSV</button></div></div>
  <div class="card"><h3 class="evh" style="margin-top:0">Add someone</h3>
    <form id="nl_add" class="nladd"><input name="email" type="email" required placeholder="email@example.com"><input name="name" placeholder="Name (optional)">
    <label class="evcheck"><input type="checkbox" name="brief" checked> Newsletter</label><label class="evcheck"><input type="checkbox" name="events"> Event updates</label>
    <button class="btn g" type="submit">Add</button></form>
    <p class="muted small">Only add people who asked to get it. To let someone sign up themselves, point them to the sign-up box at the bottom of every page on bubbleteaisland.com.</p></div>
  <div class="card"><h3 class="evh" style="margin-top:0">Import a list (CSV)</h3>
    <p class="muted small">A CSV file with an "Email" column, and optionally "Name". Exports from Substack, Mailchimp and most tools work as they are.</p>
    <input type="file" id="nl_csv" accept=".csv,text/csv"><label class="evcheck" style="margin-top:10px"><input type="checkbox" id="nl_consent"> Everyone on this list agreed to get the Bubble Tea Island newsletter</label>
    <div class="evfoot"><button class="btn g" type="button" data-nl-import>Import</button></div></div>`;
}

function settingsView() {
  const s = O.settings;
  return `<div class="card nlform2" style="max-width:640px"><h3 class="evh" style="margin-top:0">Sender</h3>
    <label class="evf"><span>From name</span><input id="nl_fn" value="${h(s.from_name)}"></label>
    <label class="evf"><span>From address<small>Must end in @bubbleteaisland.com, the domain set up for sending.</small></span><input id="nl_fe" value="${h(s.from_email)}"></label>
    <label class="evf"><span>Replies go to<small>Where replies to the newsletter arrive. Leave empty to use the from address.</small></span><input id="nl_rt" value="${h(s.reply_to)}" placeholder="you@example.com"></label>
    <div class="evfoot"><button class="btn g" type="button" data-nl-settings>Save</button></div>
    <p class="muted small">Sending: ${O.ready ? "connected to Resend." : "not connected yet (RESEND_API_KEY secret missing)."} Every email includes an unsubscribe link and Polylocal OÜ's address, as anti-spam laws require.</p></div>`;
}

function draw() {
  const app = q("#app");
  if (!O) { app.innerHTML = `<div class="card empty">Loading…</div>`; return; }
  if (ed) { app.innerHTML = editorView(); schedulePreview(0); return; }
  if (stats) { app.innerHTML = statsView(); return; }
  app.innerHTML = head() + tabs() + (view === "issues" ? issuesView() : view === "subscribers" ? subsView() : settingsView());
}
async function load() { O = await call("/admin/api/nl"); }

function readEd() {
  return Object.assign({}, ed, { subject: q("#nl_subject").value, preheader: q("#nl_pre").value, audience: q("#nl_aud").value, archive: q("#nl_arch").checked, body: q("#nl_body").value });
}
function schedulePreview(ms = 500) {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(async () => {
    if (!q("#nl_frame")) return;
    try { const d = readEd(); const r = await call("/admin/api/nl/campaign-preview", d); q("#nl_frame").srcdoc = r.html; } catch (e) {}
  }, ms);
}
async function save(silent) {
  const d = readEd();
  const r = await call("/admin/api/nl/campaign-save", d);
  ed = Object.assign(d, { id: r.id });
  if (!silent) toast("Draft saved.");
  return ed;
}
function wrapSel(before, after, ph) {
  const t = q("#nl_body"), s = t.selectionStart, e = t.selectionEnd, sel = t.value.slice(s, e) || ph;
  t.setRangeText(before + sel + after, s, e, "end"); t.focus(); schedulePreview();
}
function insertBlock(text) {
  const t = q("#nl_body"), s = t.selectionStart, pre = t.value.slice(0, s), gap = !pre || /\n\n$/.test(pre) ? "" : /\n$/.test(pre) ? "\n" : "\n\n";
  t.setRangeText(gap + text + "\n\n", s, t.selectionEnd, "end"); t.focus(); schedulePreview();
}

async function upcomingEvents() {
  const txt = await (await fetch(CSV + "&t=" + Date.now())).text();
  const rows = []; let row = [], cell = "", inq = false;
  for (let i = 0; i < txt.length; i++) { const ch = txt[i];
    if (inq) { if (ch === '"' && txt[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') inq = false; else cell += ch; }
    else if (ch === '"') inq = true; else if (ch === ",") { row.push(cell); cell = ""; } else if (ch === "\n") { row.push(cell.replace(/\r$/, "")); rows.push(row); row = []; cell = ""; } else cell += ch; }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const hd = rows.shift().map(s => s.trim()), ix = k => hd.indexOf(k);
  const today = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10), until = new Date(Date.now() + 8 * 3600e3 + 15 * 864e5).toISOString().slice(0, 10);
  const ev = rows.filter(r => r[ix("Title")] && /^\d{4}-\d{2}-\d{2}$/.test(r[ix("Date")]) && r[ix("Date")] >= today && r[ix("Date")] <= until && r[ix("Category")] !== "Trade Shows")
    .sort((a, b) => (String(b[ix("Featured")]).toUpperCase() === "TRUE") - (String(a[ix("Featured")]).toUpperCase() === "TRUE") || a[ix("Date")].localeCompare(b[ix("Date")]))
    .slice(0, 12).sort((a, b) => a[ix("Date")].localeCompare(b[ix("Date")]) || (a[ix("Start")] || "").localeCompare(b[ix("Start")] || ""));
  if (!ev.length) { toast("No events in the next two weeks on the calendar."); return; }
  const line = r => { const d = new Date(r[ix("Date")] + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
    const link = /^https?:/.test(r[ix("Link")]) ? r[ix("Link")] : "/events/";
    return `- **${d}${r[ix("Start")] ? ", " + r[ix("Start")] : ""}**: [${r[ix("Title")].replace(/[\[\]]/g, "")}](${link})${r[ix("Venue")] ? ", " + r[ix("Venue")] : ""}`; };
  insertBlock("## Events in the next two weeks\n\n" + ev.map(line).join("\n") + "\n\n[[See all events in Taipei|/events/]]");
}

async function sendAll(id) {
  if (sending) return; sending = true;
  const p = q("#nl_progress"); let total = 0;
  try {
    for (let i = 0; i < 200; i++) {
      const r = await call("/admin/api/nl/campaign-send", { id });
      total += r.sent; if (p) p.textContent = `Sent to ${total} so far…${r.remaining ? " " + r.remaining + " to go." : ""}`;
      if (r.done) break;
    }
    toast(`Sent to ${total} people.`); ed = null; stats = null; await load(); view = "issues"; draw();
  } catch (e) { toast("Sending stopped: " + e.message + " Open the issue and click Finish sending to try again."); await load(); ed = null; draw(); }
  sending = false;
}

window.renderNewsletter = async () => { draw(); if (!O) { try { await load(); } catch (e) { q("#app").innerHTML = `<div class="card empty">${h(e.message)}</div>`; return; } draw(); } };

document.addEventListener("click", async ev => {
  const t = ev.target.closest("[data-nl-view],[data-nl-new],[data-nl-edit],[data-nl-back],[data-nl-save],[data-nl-test],[data-nl-send],[data-nl-del],[data-nl-stats],[data-nl-resume],[data-nl-sched],[data-nl-unsched],[data-md],[data-nl-events],[data-nl-filter],[data-nl-rm],[data-nl-export],[data-nl-import],[data-nl-settings]");
  if (!t) return;
  const d = t.dataset;
  try {
    if (d.nlView) { view = d.nlView; if (view === "subscribers" && !SUBS) { draw(); SUBS = await call("/admin/api/nl/subscribers"); } draw(); }
    else if (d.nlNew !== undefined) { ed = { subject: "", preheader: "", body: "", audience: "brief", archive: true }; stats = null; draw(); }
    else if (d.nlEdit) { ed = await call("/admin/api/nl/campaign?id=" + d.nlEdit); ed.archive = !!ed.archive; draw(); }
    else if (d.nlBack !== undefined) { if (ed && !sending) { try { await save(true); } catch (e) {} } ed = null; stats = null; await load(); draw(); }
    else if (d.nlSave !== undefined) { await save(); draw(); }
    else if (d.nlTest !== undefined) { const to = q("#nl_testto").value.trim(); localStorage.setItem("nl_test", to); const e = await save(true); await call("/admin/api/nl/campaign-test", { id: e.id, to }); toast("Test sent to " + to + "."); }
    else if (d.nlSend !== undefined) {
      const e = await save(true); await load();
      const n = e.audience === "events" ? O.counts.events : e.audience === "all" ? "everyone on both lists" : O.counts.brief;
      if (!e.subject.trim() || !e.body.trim()) { toast("Add a subject and some content first."); return; }
      if (!confirm(`Send "${e.subject}" to ${n}${typeof n === "number" ? " people" : ""} now? This can't be undone.`)) return;
      await sendAll(e.id);
    }
    else if (d.nlSched !== undefined) {
      const v = q("#nl_when").value; if (!v) { toast("Pick a date and time first."); return; }
      const e = await save(true);
      const r = await call("/admin/api/nl/campaign-schedule", { id: e.id, at: v + ":00+08:00" });
      if (!r.ok) throw new Error(r.error);
      ed.scheduled_at = r.scheduled_at; await load(); draw(); toast("Scheduled for " + when(r.scheduled_at) + ".");
    }
    else if (d.nlUnsched !== undefined) { await call("/admin/api/nl/campaign-schedule", { id: ed.id, at: "" }); ed.scheduled_at = ""; await load(); draw(); toast("Schedule cancelled. It's a draft again."); }
    else if (d.nlResume) { if (confirm("Finish sending this issue to the people who haven't got it yet?")) { ed = await call("/admin/api/nl/campaign?id=" + d.nlResume); draw(); await sendAll(+d.nlResume); } }
    else if (d.nlDel) { if (confirm("Delete this draft for good?")) { await call("/admin/api/nl/campaign-delete", { id: +d.nlDel }); ed = null; await load(); draw(); toast("Draft deleted."); } }
    else if (d.nlStats) { stats = { id: +d.nlStats, rows: [] }; draw(); stats.rows = await call("/admin/api/nl/campaign-stats?id=" + d.nlStats); draw(); }
    else if (d.md) {
      const m = d.md;
      if (m === "h2") insertBlock("## Section title"); else if (m === "h3") insertBlock("### Small title");
      else if (m === "b") wrapSel("**", "**", "bold text"); else if (m === "i") wrapSel("*", "*", "italic text");
      else if (m === "link") { const u = prompt("Link address (https://…)"); if (u) wrapSel("[", "](" + u.trim() + ")", "link text"); }
      else if (m === "list") insertBlock("- First point\n- Second point");
      else if (m === "btn") { const u = prompt("Where should the button go? (https://… or /page/)"); if (u) insertBlock(`[[Button text|${u.trim()}]]`); }
      else if (m === "img") { const u = prompt("Image address (https://…). Tip: images from the website work best."); if (u) insertBlock(`![Description of the image](${u.trim()})`); }
      else if (m === "hr") insertBlock("---");
    }
    else if (d.nlEvents !== undefined) { t.disabled = true; await upcomingEvents(); t.disabled = false; }
    else if (d.nlFilter) { filter = d.nlFilter; draw(); }
    else if (d.nlRm) { const s = SUBS.find(x => x.id === +d.nlRm); if (confirm(`Remove ${s.email} from all lists?`)) { await call("/admin/api/nl/subscriber-remove", { id: s.id }); SUBS = await call("/admin/api/nl/subscribers"); await load(); draw(); } }
    else if (d.nlExport !== undefined) {
      const cell = v => '"' + String(v ?? "").replace(/"/g, '""') + '"';
      const rows = [["Email", "Name", "Newsletter", "Event updates", "Subscribed", "Source", "Country", "Last opened"], ...SUBS.map(s => [s.email, s.name, s.brief ? "yes" : "no", s.events && !s.removed ? "yes" : "no", s.consent_at, s.source, s.country, s.last_open])];
      const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([rows.map(r => r.map(cell).join(",")).join("\n")], { type: "text/csv" })); a.download = "subscribers.csv"; a.click();
    }
    else if (d.nlImport !== undefined) {
      const f = q("#nl_csv").files[0]; if (!f) { toast("Choose a CSV file first."); return; }
      const lines = (await f.text()).split(/\r?\n/).filter(Boolean), split = l => l.match(/("([^"]|"")*"|[^,]*)(,|$)/g).map(c => c.replace(/,$/, "").replace(/^"|"$/g, "").replace(/""/g, '"').trim());
      const hd = split(lines[0]).map(x => x.toLowerCase()), ie = hd.findIndex(x => x.includes("email")), inn = hd.findIndex(x => x === "name" || x.includes("name"));
      if (ie < 0) { toast("I couldn't find an Email column."); return; }
      const rows = lines.slice(1).map(split).map(c => ({ email: c[ie], name: inn >= 0 ? c[inn] : "" })).filter(r => r.email);
      const r = await call("/admin/api/nl/import", { rows, consent: q("#nl_consent").checked, source: f.name.replace(/\.csv$/i, "").slice(0, 60) });
      toast(`Imported ${r.added}${r.skipped ? `, skipped ${r.skipped} invalid` : ""}.`); SUBS = await call("/admin/api/nl/subscribers"); await load(); draw();
    }
    else if (d.nlSettings !== undefined) { await call("/admin/api/nl/settings", { from_name: q("#nl_fn").value, from_email: q("#nl_fe").value, reply_to: q("#nl_rt").value }); await load(); toast("Saved."); draw(); }
  } catch (e) { toast(e.message); t.disabled = false; }
});
document.addEventListener("input", ev => {
  if (ev.target.id === "nl_search") { search = ev.target.value; const pos = ev.target.selectionStart; draw(); const s = q("#nl_search"); s.focus(); s.setSelectionRange(pos, pos); }
  else if (["nl_body", "nl_subject", "nl_pre"].includes(ev.target.id)) schedulePreview();
});
document.addEventListener("change", ev => { if (ev.target.id === "nl_aud") { ed = readEd(); const b = q(".nlsend"); if (b) b.textContent = `Send to ${AUD[ed.audience].toLowerCase()}…`; } });
document.addEventListener("submit", async ev => {
  if (ev.target.id !== "nl_add") return; ev.preventDefault();
  const f = new FormData(ev.target);
  try { await call("/admin/api/nl/subscriber-save", { email: f.get("email"), name: f.get("name"), brief: !!f.get("brief"), events: !!f.get("events") }); toast("Added."); SUBS = await call("/admin/api/nl/subscribers"); await load(); draw(); }
  catch (e) { toast(e.message); }
});
})();
