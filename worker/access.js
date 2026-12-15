// Checks the Cloudflare Access login token on /admin requests.
// ACCESS_TEAM_DOMAIN is the Zero Trust team address; ACCESS_AUD (optional) pins the token to one Access application.
let certs = { keys: null, at: 0 };
const b64 = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));

export async function accessEmail(request, env) {
  if (!env.ACCESS_TEAM_DOMAIN) return null;
  const jwt = request.headers.get("cf-access-jwt-assertion");
  if (!jwt) return null;
  const [h, p, sig] = jwt.split(".");
  const header = JSON.parse(new TextDecoder().decode(b64(h)));
  const payload = JSON.parse(new TextDecoder().decode(b64(p)));
  if (Date.now() - certs.at > 3600e3 || !certs.keys) {
    const r = await fetch(`https://${env.ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs`);
    certs = { keys: (await r.json()).keys, at: Date.now() };
  }
  const jwk = certs.keys.find(k => k.kid === header.kid);
  if (!jwk) return null;
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64(sig), new TextEncoder().encode(h + "." + p));
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!ok || payload.exp * 1000 < Date.now()) return null;
  if (payload.iss !== `https://${env.ACCESS_TEAM_DOMAIN}`) return null;
  if (env.ACCESS_AUD && !aud.includes(env.ACCESS_AUD)) return null;
  return (payload.email || "").toLowerCase();
}
