// "Vibes": themed backgrounds for event pages. Neutral is the plain page (no vibe). Lunar New Year is drawn here;
// vibes made in the dashboard (D1 table: vibes) have colours plus floating emoji or small images.
const ART = {
  "hb": "<svg viewBox=\"0 0 80 112\"><path d=\"M6 9Q22 4 41 6T74 8Q78 34 75 58T76 103Q56 108 38 106T5 105Q2 78 5 54T6 9Z\" fill=\"#da2f1b\"/><path d=\"M6 9Q22 4 41 6T74 8L75 26Q58 41 40 42T5 28Z\" fill=\"#a01f10\"/><circle cx=\"40\" cy=\"42\" r=\"7.5\" fill=\"#e79d12\"/><circle cx=\"40\" cy=\"74\" r=\"18\" fill=\"#e79d12\"/><text x=\"40\" y=\"82.500\" text-anchor=\"middle\" font-size=\"23\" font-weight=\"700\" fill=\"#da2f1b\" font-family=\"PingFang TC,Noto Sans TC,Noto Sans CJK TC,Microsoft JhengHei,sans-serif\">福</text></svg>",
  "co": "<svg viewBox=\"0 0 60 60\"><path d=\"M30 3Q47 3 54 17T54 45Q45 58 29 57T5 43Q0 28 8 15T30 3Z\" fill=\"#e79d12\"/><circle cx=\"30\" cy=\"30\" r=\"20\" fill=\"none\" stroke=\"#a01f10\" stroke-width=\"2.200\"/><path d=\"M23 22.500L37 22 37.500 37 22.500 37.500Z\" fill=\"#fff4e2\" stroke=\"#a01f10\" stroke-width=\"2\"/></svg>",
  "ma": "<svg viewBox=\"0 0 64 68\"><path d=\"M32 14Q52 13 59 32T45 63Q26 70 11 57T7 26Q15 14 32 14Z\" fill=\"#e79d12\"/><path d=\"M34 16Q38 2 56 4Q52 17 34 16Z\" fill=\"#111\"/><path d=\"M39 13Q45 8 51 7\" stroke=\"#e79d12\" stroke-width=\"2\" fill=\"none\"/><path d=\"M34 54Q46 52 50 41\" stroke=\"#a01f10\" stroke-width=\"2.500\" fill=\"none\" stroke-linecap=\"round\"/><g fill=\"#a01f10\"><circle cx=\"17\" cy=\"38\" r=\"1.800\"/><circle cx=\"22\" cy=\"46\" r=\"1.800\"/></g></svg>",
  "la": "<svg viewBox=\"0 0 120 250\"><path d=\"M60 0V84\" stroke=\"#111\" stroke-width=\"3\"/><path d=\"M60 98Q104 96 114 134T62 182Q14 180 6 142T60 98Z\" fill=\"#da2f1b\"/><path d=\"M8 130Q60 134 113 130L113 152Q60 155 8 152Z\" fill=\"#e79d12\"/><g stroke=\"#a01f10\" stroke-width=\"3\" fill=\"none\"><path d=\"M42 101Q30 114 27 130M78 101Q91 114 94 130M27 153Q31 168 42 179M94 153Q90 168 79 179\"/></g><path d=\"M36 84H84V99H36ZM37 180H84V194H37Z\" fill=\"#111\"/><path d=\"M52 200H68L74 248H46Z\" fill=\"#e79d12\"/><path d=\"M60 194V204M55 208L52 240M60 208V242M65 208L68 240\" stroke=\"#a01f10\" stroke-width=\"2.500\"/></svg>"
};
export const LNY = "lunar-new-year";
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ---------- colours: whatever is picked, the text has to stay readable ----------
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const hex = c => "#" + c.map(v => Math.round(v).toString(16).padStart(2, "0")).join("");
const lum = h => { const [r, g, b] = rgb(h).map(v => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
const mix = (a, b, t) => hex(rgb(a).map((v, i) => v + (rgb(b)[i] - v) * t));
const INK = "#22252a";
function readable(c, bg) { for (let i = 0; i < 20 && contrast(c, bg) < 4.5; i++) c = mix(c, "#000000", .1); return c; }

// ---------- storage ----------
const AMOUNT = { few: 7, normal: 13, many: 20 };
const row = v => ({ ...v, items: JSON.parse(v.items || "[]") });
export async function listVibes(env) {
  const { results } = await env.DB.prepare("SELECT id,name,bg,accent,items,amount FROM vibes ORDER BY name").all();
  return results.map(row);
}
export async function saveVibe(env, d) {
  const name = String(d.name || "").trim().slice(0, 40);
  if (!name) throw new Error("Give the vibe a name.");
  for (const k of ["bg", "accent"]) if (!/^#[0-9a-f]{6}$/i.test(d[k] || "")) throw new Error("Pick both colours.");
  if (contrast(INK, d.bg) < 7) throw new Error("That background is too dark to read the text on. Pick a lighter one.");
  const items = (Array.isArray(d.items) ? d.items : []).filter(i => i && typeof i.v === "string" && (i.t === "e" ? i.v.trim() && i.v.length <= 20 : i.t === "i" && /^[a-z0-9-]{3,80}$/.test(i.v))).map(i => ({ t: i.t, v: i.v.trim() })).slice(0, 8);
  if (!items.length) throw new Error("Add at least one emoji or image to float around.");
  const amount = AMOUNT[d.amount] ? d.amount : "normal", id = +d.id || 0;
  if (id) {
    await env.DB.prepare("UPDATE vibes SET name=?,bg=?,accent=?,items=?,amount=? WHERE id=?").bind(name, d.bg.toLowerCase(), d.accent.toLowerCase(), JSON.stringify(items), amount, id).run();
    return { id };
  }
  const r = await env.DB.prepare("INSERT INTO vibes (name,bg,accent,items,amount) VALUES (?,?,?,?,?)").bind(name, d.bg.toLowerCase(), d.accent.toLowerCase(), JSON.stringify(items), amount).run();
  return { id: r.meta.last_row_id };
}
export async function deleteVibe(env, id) {
  const v = await env.DB.prepare("SELECT items FROM vibes WHERE id=?").bind(+id).first();
  await env.DB.prepare("UPDATE hosted_events SET vibe='' WHERE vibe=?").bind("v" + +id).run();
  await env.DB.prepare("DELETE FROM vibes WHERE id=?").bind(+id).run();
  for (const i of v ? row(v).items : []) if (i.t === "i") await env.MEDIA.delete("poster/" + i.v);
}

// ---------- drawing ----------
// Same scattered positions every time: [left %, size px, hidden on phones]
const LANES = [[1.5, 54, 0], [92, 62, 0], [74, 50, 1], [83, 42, 0], [44.6, 32, 0], [97, 36, 0], [4, 40, 0], [88, 46, 1], [8, 44, 1], [66, 42, 1], [33, 40, 1], [56, 30, 1], [78, 34, 1],
  [95, 48, 1], [70, 36, 1], [86, 54, 1], [24, 40, 1], [81, 40, 0], [61, 34, 1], [12, 36, 0]];
const PICK = { hb: [0, 1, 2, 7, 8, 9, 10], ma: [3, 6] }; // Lunar New Year: the rest are coins
function floats(n, draw) {
  let out = "";
  for (let i = 0; i < n; i++) {
    const [x, s, hide] = LANES[i], d = 20 + (i * 7.3) % 12, r = 3 + (i * 1.7) % 2;
    out += `<div class="vf${hide ? " dk" : ""}" style="--x:${x}%;--s:${s}px;--d:${d.toFixed(1)}s;--w:-${(d * ((i * 5) % n) / n).toFixed(1)}s;--r:${r.toFixed(1)}s;--y:${(i * 37) % 95}vh">${draw(i)}</div>`;
  }
  return out;
}

export async function vibeFor(env, key) {
  let bg, accent, tag, layer;
  if (key === LNY) {
    bg = "#fff4e2"; accent = "#d8301c"; tag = "#f3c14b";
    const lamp = (cls, css) => `<div class="vl ${cls}" style="${css}">${ART.la}</div>`;
    layer = floats(13, i => PICK.hb.includes(i) ? ART.hb : PICK.ma.includes(i) ? ART.ma : ART.co) +
      lamp("lf", "left:2.5%;width:84px") + lamp("dk", "right:3%;width:104px;animation-delay:-2s") + lamp("dk", "right:12%;width:66px;top:-26px;animation-delay:-3.4s");
  } else if (/^v\d+$/.test(key || "")) {
    let v = await env.DB.prepare("SELECT * FROM vibes WHERE id=?").bind(+key.slice(1)).first();
    if (!v) return null;
    v = row(v); if (!v.items.length) return null;
    bg = v.bg; accent = v.accent; tag = mix(accent, "#ffffff", .72);
    layer = floats(AMOUNT[v.amount] || 13, i => { const it = v.items[i % v.items.length]; return it.t === "i" ? `<img src="/media/poster/${esc(it.v)}" alt="">` : `<span>${esc(it.v)}</span>`; });
  } else return null;
  const on = contrast("#ffffff", accent) >= 3.9 ? "#ffffff" : INK, panel = mix(bg, "#ffffff", .8), line = mix(bg, accent, .14);
  return { style: `--vbg:${bg};--vac:${accent};--von:${on};--vtx:${readable(accent, bg)};--vtag:${tag};--vpan:${panel};--vline:${line}`, layer: `<div id="vibe" aria-hidden="true">${layer}</div>` };
}
