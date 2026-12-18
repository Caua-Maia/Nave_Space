const Cloud = (() => {
  const URL = "https://sncenrdjoxbbzvlxyrcj.supabase.co";
  const KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InNuY2VucmRqb3hiYnp2bHh5cmNqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTE5NDQ4NjEsImV4cCI6MjEwNzUyMDg2MX0.K1sYHW0yhqemlCnf_QcmjIlWSiN9bTCRVT6WfCMLuqQ";
  const CLIENT = "web-e3-score2";
  const PENDING_KEY = "nave-cloud-pending-v1";
  const RUN_TTL_MS = 12 * 3600 * 1000;
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  // Recusas que encerram a partida no servidor (ou já encerrada): o jogo zera o runId.
  const FINAL_REASONS = [
    "run_invalid",
    "run_used",
    "run_expired",
    "too_fast",
    "time_mismatch",
    "wave_implausible",
    "score_implausible",
    "input_invalid",
    "rejected",
  ];
  let timer = 0;
  let coopOnline = null;
  let coopProbeInterval = 0;
  let coopListener = null;
  let lastStartReason = "";
  let networkTimeoutMs = 10000;
  const runExpiry = new Map();
  let flushing = null;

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

  function startReason() {
    return lastStartReason;
  }

  if (typeof Auth !== "undefined") Auth.configure(URL, KEY);

  function configured() {
    return KEY.indexOf("PENDING") !== 0 && typeof Auth !== "undefined" && typeof fetch === "function";
  }

  /** Só para leitura pública (get_leaderboard): apikey + Bearer anon. */
  function anonHeaders(extra) {
    return Object.assign(
      {
        apikey: KEY,
        Authorization: "Bearer " + KEY,
        "Content-Type": "application/json",
      },
      extra || {}
    );
  }

  function shipId(id) {
    return id === "dardo" || id === "bastiao" ? id : "lanca";
  }

  function isRunId(id) {
    return typeof id === "string" && UUID_RE.test(id);
  }

  /**
   * Chamada autenticada (Bearer do usuário). Com 401 (token vencido) renova 1x e repete.
   * 403 (RLS etc.) não força renovação. Timeout e rede caem como "network".
   * Resolve { kind: "ok", res } | { kind: "auth", status } | { kind: "http", status } | { kind: "network" }.
   */
  function authedFetch(path, init) {
    if (!configured()) return Promise.resolve({ kind: "network" });
    const send = (s) =>
      fetchWithTimeout(URL + path, Object.assign({}, init, { headers: Auth.authHeaders(s, init && init.headers) }));
    return Auth.ensureSession()
      .then((s) => {
        if (!s) return { kind: "network" };
        return send(s).then((res) => {
          if (res.status !== 401) return { kind: res.ok ? "ok" : "http", res, status: res.status };
          return Auth.ensureSession({ forceRefresh: true }).then((s2) => {
            if (!s2) return { kind: "auth", status: res.status };
            return send(s2).then((res2) => {
              if (res2.status === 401) return { kind: "auth", status: res2.status };
              return { kind: res2.ok ? "ok" : "http", res: res2, status: res2.status };
            });
          });
        });
      })
      .catch(() => ({ kind: "network" }));
  }

  function rpc(name, args) {
    return authedFetch("/rest/v1/rpc/" + name, { method: "POST", body: JSON.stringify(args || {}) }).then((r) => {
      if (r.kind !== "ok") return r;
      return r.res
        .json()
        .then((body) => ({ kind: "json", body }))
        .catch(() => ({ kind: "network" }));
    });
  }

  function pilotBody(data, uid) {
    const name = typeof Save.normalizeName === "function" ? Save.normalizeName(data.name) : null;
    if (!uid || !name) return null;
    return {
      id: uid,
      name,
      ship_id: shipId(data.shipId),
      options: data.options || {},
      updated_at: new Date().toISOString(),
    };
  }

  /** Sobe o perfil do piloto na linha do próprio uid (RLS: só o dono escreve). */
  function sync() {
    if (!configured()) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      Auth.ensureSession()
        .then((s) => {
          if (!s) return null;
          const body = pilotBody(Save.load(), s.uid);
          if (!body) return null;
          return authedFetch("/rest/v1/pilots?on_conflict=id", {
            method: "POST",
            headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
            body: JSON.stringify(body),
          });
        })
        .catch(() => {});
    }, 400);
  }

  function pull() {
    if (!configured()) return Promise.resolve(null);
    return Auth.ensureSession()
      .then((s) => {
        if (!s) return null;
        return authedFetch("/rest/v1/pilots?id=eq." + encodeURIComponent(s.uid) + "&select=*", { method: "GET" }).then(
          (r) => (r.kind === "ok" ? r.res.json() : null)
        );
      })
      .then((rows) => {
        if (!rows) return null;
        const row = rows[0];
        if (!row) {
          // primeira sessão desta conta: sobe o perfil (nome, nave, opções) na linha nova (id = uid)
          sync();
          return null;
        }
        Save.setShip(shipId(row.ship_id));
        if (row.options && typeof row.options === "object") Save.setOptions(row.options);
        if (typeof Settings !== "undefined") Settings.apply();
        return row;
      })
      .catch(() => null);
  }

  /** Abre uma partida de Sobrevivência no servidor. Resolve o run_id ou null (a partida roda igual, só não vale ranking). */
  function takeStart(r) {
    const body = r && r.kind === "json" ? r.body : null;
    if (body && body.ok === true && isRunId(body.run_id)) {
      lastStartReason = "";
      const until = Date.parse(body.expires_at);
      // Limita também as partidas abandonadas antes de enviar uma pontuação.
      if (runExpiry.size >= 16) runExpiry.delete(runExpiry.keys().next().value);
      runExpiry.set(body.run_id, Number.isFinite(until) ? until : Date.now() + RUN_TTL_MS);
      return body.run_id;
    }
    if (body && body.reason) lastStartReason = String(body.reason);
    else if (r && r.kind === "http") lastStartReason = r.status === 429 ? "rate_limit" : r.status >= 500 ? "network" : "rejected";
    else if (r && r.kind === "auth") lastStartReason = "auth";
    else lastStartReason = "network";
    return null;
  }

  function startRun(ship) {
    lastStartReason = "";
    if (!configured()) {
      lastStartReason = "network";
      return Promise.resolve(null);
    }
    const args = { p_ship: shipId(ship), p_client: CLIENT };
    const once = () => rpc("start_run", args).then(takeStart, () => {
      lastStartReason = "network";
      return null;
    });
    return once().then((id) => {
      if (id || lastStartReason !== "network") return id;
      return once();
    });
  }

  function readPending() {
    try {
      const list = JSON.parse(localStorage.getItem(PENDING_KEY) || "[]");
      return Array.isArray(list) ? list.filter((p) => p && isRunId(p.runId) && p.payload).slice(-5) : [];
    } catch (err) {
      return [];
    }
  }

  function writePending(list) {
    try {
      if (list.length) localStorage.setItem(PENDING_KEY, JSON.stringify(list.slice(-5)));
      else localStorage.removeItem(PENDING_KEY);
    } catch (err) {}
  }

  function keepPending(runId, payload) {
    const list = readPending().filter((p) => p.runId !== runId);
    list.push({ runId, payload, until: runExpiry.get(runId) || Date.now() + RUN_TTL_MS });
    writePending(list);
  }

  function dropPending(runId) {
    writePending(readPending().filter((p) => p.runId !== runId));
  }

  function validScore(payload, runId) {
    return payload.p_run_id === runId && typeof payload.p_name === "string" &&
      Save.normalizeName(payload.p_name) === payload.p_name &&
      Number.isSafeInteger(payload.p_score) && payload.p_score >= 0 &&
      Number.isSafeInteger(payload.p_wave) && payload.p_wave > 0 &&
      Number.isSafeInteger(payload.p_play_seconds) && payload.p_play_seconds >= 0 &&
      Object.keys(payload).length === 5;
  }

  function sendScore(payload, runId) {
    // A fila vem do armazenamento local. Validar também o reenvio antes da RPC.
    if (!validScore(payload, runId)) return Promise.resolve({ ok: false, reason: "input_invalid", final: false, local: true });
    return rpc("submit_score", payload).then((r) => {
      if (r.kind === "json") {
        const body = r.body || {};
        if (body.ok === true) return { ok: true, reason: "ok", name: body.name, final: true };
        const reason = String(body.reason || "rejected");
        return { ok: false, reason, final: FINAL_REASONS.indexOf(reason) >= 0 };
      }
      if (r.kind === "http" && r.status === 429) return { ok: false, reason: "rate_limit", final: false };
      if (r.kind === "http" && r.status >= 400 && r.status < 500) return { ok: false, reason: "rejected", final: true };
      return { ok: false, reason: "network", final: false, retry: r.kind !== "auth" };
    });
  }

  /**
   * Envia o resultado de uma partida aberta com startRun. Quem decide é o servidor (submit_score).
   * entry = { name, score, wave, playSeconds }. Resolve { ok, reason, final } (final = zerar o runId).
   */
  function submitRun(runId, entry) {
    if (!isRunId(runId)) return Promise.resolve({ ok: false, reason: "no_run", final: true });
    const name = entry && typeof entry.name === "string" && Save.normalizeName(entry.name);
    if (!name) return Promise.resolve({ ok: false, reason: "name_invalid", final: false });
    if (!configured()) return Promise.resolve({ ok: false, reason: "network", final: false });
    const payload = {
      p_run_id: runId,
      p_name: name,
      p_score: entry.score,
      p_wave: entry.wave,
      p_play_seconds: Number.isFinite(entry.playSeconds) ? Math.floor(entry.playSeconds) : null,
    };
    return sendScore(payload, runId)
      .then((r) => {
        if (r.retry) keepPending(runId, payload);
        else if (r.final) {
          runExpiry.delete(runId);
          dropPending(runId);
        }
        return { ok: r.ok, reason: r.reason, final: r.final };
      })
      .catch(() => ({ ok: false, reason: "network", final: false }));
  }

  // Mantém a fila até uma resposta definitiva. Uma segunda abertura offline
  // não apaga o resultado e duas chamadas na mesma aba compartilham o envio.
  function flushPending() {
    if (flushing) return flushing;
    const list = readPending();
    if (!list.length || !configured()) return Promise.resolve([]);
    flushing = Promise.all(list.map(async ({ runId, payload, until }) => {
      if (!Number.isFinite(until) || until <= Date.now()) {
        dropPending(runId);
        return { runId, ok: false, reason: "run_expired" };
      }
      try {
        const r = await sendScore(payload, runId);
        if (r.final || r.local || r.reason === "name_invalid") dropPending(runId);
        return { runId, ok: r.ok, reason: r.reason };
      } catch {
        return { runId, ok: false, reason: "network" };
      }
    })).finally(() => { flushing = null; });
    return flushing;
  }

  function boardRow(row) {
    return {
      pos: row.pos | 0,
      name: String(row.name || "ANÔNIMO").slice(0, 16),
      score: row.score | 0,
      extra: String(row.wave || row.extra || ""),
      shipId: shipId(row.ship_id),
      pilotTag: /^[0-9A-F]{4}$/.test(String(row.pilot_tag || "")) ? row.pilot_tag : "",
      verified: row.verified !== false,
    };
  }

  /** Top 10 global (o servidor já deduplica por piloto). */
  function board() {
    return fetchWithTimeout(URL + "/rest/v1/rpc/get_leaderboard", {
      method: "POST",
      headers: anonHeaders(),
      body: JSON.stringify({ p_limit: 10 }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((rows) => (Array.isArray(rows) ? { ok: true, list: rows.map(boardRow) } : { ok: false, list: [] }))
      .catch(() => ({ ok: false, list: [] }));
  }

  /** Só Sobrevivência vai para a nuvem; a História fica no ranking local. */
  function boards() {
    if (KEY.indexOf("PENDING") === 0 || typeof fetch !== "function") {
      return Promise.resolve({ ok: false, survival: [], story: [] });
    }
    return board().then((one) => ({ ok: one.ok, survival: one.list, story: [] }));
  }

  function probeCoopServer() {
    if (KEY.indexOf("PENDING") === 0) {
      coopOnline = false;
      return Promise.resolve(false);
    }
    return fetchWithTimeout(URL + "/rest/v1/rpc/get_leaderboard?p_limit=1", {
      method: "GET",
      headers: anonHeaders(),
    })
      .then((res) => {
        const ok = res.ok;
        coopOnline = ok;
        return ok;
      })
      .catch(() => {
        coopOnline = false;
        return false;
      });
  }

  /** Modo online (coop) ligado em js/features.js? Sem a flag, nada de Realtime/WebSocket. */
  function onlineEnabled() {
    return typeof Features !== "undefined" && Features.on("online");
  }

  function probeRealtime() {
    if (!onlineEnabled() || KEY.indexOf("PENDING") === 0) {
      coopOnline = false;
      return Promise.resolve(false);
    }
    return new Promise((resolve) => {
      let finished = false;
      const done = (ok) => {
        if (finished) return;
        finished = true;
        coopOnline = ok;
        resolve(ok);
      };
      let ws;
      try {
        const wsUrl =
          URL.replace("https://", "wss://") +
          "/realtime/v1/websocket?apikey=" +
          encodeURIComponent(KEY) +
          "&vsn=1.0.0";
        ws = new WebSocket(wsUrl);
      } catch (err) {
        done(false);
        return;
      }
      const timeout = setTimeout(() => {
        try {
          ws.close();
        } catch (e) {}
        done(false);
      }, 5500);
      ws.onopen = () => {
        clearTimeout(timeout);
        try {
          ws.close();
        } catch (e) {}
        done(true);
      };
      ws.onerror = () => {
        clearTimeout(timeout);
        done(false);
      };
    });
  }

  function coopReady() {
    return coopOnline;
  }

  function watchCoop(onChange) {
    coopListener = typeof onChange === "function" ? onChange : null;
    if (!onlineEnabled()) {
      clearInterval(coopProbeInterval);
      coopProbeInterval = 0;
      coopOnline = false;
      return;
    }
    const run = () =>
      probeRealtime().then((ok) => {
        if (coopListener) coopListener(ok);
        return ok;
      });
    clearInterval(coopProbeInterval);
    coopProbeInterval = 0;
    run();
    coopProbeInterval = setInterval(run, 45000);
  }

  return {
    sync,
    pull,
    startRun,
    startReason,
    submitRun,
    flushPending,
    setNetworkTimeout,
    boards,
    url: () => URL,
    key: () => KEY,
    probeCoopServer,
    probeRealtime,
    coopReady,
    watchCoop,
  };
})();
