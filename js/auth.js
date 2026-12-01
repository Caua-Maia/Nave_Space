// Sessão anônima do Supabase (E3): fetch puro, sem SDK.
// Guarda {access_token, refresh_token, expires_at, uid} em "nave-auth-v1" (fora do save).
// Nunca trava o jogo: sem rede ou sem config, ensureSession() resolve null e o jogo segue offline.
const Auth = (() => {
  const KEY = "nave-auth-v1";
  const SKEW_SECONDS = 60;
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  let base = "";
  let anonKey = "";
  let cached = null;
  let inflight = null;

  function configure(url, key) {
    base = String(url || "").replace(/\/+$/, "");
    anonKey = String(key || "");
    cached = null;
  }

  function ready() {
    return !!base && !!anonKey && anonKey.indexOf("PENDING") !== 0 && typeof fetch === "function";
  }

  function nowSeconds() {
    return Math.floor(Date.now() / 1000);
  }

  function valid(s) {
    return (
      !!s &&
      typeof s.access_token === "string" &&
      s.access_token.length > 0 &&
      typeof s.refresh_token === "string" &&
      s.refresh_token.length > 0 &&
      UUID_RE.test(String(s.uid || ""))
    );
  }

  function read() {
    if (cached) return cached;
    try {
      const raw = localStorage.getItem(KEY);
      const s = raw ? JSON.parse(raw) : null;
      if (valid(s)) {
        cached = s;
        return s;
      }
    } catch (err) {}
    return null;
  }

  function write(s) {
    cached = s;
    try {
      localStorage.setItem(KEY, JSON.stringify(s));
    } catch (err) {}
  }

  function forget() {
    cached = null;
    try {
      localStorage.removeItem(KEY);
    } catch (err) {}
  }

  function legacyFromSave() {
    try {
      if (typeof Save !== "undefined" && typeof Save.getPilotId === "function") return Save.getPilotId() || "";
    } catch (err) {}
    return "";
  }

  function fromResponse(body, prev) {
    const user = body && body.user;
    const uid = String((user && user.id) || (prev && prev.uid) || "").toLowerCase();
    if (!body || !body.access_token || !body.refresh_token || !UUID_RE.test(uid)) return null;
    const expires = Number(body.expires_at) || nowSeconds() + (Number(body.expires_in) || 3600);
    return {
      access_token: String(body.access_token),
      refresh_token: String(body.refresh_token),
      expires_at: expires,
      uid,
      legacyPilotId: (prev && prev.legacyPilotId) || legacyFromSave(),
    };
  }

  function post(path, body) {
    return fetch(base + path, {
      method: "POST",
      headers: { apikey: anonKey, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).then((res) => {
      if (!res.ok) return { status: res.status, body: null };
      return res.json().then((json) => ({ status: res.status, body: json }));
    });
  }

  function signup() {
    return post("/auth/v1/signup", {}).then((r) => {
      const s = fromResponse(r.body, null);
      if (s) write(s);
      return s;
    });
  }

  function refresh(prev) {
    return post("/auth/v1/token?grant_type=refresh_token", { refresh_token: prev.refresh_token }).then((r) => {
      const s = fromResponse(r.body, prev);
      if (s) {
        write(s);
        return s;
      }
      // refresh recusado (revogado/expirado): nova conta anônima; rede/5xx: segue offline
      if (r.status === 400 || r.status === 401 || r.status === 403) {
        forget();
        return signup();
      }
      return null;
    });
  }

  function ensureSession(opts) {
    if (!ready()) return Promise.resolve(null);
    const force = !!(opts && opts.forceRefresh);
    const s = read();
    if (s && !force && Number(s.expires_at) - nowSeconds() > SKEW_SECONDS) return Promise.resolve(s);
    if (inflight) return inflight;
    inflight = Promise.resolve()
      .then(() => (s ? refresh(s) : signup()))
      .catch(() => null)
      .then((r) => {
        inflight = null;
        return r;
      });
    return inflight;
  }

  function authHeaders(session, extra) {
    const token = session && session.access_token ? session.access_token : anonKey;
    return Object.assign(
      { apikey: anonKey, "Content-Type": "application/json", Authorization: "Bearer " + token },
      extra || {}
    );
  }

  function uid() {
    const s = read();
    return s ? s.uid : "";
  }

  function legacyPilotId() {
    const s = read();
    return s ? s.legacyPilotId || "" : "";
  }

  // Mesma tag do get_leaderboard: upper(left(hex(sha256('nave-tag:' || uid)), 4))
  function tagOf(id) {
    const u = String(id || "").toLowerCase();
    if (!UUID_RE.test(u)) return Promise.resolve("");
    if (typeof crypto === "undefined" || !crypto.subtle || typeof TextEncoder === "undefined") {
      return Promise.resolve("");
    }
    return crypto.subtle
      .digest("SHA-256", new TextEncoder().encode("nave-tag:" + u))
      .then((buf) =>
        Array.from(new Uint8Array(buf).slice(0, 2))
          .map((b) => b.toString(16).padStart(2, "0"))
          .join("")
          .toUpperCase()
      )
      .catch(() => "");
  }

  return { KEY, configure, ensureSession, authHeaders, uid, legacyPilotId, tagOf, forget };
})();
