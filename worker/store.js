// Small key/value settings store in D1
export async function getSetting(env, key, fallback = "") {
  const r = await env.DB.prepare("SELECT value FROM settings WHERE key=?").bind(key).first();
  return r ? r.value : fallback;
}
export async function setSetting(env, key, value) {
  await env.DB.prepare("INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(key, String(value)).run();
}
export async function allSettings(env) {
  const { results } = await env.DB.prepare("SELECT key,value FROM settings").all();
  const o = {}; for (const r of results) o[r.key] = r.value; return o;
}
