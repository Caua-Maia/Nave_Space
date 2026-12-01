// Sessão anônima do Supabase (E3): fetch puro, sem SDK.
// Guarda {access_token, refresh_token, expires_at, uid} em "nave-auth-v1" (fora do save).
// Nunca trava o jogo: sem rede ou sem config, ensureSession() resolve null e o jogo segue offline.
const Auth = (() => {
  const KEY = "nave-auth-v1";
  const BACKOFF_KEY = "nave-auth-backoff-v1";
  const SKEW_SECONDS = 60;
  const BACKOFF_STEPS = [60, 300, 900];
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  let base = "";
  let anonKey = "";
  let cached = null;
  let inflight = null;
  let networkTimeoutMs = 10000;

  function setNetworkTimeout(ms) {
    const n = Number(ms);
    networkTimeoutMs = Number.isFinite(n) && n > 0 ? n : 10000;
  }

  function fetchWithTimeout(url, init) {
    const abort = (rej) => rej(Object.assign(new Error("The operation was aborted"), { name: "AbortError" }));
    if (typeof AbortController === "undefined") {
      return Promise.race([
        fetch(url, init),
        new Promise((_, rej) => setTimeout(() => abort(rej), networkTimeoutMs)),
      ]);
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      try {
        ctrl.abort();
      } catch (err) {}
    }, networkTimeoutMs);
    const aborted = new Promise((_, rej) => {
      const go = () => abort(rej);
      if (ctrl.signal.aborted) go();
      else ctrl.signal.addEventListener("abort", go, { once: true });
    });
    return Promise.race([fetch(url, Object.assign({}, init, { signal: ctrl.signal })), aborted]).finally(() =>
      clearTimeout(timer)
    );
  }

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
    try {
      const raw = localStorage.getItem(KEY);
      const s = raw ? JSON.parse(raw) : null;
      if (valid(s)) {
        cached = s;
        return s;
      }
    } catch (err) {}
    cached = null;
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

  function readBackoff() {
    try {
      const b = JSON.parse(localStorage.getItem(BACKOFF_KEY) || "null");
      if (b && typeof b.until === "number" && Number.isFinite(b.until)) {
        const step = Math.max(0, b.step | 0);
        // Espera > 15 min (relógio que voltou ou valor adulterado) conta como vencida.
        if (b.until - Date.now() > 900000) return { until: 0, step };
        return { until: b.until, step };
      }
    } catch (err) {}
    return { until: 0, step: 0 };
  }

  function writeBackoff(b) {
    try {
      localStorage.setItem(BACKOFF_KEY, JSON.stringify(b));
    } catch (err) {}
  }

  function clearBackoff() {
    try {
      localStorage.removeItem(BACKOFF_KEY);
    } catch (err) {}
  }

  function blocked() {
    return readBackoff().until > Date.now();
  }

  function recordSignupFail(status) {
    const prev = readBackoff();
    const last = BACKOFF_STEPS.length - 1;
    const idx = status === 429 ? last : Math.min(prev.step || 0, last);
    writeBackoff({
      until: Date.now() + BACKOFF_STEPS[idx] * 1000,
      step: status === 429 ? last : Math.min(idx + 1, last),
    });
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
    return fetchWithTimeout(base + path, {
      method: "POST",
      headers: { apikey: anonKey, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).then((res) => {
      if (!res.ok) return { status: res.status, body: null };
      return res.json().then((json) => ({ status: res.status, body: json }));
    });
  }

  function signup() {
    if (blocked()) return Promise.resolve(null);
    return post("/auth/v1/signup", {}).then((r) => {
      const s = fromResponse(r.body, null);
      if (s) {
        clearBackoff();
        write(s);
        return s;
      }
      recordSignupFail(r.status);
      return null;
    });
  }

  function refresh(prev) {
    const latest = read();
    if (
      latest &&
      latest.refresh_token !== prev.refresh_token &&
      Number(latest.expires_at) - nowSeconds() > SKEW_SECONDS
    ) {
      return Promise.resolve(latest);
    }
    const used = (latest && latest.refresh_token) || prev.refresh_token;
    return post("/auth/v1/token?grant_type=refresh_token", { refresh_token: used }).then((r) => {
      const s = fromResponse(r.body, latest || prev);
      if (s) {
        write(s);
        return s;
      }
      // refresh recusado: se outra aba já gravou um token novo, usa o dela; senão, nova conta
      if (r.status === 400 || r.status === 401 || r.status === 403) {
        const other = read();
        if (other && other.refresh_token && other.refresh_token !== used) {
          if (Number(other.expires_at) - nowSeconds() > SKEW_SECONDS) return other;
          return refresh(other);
        }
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
    if (!s && blocked()) return Promise.resolve(null);
    if (inflight) return inflight;
    inflight = Promise.resolve()
      .then(() => (s ? refresh(s) : signup()))
      .catch(() => {
        if (!s) recordSignupFail(0);
        return null;
      })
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

  return { KEY, BACKOFF_KEY, configure, ensureSession, authHeaders, uid, legacyPilotId, tagOf, forget, setNetworkTimeout };
})();
