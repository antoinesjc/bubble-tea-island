// Admin: per-event dashboard data that isn't in Stripe — where the event was promoted, to-dos, notes, costs and the ticket goal.
const KINDS = ["promo", "task", "note", "cost"];
const s = (v, n) => String(v ?? "").trim().slice(0, n);

export async function listEventLog(env, eventId) {
  const { results } = await env.DB.prepare("SELECT * FROM event_log WHERE event_id = ? ORDER BY CASE WHEN day = '' THEN 1 ELSE 0 END, day, id").bind(+eventId || 0).all();
  return results;
}

export async function saveEventLog(env, d) {
  if (!KINDS.includes(d.kind)) throw new Error("Unknown item type");
  const ev = await env.DB.prepare("SELECT id FROM hosted_events WHERE id = ?").bind(+d.event_id || 0).first();
  if (!ev) throw new Error("Event not found");
  const day = /^\d{4}-\d{2}-\d{2}$/.test(d.day || "") ? d.day : "";
  const url = /^https?:\/\//i.test(d.url || "") ? s(d.url, 600) : "";
  const v = [s(d.channel, 60), s(d.place, 200), url, day, ["planned", "posted"].includes(d.status) ? d.status : "", s(d.body, 4000), Math.max(0, Math.round((+d.amount || 0) * 100) / 100), d.done ? 1 : 0];
  if (d.kind === "note" && !v[5]) throw new Error("Write the note first");
  if (d.kind === "task" && !v[5]) throw new Error("Write the to-do first");
  if (d.kind === "promo" && !v[0]) throw new Error("Pick a channel");
  if (d.kind === "cost" && !v[1]) throw new Error("Say what the cost was for");
  if (d.id) {
    await env.DB.prepare("UPDATE event_log SET channel=?, place=?, url=?, day=?, status=?, body=?, amount=?, done=?, updated_at=datetime('now') WHERE id=? AND event_id=?").bind(...v, +d.id, ev.id).run();
    return { id: +d.id };
  }
  const r = await env.DB.prepare("INSERT INTO event_log (event_id, kind, channel, place, url, day, status, body, amount, done) VALUES (?,?,?,?,?,?,?,?,?,?)").bind(ev.id, d.kind, ...v).run();
  return { id: r.meta.last_row_id };
}

export async function deleteEventLog(env, id) {
  await env.DB.prepare("DELETE FROM event_log WHERE id = ?").bind(+id || 0).run();
}

export async function setTicketGoal(env, id, goal) {
  await env.DB.prepare("UPDATE hosted_events SET ticket_goal = ? WHERE id = ?").bind(Math.max(0, Math.min(100000, Math.round(+goal || 0))), +id || 0).run();
}
