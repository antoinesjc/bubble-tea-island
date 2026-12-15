// Handles the contact form. Everything else is served from ./site.
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/contact") {
      if (request.method !== "POST") return json({ ok: false, error: "Use POST" }, 405);
      let d;
      try { d = await request.json(); } catch { return json({ ok: false, error: "Invalid request" }, 400); }
      if (d.website) return json({ ok: true }); // honeypot: bots fill the hidden field
      const s = (v, n) => String(v ?? "").trim().slice(0, n);
      const name = s(d.name, 120), email = s(d.email, 200), message = s(d.message, 5000);
      const kind = s(d.kind, 40) || "message", topic = s(d.topic, 120), page = s(d.page, 200);
      if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || message.length < 5)
        return json({ ok: false, error: "Please add your name, a valid email and a message." }, 400);
      await env.DB.prepare(
        "INSERT INTO messages (kind,name,email,topic,message,page,country) VALUES (?,?,?,?,?,?,?)"
      ).bind(kind, name, email, topic, message, page, request.cf?.country || "").run();
      return json({ ok: true });
    }
    return env.ASSETS.fetch(request);
  },
};
