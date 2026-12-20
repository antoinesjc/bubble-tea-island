// Contact-form messages in the dashboard: folders (inbox, archived, spam, trash), stars, read state,
// and replies sent from the owner's Gmail.
// Schema (added Dec 2026):
//   messages: + box TEXT ('inbox'|'archived'|'spam'|'trash'), starred INTEGER, read_at, moved_at, replied_at
//   message_replies (id, message_id, created_at, body)
import { getSetting, setSetting } from "./store.js";
import { sendMail } from "./google.js";

const BOXES = ["inbox", "archived", "spam", "trash"];

export async function spamSenders(env) {
  try { return JSON.parse(await getSetting(env, "spam_senders", "[]")); } catch { return []; }
}

// Messages for the dashboard. Trash and spam are emptied after 30 days.
export async function listMessages(env) {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM message_replies WHERE message_id IN (SELECT id FROM messages WHERE box IN ('trash','spam') AND moved_at < datetime('now','-30 days'))"),
    env.DB.prepare("DELETE FROM messages WHERE box IN ('trash','spam') AND moved_at < datetime('now','-30 days')"),
  ]);
  const { results: messages } = await env.DB.prepare(
    "SELECT id,created_at,kind,name,email,topic,message,page,country,box,starred,read_at,moved_at,replied_at FROM messages ORDER BY id DESC LIMIT 500").all();
  const { results: replies } = await env.DB.prepare(
    "SELECT id,message_id,created_at,body FROM message_replies ORDER BY id").all();
  const by = {};
  for (const r of replies) (by[r.message_id] ||= []).push(r);
  for (const m of messages) m.replies = by[m.id] || [];
  return messages;
}

export async function messageAction(env, id, action) {
  const m = await env.DB.prepare("SELECT id,email FROM messages WHERE id=?").bind(id).first();
  if (!m) throw new Error("Message not found");
  const set = (sql, ...a) => env.DB.prepare(`UPDATE messages SET ${sql} WHERE id=?`).bind(...a, id).run();
  const move = box => set("box=?, moved_at=datetime('now')", box);
  switch (action) {
    case "star": return set("starred=1");
    case "unstar": return set("starred=0");
    case "read": return set("read_at=COALESCE(read_at, datetime('now'))");
    case "unread": return set("read_at=NULL");
    case "archive": return move("archived");
    case "inbox": return move("inbox");
    case "trash": return move("trash");
    case "spam": {
      // future messages from this address skip the inbox
      const list = await spamSenders(env), e = (m.email || "").toLowerCase();
      if (e && !list.includes(e)) { list.push(e); await setSetting(env, "spam_senders", JSON.stringify(list)); }
      return set("box='spam', moved_at=datetime('now'), read_at=COALESCE(read_at, datetime('now'))");
    }
    case "notspam": {
      const e = (m.email || "").toLowerCase();
      await setSetting(env, "spam_senders", JSON.stringify((await spamSenders(env)).filter(x => x !== e)));
      return move("inbox");
    }
    case "delete":
      await env.DB.batch([
        env.DB.prepare("DELETE FROM message_replies WHERE message_id=?").bind(id),
        env.DB.prepare("DELETE FROM messages WHERE id=? AND box IN ('trash','spam')").bind(id),
      ]);
      return;
    default: throw new Error("Unknown action");
  }
}

export async function emptyBox(env, box) {
  if (!["trash", "spam"].includes(box)) throw new Error("Only trash and spam can be emptied");
  await env.DB.batch([
    env.DB.prepare("DELETE FROM message_replies WHERE message_id IN (SELECT id FROM messages WHERE box=?)").bind(box),
    env.DB.prepare("DELETE FROM messages WHERE box=?").bind(box),
  ]);
}

// Sends the reply from the connected Gmail account, so it also appears in Gmail's Sent folder
// and the visitor's answer comes back to Gmail.
export async function replyToMessage(env, id, body) {
  body = String(body || "").trim();
  if (body.length < 2) throw new Error("Write a reply first.");
  if (body.length > 20000) throw new Error("That reply is too long.");
  const m = await env.DB.prepare("SELECT * FROM messages WHERE id=?").bind(id).first();
  if (!m) throw new Error("Message not found");
  const when = new Date(m.created_at.replace(" ", "T") + "Z").toUTCString().replace(" GMT", " UTC");
  const quoted = String(m.message || "").split(/\r?\n/).map(l => "> " + l).join("\n");
  const text = `${body}\n\n\nOn ${when}, ${m.name} <${m.email}> wrote:\n${quoted}\n`;
  const subject = "Re: " + (m.topic || "Your message to Bubble Tea Island");
  await sendMail(env, { to: m.email, subject, text });
  await env.DB.batch([
    env.DB.prepare("INSERT INTO message_replies (message_id, body) VALUES (?,?)").bind(id, body),
    env.DB.prepare("UPDATE messages SET replied_at=datetime('now'), read_at=COALESCE(read_at, datetime('now')) WHERE id=?").bind(id),
  ]);
}

export { BOXES };
