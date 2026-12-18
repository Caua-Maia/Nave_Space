// Teste de integração da Etapa 3 contra um Supabase LOCAL (`supabase start`) com a migration_e3_up.sql aplicada.
// Uso (no PC com Docker):
//   SUPABASE_URL=http://127.0.0.1:54321 SUPABASE_ANON_KEY=<anon local do `supabase status`> \
//   E3_DB_CONTAINER=supabase_db_<projeto> node tests/e3-integration.mjs
// Carrega js/save.js, js/auth.js e js/cloud.js reais num vm, trocando só EM MEMÓRIA a URL e a chave anon pelas locais
// (os arquivos de produção não mudam). E3_DB_CONTAINER é usado com `docker exec psql` para recuar o relógio
// de uma partida (simular tempo de jogo) e para conferir o banco. Não usa chave de serviço.
import { readFileSync } from "fs";
import { spawnSync } from "child_process";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import vm from "vm";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const BASE = String(process.env.SUPABASE_URL || "").replace(/\/+$/, "");
const ANON = String(process.env.SUPABASE_ANON_KEY || "");
const DB = String(process.env.E3_DB_CONTAINER || "");
if (!BASE || !ANON || !DB) {
  console.error("Defina SUPABASE_URL, SUPABASE_ANON_KEY e E3_DB_CONTAINER (Supabase local).");
  process.exit(2);
}
const host = new URL(BASE).hostname;
if (host !== "127.0.0.1" && host !== "localhost") {
  console.error("Este teste só roda contra o Supabase local (127.0.0.1/localhost). Host recusado: " + host);
  process.exit(2);
}

let failed = 0;
let passed = 0;
const ok = (m) => {
  passed += 1;
  console.log("ok:", m);
};
const fail = (m) => {
  failed += 1;
  console.log("FAIL:", m);
};
const show = (d) => {
  const t = d === undefined || d === null ? "" : JSON.stringify(d);
  return t ? " [" + (t.length > 160 ? t.slice(0, 160) + "…" : t) + "]" : "";
};
const check = (cond, msg, detail) => (cond ? ok(msg + show(detail)) : fail(msg + show(detail)));

function psql(sql) {
  const r = spawnSync("docker", ["exec", "-i", DB, "psql", "-U", "postgres", "-d", "postgres", "-At", "-v", "ON_ERROR_STOP=1"], {
    input: sql,
    encoding: "utf8",
  });
  if (r.status !== 0) throw new Error("psql: " + (r.stderr || r.stdout));
  return r.stdout.trim();
}
const lit = (s) => "'" + String(s).replace(/'/g, "''") + "'";

/** Cliente real (save/auth/cloud) num vm, apontado para o Supabase local só em memória. */
function loadClient() {
  const store = new Map();
  const ctx = {
    console,
    crypto: globalThis.crypto,
    TextEncoder,
    URL,
    fetch: (u, o) => fetch(u, o),
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    clearInterval() {},
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
    window: {},
  };
  vm.createContext(ctx);
  for (const f of ["js/save.js", "js/auth.js", "js/cloud.js"]) {
    let src = readFileSync(join(root, f), "utf8");
    if (f === "js/cloud.js") {
      const before = src;
      src = src.replace(/const URL = "[^"]*";/, "const URL = " + JSON.stringify(BASE) + ";");
      src = src.replace(/const KEY = "[^"]*";/, "const KEY = " + JSON.stringify(ANON) + ";");
      if (src === before || !src.includes(BASE)) throw new Error("não consegui trocar URL/KEY do cloud.js em memória");
    }
    vm.runInContext(src, ctx, { filename: f });
  }
  const run = (expr) => vm.runInContext(expr, ctx);
  return { ctx, run, store };
}

async function http(method, path, { token, body, headers } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: Object.assign(
      { apikey: ANON, Authorization: "Bearer " + (token || ANON), "Content-Type": "application/json" },
      headers || {}
    ),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch (e) {}
  return { status: res.status, json, text };
}

async function newUser() {
  const r = await http("POST", "/auth/v1/signup", { body: {} });
  if (r.status !== 200 || !r.json || !r.json.access_token) throw new Error("signup falhou: " + r.status + " " + r.text);
  return { token: r.json.access_token, uid: r.json.user.id, anon: r.json.user.is_anonymous };
}
const rpc = (u, name, args) => http("POST", "/rest/v1/rpc/" + name, { token: u && u.token, body: args || {} });
async function startRun(u, ship = "lanca", extra) {
  const r = await rpc(u, "start_run", Object.assign({ p_ship: ship, p_client: "e3-int" }, extra || {}));
  return r.json && r.json.ok ? r.json.run_id : r;
}
const psqlSoft = (sql) => {
  try {
    return psql(sql);
  } catch (e) {
    return "ERRO " + String(e.message).split("\n")[0].slice(0, 120);
  }
};
const age = (runId, seconds) => psqlSoft(`update private.runs set started_at = now() - interval '${seconds | 0} seconds' where id = ${lit(runId)};`);
const submit = (u, runId, o) =>
  rpc(u, "submit_score", {
    p_run_id: runId,
    p_name: o.name == null ? "Atacante" : o.name,
    p_score: o.score,
    p_wave: o.wave,
    p_play_seconds: o.sec,
  }).then((r) => (r.json && typeof r.json === "object" && "ok" in r.json ? r.json : { http: r.status, body: r.json }));
const runStatus = (runId) => psqlSoft(`select status from private.runs where id = ${lit(runId)};`);
const pgCode = (r) => (r.json && r.json.code) || "";

console.log("Supabase local:", BASE, "· container:", DB);
console.log("pg:", psql("select version();").split(",")[0]);

async function section(name, fn) {
  try {
    await fn();
  } catch (err) {
    fail(name + " abortou: " + String((err && err.message) || err).split("\n")[0].slice(0, 200));
  }
}

// Cenário reproduzível da simulação longa de combate. Serve de alarme se a
// regra de pontuação vigente recusar a nova escala. Executar só no banco local.
await section("escala do combo", async () => {
  const c = loadClient();
  const run = await c.run('Cloud.startRun("lanca")');
  if (!run) throw Error("start_run não abriu a partida da Lança");
  age(run, 890);
  const result = await c.run(`Cloud.submitRun(${JSON.stringify(run)}, { name: "Teste Combo", score: 828846, wave: 42, playSeconds: 890 })`);
  check(result.ok === true, "escala do combo na onda 42, 890 s e 828846 pontos", result);
});

// ---------------------------------------------------------------- 1) fluxo do cliente real
await section("fluxo do cliente", async () => {
  const c = loadClient();
  c.run('Save.setName("  Ana   Teste ")');
  const s = await c.run("Auth.ensureSession()");
  check(s && /^[0-9a-f-]{36}$/.test(s.uid), "cliente: signup anônimo pelo auth.js (body {})", s && { uid: s.uid });
  const isAnon = psql(`select is_anonymous from auth.users where id = ${lit(s.uid)};`);
  check(isAnon === "t", "cliente: auth.users.is_anonymous = true", isAnon);
  const runId = await c.run('Cloud.startRun("dardo")');
  check(/^[0-9a-f-]{36}$/.test(String(runId)), "cliente: Cloud.startRun → run_id", runId);
  const early = await c.run(`Cloud.submitRun(${JSON.stringify(runId)}, { name: "Ana Teste", score: 1000, wave: 1, playSeconds: 1 })`);
  check(early.reason === "too_fast" && early.final === true, "cliente: envio imediato → too_fast (queima)", early);
  const runId2 = await c.run('Cloud.startRun("dardo")');
  age(runId2, 120);
  // token inválido no storage → PostgREST 401 → cliente renova 1x com o refresh_token e repete
  const stored = JSON.parse(c.store.get("nave-auth-v1"));
  stored.access_token = "token-invalido";
  const c2 = loadClient();
  c2.store.set("nave-auth-v1", JSON.stringify(stored));
  c2.run('Save.setName("Ana Teste")');
  const r = await c2.run(`Cloud.submitRun(${JSON.stringify(runId2)}, { name: "  Ana   Teste ", score: 50000, wave: 5, playSeconds: 110 })`);
  check(r.ok === true && r.final === true, "cliente: token vencido → renova 1x → submit_score ok (partida de 120 s, onda 5, 50 mil)", r);
  const replay = await c2.run(`Cloud.submitRun(${JSON.stringify(runId2)}, { name: "Ana Teste", score: 50000, wave: 5, playSeconds: 110 })`);
  check(replay.reason === "run_used" && replay.final === true, "cliente: reenviar a mesma partida → run_used", replay);
  const boards = JSON.parse(JSON.stringify(await c2.run("Cloud.boards()")));
  const mine = boards.survival.find((x) => x.name === "Ana Teste");
  const tag = await c2.run(`Auth.tagOf(${JSON.stringify(s.uid)})`);
  check(boards.ok && mine && mine.verified === true && mine.pilotTag === tag && mine.extra === "onda 5", "cliente: get_leaderboard traz a linha com pilot_tag = Auth.tagOf(uid) e verified", { mine, tag });
  const legacy = boards.survival.filter((x) => x.verified === false).map((x) => x.name);
  check(legacy.length > 0, "cliente: linhas legadas (antes da E3) vêm com verified=false", legacy);
  c2.run("Cloud.sync()");
  await new Promise((res) => setTimeout(res, 1500));
  const pilot = psqlSoft(`select name || '|' || ship_id from public.pilots where id = ${lit(s.uid)};`);
  check(pilot === "Ana Teste|lanca", "cliente: Cloud.sync grava pilots com id = uid da sessão", pilot);
  const pulled = await c2.run("Cloud.pull()");
  check(pulled && pulled.id === s.uid, "cliente: Cloud.pull lê só a própria linha", pulled && pulled.id);
  const legacyId = c2.run("Auth.legacyPilotId()");
  check(typeof legacyId === "string", "cliente: legacyPilotId guardado na sessão", legacyId);
  // a partida já expirada
  const runId3 = await c2.run('Cloud.startRun("lanca")');
  psqlSoft(`update private.runs set started_at = now() - interval '13 hours', expires_at = now() - interval '1 hour' where id = ${lit(runId3)};`);
  const exp = await c2.run(`Cloud.submitRun(${JSON.stringify(runId3)}, { name: "Ana Teste", score: 10, wave: 1, playSeconds: 30 })`);
  check(exp.reason === "run_expired" && exp.final === true, "cliente: partida fora do prazo → run_expired", exp);
});

// ---------------------------------------------------------------- 2) ataques pelo HTTP (devem ser recusados pelo servidor)
await section("ataques", async () => {
const A = await newUser();
const B = await newUser();
const D = await newUser();
const E = await newUser();

  const row = { mode: "survival", name: "HACK", score: 499999999, extra: "onda 99", ship_id: "lanca" };
  const r1 = await http("POST", "/rest/v1/scores", { body: row });
  check((r1.status === 401 || r1.status === 403) && pgCode(r1) === "42501", "ataque 1: anon POST /rest/v1/scores → 401/403 42501", [r1.status, pgCode(r1)]);
  const r2 = await http("POST", "/rest/v1/scores", { token: A.token, body: Object.assign({ pilot_id: A.uid }, row) });
  check(r2.status === 403 && pgCode(r2) === "42501", "ataque 2: POST /rest/v1/scores com JWT de usuário → 403 42501", [r2.status, pgCode(r2)]);

  const runA = await startRun(A);
  age(runA, 120);
  const okA = await submit(A, runA, { name: "Piloto A", score: 40000, wave: 4, sec: 115 });
  check(okA.ok === true, "controle: envio legítimo (120 s, onda 4, 40 mil) aceito", okA);
  const rep = await submit(A, runA, { name: "Piloto A", score: 40000, wave: 4, sec: 115 });
  check(rep.reason === "run_used", "ataque 3: replay do mesmo run_id → run_used", rep);

  const runA2 = await startRun(A);
  age(runA2, 60);
  const other = await submit(B, runA2, { score: 1000, wave: 1, sec: 50 });
  check(other.reason === "run_invalid", "ataque 4: run de outro uid → run_invalid", other);
  check(runStatus(runA2) === "open", "ataque 4: a sessão do dono continua aberta", runStatus(runA2));

  const cases = [
    ["score 450 milhões em 60 s", { score: 450000000, wave: 5, sec: 55 }, "score_implausible"],
    ["onda 40 em 60 s", { score: 1000, wave: 40, sec: 55 }, "wave_implausible"],
    ["play_seconds 5000 em 60 s", { score: 1000, wave: 2, sec: 5000 }, "time_mismatch"],
  ];
  for (const [label, o, want] of cases) {
    const run = await startRun(B);
    age(run, 60);
    const r = await submit(B, run, o);
    check(r.reason === want, "ataque 5: " + label + " → " + want, r);
    const retry = await submit(B, run, { score: 10, wave: 1, sec: 50 });
    check(retry.reason === "run_used", "ataque 6: tentar de novo depois da recusa (" + want + ") → run_used", retry);
  }
  const fast = await startRun(B);
  const rf = await submit(B, fast, { score: 10, wave: 1, sec: 1 });
  check(rf.reason === "too_fast", "ataque 5: envio imediato → too_fast", rf);

  const p1 = await startRun(D);
  const p2 = await startRun(D);
  check(runStatus(p1) === "superseded" && runStatus(p2) === "open", "ataque 7: duas sessões em paralelo → a primeira vira superseded", [runStatus(p1), runStatus(p2)]);
  age(p1, 60);
  const sup = await submit(D, p1, { score: 10, wave: 1, sec: 50 });
  check(sup.reason === "run_used", "ataque 7: enviar pela sessão superseded → run_used", sup);

  // 8) pilots de outro usuário
  await http("POST", "/rest/v1/pilots?on_conflict=id", { token: A.token, body: { id: A.uid, name: "Piloto A" }, headers: { Prefer: "resolution=merge-duplicates,return=minimal" } });
  const an = await http("GET", "/rest/v1/pilots?select=*");
  check((an.status === 401 || an.status === 403) && pgCode(an) === "42501", "ataque 8: anon lendo pilots → sem acesso (42501)", [an.status, pgCode(an)]);
  const anw = await http("POST", "/rest/v1/pilots", { body: { id: A.uid, name: "Invasor" } });
  check((anw.status === 401 || anw.status === 403) && pgCode(anw) === "42501", "ataque 8: anon escrevendo pilots → 42501", [anw.status, pgCode(anw)]);
  const bu = await http("PATCH", "/rest/v1/pilots?id=eq." + A.uid, { token: B.token, body: { name: "Invasor" }, headers: { Prefer: "return=representation" } });
  check(bu.status === 200 && Array.isArray(bu.json) && bu.json.length === 0, "ataque 8: outro uid atualizando a linha de A → 0 linhas", [bu.status, bu.json]);
  const br = await http("GET", "/rest/v1/pilots?select=id&id=eq." + A.uid, { token: B.token });
  check(br.status === 200 && Array.isArray(br.json) && br.json.length === 0, "ataque 8: outro uid lendo a linha de A → 0 linhas", br.json);
  const mv = await http("PATCH", "/rest/v1/pilots?id=eq." + A.uid, { token: A.token, body: { id: B.uid } });
  check(mv.status === 403 && pgCode(mv) === "42501", "ataque 8: trocar o próprio id para o de outro → violação de RLS 42501", [mv.status, pgCode(mv)]);
  check(psqlSoft(`select name from public.pilots where id = ${lit(A.uid)};`) === "Piloto A", "ataque 8: linha de A intacta", null);

  // 9) modo story
  const st = await rpc(E, "start_run", { p_ship: "lanca", p_client: "e3-int", p_mode: "story" });
  check(st.json && st.json.reason === "mode_not_allowed", "ataque 9: start_run com p_mode=story → mode_not_allowed", st.json);
  let c23514 = "";
  try {
    psql(`begin; set local nave_space.via_submit = 'on'; insert into public.scores (mode, name, score, extra) values ('story', 'X', 1, 'fase 1'); rollback;`);
  } catch (e) {
    c23514 = /23514|scores_mode_survival_only/.test(String(e.message)) ? "23514" : String(e.message).slice(0, 160);
  }
  check(c23514 === "23514", "ataque 9: linha nova com mode=story barrada pela constraint (23514)", c23514);

  // 10) nomes
  const nr = await startRun(E);
  age(nr, 60);
  for (const [label, name] of [["HTML", "<b>x</b>"], ["zero-width", "Ana\u200b"], ["emoji", "Ana \u{1F680}"]]) {
    const r = await submit(E, nr, { name, score: 100, wave: 1, sec: 50 });
    check(r.reason === "name_invalid", "ataque 10: nome com " + label + " → name_invalid", r);
  }
  check(runStatus(nr) === "open", "ataque 10: name_invalid não queima a sessão", runStatus(nr));
  const fixed = await submit(E, nr, { name: "  Eva   Nova ", score: 100, wave: 1, sec: 50 });
  check(fixed.ok === true && fixed.name === "Eva Nova", "ataque 10: corrigir o nome e reenviar na mesma sessão → ok (nome normalizado)", fixed);
  const pn = await http("POST", "/rest/v1/pilots?on_conflict=id", { token: E.token, body: { id: E.uid, name: "<b>" }, headers: { Prefer: "resolution=merge-duplicates,return=minimal" } });
  check(pn.status === 400 && pgCode(pn) === "23514", "ataque 10: nome com HTML em pilots → 23514", [pn.status, pgCode(pn)]);

  // 11) colunas e TRUNCATE
  for (const col of ["integrity_token", "run_id"]) {
    const r = await http("GET", "/rest/v1/scores?select=" + col + "&limit=1");
    check((r.status === 401 || r.status === 403) && pgCode(r) === "42501", "ataque 11: anon lendo scores." + col + " → 42501", [r.status, pgCode(r)]);
  }
  for (const role of ["anon", "authenticated"]) {
    let code = "";
    try {
      psql(`begin; set local role ${role}; truncate public.scores; rollback;`);
      code = "PASSOU";
    } catch (e) {
      code = /permission denied|42501/.test(String(e.message)) ? "42501" : String(e.message).slice(0, 120);
    }
    check(code === "42501", "ataque 11: TRUNCATE scores como " + role + " → 42501", code);
  }
  const lb = await rpc(null, "get_leaderboard", { p_limit: 50 });
  const leak = JSON.stringify(lb.json || "");
  check(lb.status === 200 && !/integrity_token|run_id|pilot_id|[0-9a-f]{8}-[0-9a-f]{4}-/.test(leak), "ataque 11: get_leaderboard não expõe token, run_id nem UUID", lb.status);

  // 12) 31 start_run em 10 min
  const F = await newUser();
  const seen = [];
  for (let i = 0; i < 31; i++) {
    const r = await rpc(F, "start_run", { p_ship: "lanca", p_client: "e3-int" });
    seen.push(r.json && (r.json.ok ? "ok" : r.json.reason));
  }
  check(seen.slice(0, 30).every((x) => x === "ok") && seen[30] === "rate_limit", "ataque 12: 31º start_run em 10 min → rate_limit", seen.slice(28));

  // 13) options de 5 KB
  const big = { blob: "x".repeat(5 * 1024) };
  const po = await http("POST", "/rest/v1/pilots?on_conflict=id", { token: D.token, body: { id: D.uid, name: "Piloto D", options: big }, headers: { Prefer: "resolution=merge-duplicates,return=minimal" } });
  check(po.status === 400 && pgCode(po) === "23514", "ataque 13: options de 5 KB em pilots → 23514", [po.status, pgCode(po)]);

  // extras: sem sessão não abre partida; ship inválido
  const na = await rpc(null, "start_run", { p_ship: "lanca" });
  check((na.status === 401 || na.status === 403) && pgCode(na) === "42501", "extra: start_run sem sessão (anon) → 42501", [na.status, pgCode(na)]);
  const sh = await rpc(E, "start_run", { p_ship: "nave-hack" });
  check(sh.json && sh.json.reason === "ship_invalid", "extra: start_run com nave inexistente → ship_invalid", sh.json);
});

// ---------------------------------------------------------------- 3) paridade do normalizador de nome (cliente × servidor)
await section("paridade do nome", async () => {
  const casos = JSON.parse(readFileSync(join(root, "tests/fixtures/nomes-e3.json"), "utf8")).casos;
  const values = casos.map((c, i) => `(${i}, '${Buffer.from(c.in, "utf8").toString("hex")}')`).join(", ");
  const server = JSON.parse(
    psql(`select json_agg(private.e3_normalize_name(convert_from(decode(h, 'hex'), 'UTF8')) order by i) from (values ${values}) v(i, h);`)
  );
  const c = loadClient();
  const client = casos.map((x) => {
    c.ctx.__n = x.in;
    return c.run("Save.normalizeName(__n)");
  });
  const diff = casos.map((x, i) => ({ in: x.in, server: server[i], client: client[i], want: x.out })).filter((d) => d.server !== d.client || d.server !== d.want);
  check(diff.length === 0, "paridade: Save.normalizeName = private.e3_normalize_name nos " + casos.length + " casos do JSON compartilhado", diff.length ? diff : undefined);
});

console.log(`\nintegração E3: ${passed} ok, ${failed} falha(s)`);
process.exit(failed ? 1 : 0);
