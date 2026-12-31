// Dashboard: AI advisor. A general section (#advisor) and a panel on each event's dashboard.
(() => {
const q = s => document.querySelector(s);
const h = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const toast = t => window.toast ? window.toast(t) : alert(t);
async function call(path, body) {
  const r = await fetch(path, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {});
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok === false) throw new Error(j.error || "Something went wrong (" + r.status + ")");
  return j;
}
const ST = {};            // per scope: { data, busy, draft, err }
const mounts = new Map(); // scope -> element
let counts = {};          // queue id -> recipients

// light Markdown for replies and email previews
function mdl(src) {
  const inline = t => h(t).replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, "$1<i>$2</i>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|\/[^\s)]*)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>').replace(/`([^`]+)`/g, "<code>$1</code>");
  return String(src || "").replace(/\r/g, "").trim().split(/\n\s*\n/).map(block => {
    const b = block.trim(), lines = b.split("\n").map(l => l.trim()); let m;
    if ((m = b.match(/^\[\[([^|\]]+)\|([^\]]+)\]\]$/))) return `<p><span class="abtn">${h(m[1])}</span></p>`;
    if ((m = b.match(/^(#{1,4})\s+([^\n]+)$/))) return `<h4>${inline(m[2])}</h4>`;
    if (lines.every(l => /^[-•*]\s+/.test(l))) return `<ul>${lines.map(l => `<li>${inline(l.replace(/^[-•*]\s+/, ""))}</li>`).join("")}</ul>`;
    if (lines.every(l => /^\d+[.)]\s+/.test(l))) return `<ol>${lines.map(l => `<li>${inline(l.replace(/^\d+[.)]\s+/, ""))}</li>`).join("")}</ol>`;
    if ((m = lines[0].match(/^(#{1,4})\s+(.+)$/))) return `<h4>${inline(m[2])}</h4>` + mdl(lines.slice(1).join("\n"));
    return `<p>${lines.map(inline).join("<br>")}</p>`;
  }).join("");
}

async function load(scope) {
  const s = ST[scope] = ST[scope] || { draft: "" };
  try { s.data = await call("/admin/api/advisor?scope=" + encodeURIComponent(scope)); s.err = ""; } catch (e) { s.err = e.message; }
  paint(scope);
}
const SUGGEST = {
  general: ["How are ticket sales going overall?", "What should I focus on this week?", "Draft a newsletter issue about our next event", "Ideas for our next event, based on what sold"],
  event: ["How is this event selling, and what should I do next?", "Make a promotion plan until the event", "Write an Instagram caption and a Facebook group post", "Prepare a reminder email for buyers"],
};
function setupCard() {
  return `<div class="asetup"><b>Connect the advisor</b><ol>
    <li>Create an API key at <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener">console.anthropic.com</a> (add a few dollars of credit under Billing).</li>
    <li>In Cloudflare, open your <a href="https://dash.cloudflare.com/e42f6b222a197b0cad839fe0925f1357/workers/services/view/bubble-tea-island/production/settings" target="_blank" rel="noopener">website's settings</a>, then <b>Variables and Secrets → Add</b>.</li>
    <li>Type <code>ANTHROPIC_API_KEY</code> as the name, choose <b>Secret</b>, paste the key and deploy. Then reload this page.</li></ol></div>`;
}
function chatHTML(scope) {
  const s = ST[scope], d = s.data;
  if (!d) return `<p class="muted">${s.err ? h(s.err) : "Loading…"}</p>`;
  const kind = scope === "general" ? "general" : "event";
  const msgs = d.messages || [];
  return `${d.configured ? "" : setupCard()}
    <div class="alog" data-alog="${scope}">${msgs.length ? msgs.map((m, i) => m.role === "user" ? `<div class="am u">${h(m.content).replace(/\n/g, "<br>")}</div>`
      : `<div class="am a"><div class="amd">${mdl(m.content)}</div>${m.actions && m.actions.length ? `<div class="aacts">${m.actions.map(a => `<span class="${a.queue ? "aq" : ""}">${a.queue ? "✉️" : "✓"} ${h(a.label)}${a.link === "newsletter" ? ` · <button type="button" class="lnk" data-a-goto="newsletter">Open</button>` : ""}</span>`).join("")}</div>` : ""}<button type="button" class="lnk acopy" data-a-copy="${scope}|${i}">Copy</button></div>`).join("")
      : `<div class="aempty"><p>${kind === "event" ? "Ask about this event: sales, what to post, who to contact, what to change." : "Ask about your events, the newsletter or what to do next. It sees your sales, visits and promotion logs."}</p><div class="asug">${SUGGEST[kind].map(t => `<button type="button" data-a-sug="${scope}">${h(t)}</button>`).join("")}</div></div>`}
      ${s.busy ? `<div class="am a thinking"><i></i><i></i><i></i><span>Thinking. This can take up to a minute when it acts.</span></div>` : ""}</div>
    ${s.err && d ? `<p class="err">${h(s.err)}</p>` : ""}
    <div class="ain"><textarea rows="2" data-a-in="${scope}" placeholder="${kind === "event" ? "Ask about this event…" : "Ask your advisor…"}" ${s.busy || !d.configured ? "disabled" : ""}>${h(s.draft)}</textarea><button class="btn g" type="button" data-a-send="${scope}" ${s.busy || !d.configured ? "disabled" : ""}>Send</button></div>
    ${msgs.length ? `<button type="button" class="lnk anew" data-a-reset="${scope}">Start a new conversation</button>` : ""}`;
}
function queueHTML(list) {
  if (!list || !list.length) return "";
  return list.map(x => `<div class="aqi" data-qid="${x.id}"><div class="aqh"><b>${h(x.title)}</b><span class="muted">${h(x.event_title || "")} · ${x.source === "advisor" ? "prepared by the advisor" : "automation"}</span></div>
    <label>Subject<input data-q-subject value="${h(x.subject)}"></label>
    <label>Message <small>{first_name} becomes each person's first name</small><textarea data-q-body rows="9">${h(x.body)}</textarea></label>
    <label class="aqc"><input type="checkbox" data-q-door ${JSON.parse(x.meta || "{}").include_door ? "checked" : ""}> Also send to pay-at-the-door reservations</label>
    <div class="aqf"><button class="btn g" type="button" data-q-send="${x.id}">Send${counts[x.id] !== undefined ? " to " + counts[x.id] + (counts[x.id] === 1 ? " person" : " people") : ""}</button><button class="btn s" type="button" data-q-save="${x.id}">Save changes</button><button class="btn s" type="button" data-q-prev="${x.id}">Preview</button><button class="lnk" type="button" data-q-dismiss="${x.id}">Dismiss</button></div>
    <div class="aqp" hidden></div></div>`).join("");
}
function paint(scope) {
  const el = mounts.get(scope);
  if (!el || !document.body.contains(el)) return;
  const s = ST[scope], d = s && s.data;
  if (scope === "general") { el.innerHTML = sectionHTML(); }
  else el.innerHTML = `<div class="dhrow"><h3 class="dh">Advisor</h3><span class="muted">Sees this event's sales, visits and log</span></div>${d && d.queue && d.queue.length ? `<div class="aqwrap"><p class="aqt">Waiting for your approval</p>${queueHTML(d.queue)}</div>` : ""}${chatHTML(scope)}`;
  const log = el.querySelector(".alog"); if (log) log.scrollTop = log.scrollHeight;
  for (const x of (d && d.queue) || []) if (counts[x.id] === undefined) { counts[x.id] = null; call("/admin/api/advisor/queue-count", { id: x.id }).then(r => { counts[x.id] = r.count; paint(scope); }).catch(() => {}); }
}
function sectionHTML() {
  const s = ST.general, d = s && s.data;
  const a = d ? d.auto : {};
  return `<div class="evtop"><div><h2>Advisor</h2><p>Your AI business advisor. It sees your events, ticket sales, page visits and promotion logs, can add to-dos and planned posts, and drafts newsletters and emails. Nothing reaches guests or subscribers until you click Send.</p></div></div>
  <div class="agrid">
    <section class="card achat">${chatHTML("general")}</section>
    <div>
      ${d && d.queue.length ? `<section class="card"><h3 class="dh">Waiting for your approval (${d.queue.length})</h3>${queueHTML(d.queue)}</section>` : ""}
      <section class="card"><h3 class="dh">Automations</h3>${d ? `
        <label class="atog"><input type="checkbox" data-auto="reminder" ${a.reminder ? "checked" : ""}><span><b>Reminder to ticket buyers</b><small>Prepared <select data-auto-days>${[1, 2, 3, 4, 5, 7].map(n => `<option ${a.reminder_days === n ? "selected" : ""} value="${n}">${n} day${n > 1 ? "s" : ""}</option>`).join("")}</select> before each event. You get an email to approve it.</small></span></label>
        <label class="atog"><input type="checkbox" data-auto="thanks" ${a.thanks ? "checked" : ""}><span><b>Thank-you after the event</b><small>Prepared the day after, asks for feedback and points to your next event. Waits for your approval.</small></span></label>
        <label class="atog"><input type="checkbox" data-auto="weekly" ${a.weekly ? "checked" : ""}><span><b>Monday check-in</b><small>Every Monday at 9:00, an email to ${h(d.admin_email || "you")}: sales against goals, what worked, what to do this week.</small></span></label>
        <label class="atog"><input type="checkbox" data-auto="alerts" ${a.alerts ? "checked" : ""}><span><b>Low-sales alerts</b><small>Checked daily at 10:00. If an event falls well behind its ticket goal pace, you get an email with what to do.</small></span></label>
        <button class="btn s" type="button" data-a-weekly ${d.configured ? "" : "disabled"}>Write a check-in now</button>` : "Loading…"}</section>
      <section class="card"><h3 class="dh">Check-ins and alerts</h3>${d ? (d.reports.length ? d.reports.map(r => `<details class="arep" ${r.read_at ? "" : "open"} data-rep="${r.id}"><summary><b>${h(r.title)}</b><small>${h(r.created_at.slice(0, 10))}${r.kind === "alert" ? " · alert" : ""}</small></summary><div class="amd">${mdl(r.body)}</div></details>`).join("") : `<p class="muted">The first Monday check-in arrives on Monday. Low-sales alerts show up here too.</p>`) : ""}</section>
    </div>
  </div>`;
}

async function send(scope) {
  const s = ST[scope]; const ta = q(`[data-a-in="${scope}"]`);
  const text = ((ta && ta.value.trim()) || s.draft || "").trim(); if (!text || s.busy) return;
  s.busy = true; s.draft = ""; s.err = "";
  s.data.messages = [...(s.data.messages || []), { role: "user", content: text }];
  paint(scope);
  try {
    const r = await call("/admin/api/advisor/chat", { scope, text });
    s.data.messages = r.messages;
    if (r.actions.some(a => a.queue)) { const st = await call("/admin/api/advisor?scope=" + encodeURIComponent(scope)); s.data.queue = st.queue; }
    const ev = /^event:(\d+)$/.exec(scope);
    for (const a of r.actions) if (a.event_id && window.evRefreshLog) window.evRefreshLog(a.event_id);
    if (!ev && r.actions.length && window.evRefreshLog) r.actions.forEach(a => a.event_id && window.evRefreshLog(a.event_id));
  } catch (e) { s.err = e.message; s.data.messages = s.data.messages.slice(0, -1); s.draft = text; }
  s.busy = false; paint(scope);
}

window.advisorMount = (el, scope) => {
  if (!el) return; mounts.set(scope, el);
  if (!ST[scope]) { ST[scope] = { draft: "" }; paint(scope); load(scope); } else paint(scope);
};
window.renderAdvisor = () => {
  const app = q("#app"); app.innerHTML = `<div id="advsec"></div>`;
  window.advisorMount(q("#advsec"), "general");
  if (ST.general && ST.general.data) load("general");
};

const scopeOf = el => { const w = el.closest("[data-qid]"); return [...mounts.entries()].find(([, m]) => m.contains(el)); };
document.addEventListener("input", ev => { const sc = ev.target.dataset && ev.target.dataset.aIn; if (sc && ST[sc]) ST[sc].draft = ev.target.value; });
document.addEventListener("keydown", ev => {
  const sc = ev.target.dataset && ev.target.dataset.aIn;
  if (sc && ev.key === "Enter" && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); send(sc); }
});
document.addEventListener("change", async ev => {
  const t = ev.target;
  if (t.dataset.auto !== undefined || t.dataset.autoDays !== undefined) {
    const v = k => !!(q(`[data-auto="${k}"]`) || {}).checked;
    try { const r = await call("/admin/api/advisor/auto", { reminder: v("reminder"), thanks: v("thanks"), weekly: v("weekly"), alerts: v("alerts"), reminder_days: +(q("[data-auto-days]") || {}).value || 3 }); ST.general.data.auto = r.auto; toast("Automations saved."); } catch (e) { toast(e.message); }
  }
});
document.addEventListener("toggle", ev => { const d = ev.target; if (d.dataset && d.dataset.rep && d.open) call("/admin/api/advisor/report-read", { id: +d.dataset.rep }).catch(() => {}); }, true);
document.addEventListener("click", async ev => {
  const t = ev.target.closest("[data-a-send],[data-a-sug],[data-a-reset],[data-a-copy],[data-a-goto],[data-a-weekly],[data-q-send],[data-q-save],[data-q-dismiss],[data-q-prev]");
  if (!t) return;
  const d = t.dataset;
  if (d.aSend) return send(d.aSend);
  if (d.aSug) { ST[d.aSug].draft = t.textContent; return send(d.aSug); }
  if (d.aReset) { if (!confirm("Start a new conversation? The current one is cleared.")) return; await call("/admin/api/advisor/reset", { scope: d.aReset }).catch(() => {}); ST[d.aReset].data.messages = []; return paint(d.aReset); }
  if (d.aCopy) { const [sc, i] = d.aCopy.split("|"); const m = ST[sc].data.messages[+i]; navigator.clipboard.writeText(m.content).then(() => toast("Copied.")); return; }
  if (d.aGoto) { const b = q(`[data-section="${d.aGoto}"]`); if (b) b.click(); return; }
  if (d.aWeekly !== undefined) { t.disabled = true; t.textContent = "Writing…"; try { await call("/admin/api/advisor/weekly-now", {}); await load("general"); toast("Check-in written and emailed to you."); } catch (e) { toast(e.message); t.disabled = false; t.textContent = "Write a check-in now"; } return; }
  const box = t.closest("[data-qid]"), id = +box.dataset.qid;
  const val = () => ({ id, subject: box.querySelector("[data-q-subject]").value, body: box.querySelector("[data-q-body]").value, include_door: box.querySelector("[data-q-door]").checked });
  const reloadAll = () => [...mounts.keys()].forEach(load);
  if (d.qPrev) { const p = box.querySelector(".aqp"); p.hidden = !p.hidden; p.innerHTML = `<div class="amd">${mdl(val().body.replace(/\{first_name\}/g, "Alex"))}</div>`; return; }
  if (d.qSave) { try { await call("/admin/api/advisor/queue-save", val()); delete counts[id]; toast("Saved."); reloadAll(); } catch (e) { toast(e.message); } return; }
  if (d.qDismiss) { if (!confirm("Dismiss this email? It won't be sent.")) return; await call("/admin/api/advisor/queue-dismiss", { id }).catch(e => toast(e.message)); reloadAll(); return; }
  if (d.qSend) {
    const n = counts[id];
    if (!confirm(`Send "${val().subject}" to ${n == null ? "all ticket buyers" : n + (n === 1 ? " person" : " people")} now? This can't be undone.`)) return;
    t.disabled = true; t.textContent = "Sending…";
    try { const r = await call("/admin/api/advisor/queue-send", val()); toast(`Sent to ${r.sent} ${r.sent === 1 ? "person" : "people"}${r.failed ? ", " + r.failed + " failed" : ""}.`); reloadAll(); }
    catch (e) { toast(e.message); t.disabled = false; t.textContent = "Send"; }
  }
});

document.head.insertAdjacentHTML("beforeend", `<style>
.agrid{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(300px,1fr);gap:14px;align-items:start}
.achat .alog{max-height:calc(100vh - 330px);min-height:280px}
.alog{display:flex;flex-direction:column;gap:10px;max-height:460px;overflow:auto;padding:2px 2px 8px;margin-bottom:10px}
.am{max-width:92%;border-radius:14px;padding:11px 14px;font-size:14.5px;line-height:1.55;position:relative}
.am.u{align-self:flex-end;background:var(--green);color:#fff;border-bottom-right-radius:4px}
.am.a{align-self:flex-start;background:#f7f3ee;border-bottom-left-radius:4px;padding-bottom:22px}
.amd p{margin:0 0 9px}.amd p:last-child{margin-bottom:0}.amd ul,.amd ol{margin:0 0 9px;padding-left:20px}.amd li{margin-bottom:3px}
.amd h4{font:600 15px Poppins,sans-serif;margin:10px 0 5px}.amd a{color:var(--green)}.amd code{background:#fff;border-radius:4px;padding:1px 4px}
.amd .abtn{display:inline-block;background:var(--green);color:#fff;border-radius:99px;padding:5px 14px;font:600 13px Poppins,sans-serif}
.acopy{position:absolute;right:12px;bottom:4px;font-size:12px}
.aacts{display:flex;flex-direction:column;gap:4px;margin-top:9px;font-size:13px}
.aacts span{background:#e7f1ea;color:#2d5a39;border-radius:8px;padding:5px 9px}.aacts span.aq{background:#fdf0e1;color:#7a3d0c}
.thinking{display:flex;align-items:center;gap:5px;color:#7d756d;font-size:13px;padding-bottom:11px}
.thinking i{width:7px;height:7px;border-radius:50%;background:#b7ab9f;animation:ab 1s infinite ease-in-out}.thinking i:nth-child(2){animation-delay:.15s}.thinking i:nth-child(3){animation-delay:.3s}
.thinking span{margin-left:6px}
@keyframes ab{0%,100%{opacity:.3;transform:translateY(0)}50%{opacity:1;transform:translateY(-3px)}}
.aempty p{margin:0 0 10px;color:#5c554e;font-size:14.5px}
.asug{display:flex;flex-wrap:wrap;gap:7px}
.asug button{border:1px solid #e2d9cf;background:#fff;border-radius:12px;padding:8px 12px;font:400 13.5px Roboto,sans-serif;cursor:pointer;text-align:left;color:var(--ink)}
.asug button:hover{border-color:var(--green);color:var(--green)}
.ain{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:end}
.ain textarea{width:100%;border:1px solid #ddd5cc;border-radius:12px;padding:10px 12px;font:400 14.5px/1.45 Roboto,sans-serif;resize:vertical;min-height:46px}
.ain textarea:focus{outline:2px solid var(--mint);border-color:var(--green)}
.anew{font-size:13px;margin-top:8px}
.asetup{background:#fff7ec;border-radius:12px;padding:14px 16px;margin-bottom:12px;font-size:14px;box-shadow:inset 4px 0 0 #d9893d}
.asetup ol{margin:8px 0 0;padding-left:20px}.asetup li{margin-bottom:5px}.asetup code{background:#fff;border:1px solid #eadfce;border-radius:5px;padding:1px 5px}
.aqwrap{background:#fff9f1;border:1px solid #f1dcc2;border-radius:12px;padding:12px 14px;margin-bottom:14px}
.aqt{font:600 14px Poppins,sans-serif;color:#7a3d0c;margin:0 0 6px}
.aqi{border-top:1px solid #f1ece6;padding:12px 0}.aqi:first-of-type{border-top:0}
.aqh{display:flex;flex-direction:column;margin-bottom:8px}.aqh .muted{font-size:13px}
.aqi label{display:block;font:500 13px Poppins,sans-serif;color:#6f675f;margin-bottom:8px}
.aqi label small{font:400 12px Roboto,sans-serif;color:#998f85;margin-left:4px}
.aqi input:not([type]),.aqi textarea{display:block;width:100%;margin-top:4px;border:1px solid #ddd5cc;border-radius:9px;padding:8px 10px;font:400 14px/1.5 Roboto,sans-serif;color:var(--ink)}
.aqi .aqc{display:flex;gap:8px;align-items:center;font:400 13.5px Roboto,sans-serif}
.aqf{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.aqp{margin-top:10px;background:#fff;border:1px solid #eee;border-radius:10px;padding:14px}
.atog{display:grid;grid-template-columns:22px minmax(0,1fr);gap:8px;align-items:start;padding:10px 0;border-top:1px solid #f1ece6;font-size:14.5px;cursor:pointer}
.atog:first-of-type{border-top:0}
.atog input{accent-color:var(--green);width:17px;height:17px;margin-top:2px}
.atog small{display:block;color:#7d756d;font-size:13px;line-height:1.45;margin-top:2px}
.atog select{font-size:13px;border:1px solid #ddd5cc;border-radius:6px;padding:1px 4px}
.arep{border-top:1px solid #f1ece6;padding:10px 0}.arep summary{cursor:pointer;display:flex;flex-direction:column;list-style:none}
.arep summary small{color:#8a8178}.arep .amd{margin-top:8px;font-size:14px}
@media(max-width:1100px){.agrid{grid-template-columns:1fr}.achat .alog{max-height:520px}}
</style>`);
})();
