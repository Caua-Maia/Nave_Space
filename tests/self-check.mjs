/**
 * Smoke tests de contrato (Node 18+). Não abre o browser.
 * Inclui a base da reforma: index × sw.js, ids do DOM, Save, pools e SurvivalMega.
 * Rode: node tests/self-check.mjs
 */
import { readFileSync, existsSync, writeFileSync, mkdtempSync, cpSync, rmSync } from "fs";
import { spawnSync } from "child_process";
import assert from "node:assert/strict";
import { tmpdir } from "os";
import vm from "vm";
import { createHash } from "crypto";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
/** Modo lote (opt-in): CACHE atrasado vira aviso em vez de falha. Padrão = falha. */
const CACHE_LOTE = process.env.SELF_CHECK_LOTE === "1";
let failed = 0;

function fail(msg) {
  console.error("FAIL:", msg);
  failed += 1;
}

function ok(msg) {
  console.log("ok:", msg);
}

function hexSha256(payload) {
  return createHash("sha256").update(payload, "utf8").digest("hex");
}

/* ---------- Base da reforma (Etapa 0): contratos de estrutura ---------- */

function readText(rel) {
  return readFileSync(join(root, rel), "utf8");
}

function stripQuery(src) {
  return String(src).split("?")[0].split("#")[0].replace(/^\.\//, "");
}

function sameSet(a, b) {
  const onlyA = [...a].filter((x) => !b.has(x));
  const onlyB = [...b].filter((x) => !a.has(x));
  return { equal: onlyA.length === 0 && onlyB.length === 0, onlyA, onlyB };
}

function swFiles(swSrc) {
  const m = swSrc.match(/const FILES = \[([\s\S]*?)\];/);
  if (!m) throw new Error("Não achei FILES em sw.js");
  return [...m[1].matchAll(/"([^"]*)"/g)].map((x) => x[1]);
}

const indexHtml = readText("index.html");
const swSrc = readText("sw.js");

// T1: scripts do index.html == arquivos JS do cache do sw.js, e todos existem
try {
  const scripts = [...indexHtml.matchAll(/<script\s+[^>]*src="([^"]+)"/g)].map((x) => stripQuery(x[1]));
  const files = swFiles(swSrc).map(stripQuery);
  const swJs = new Set(files.filter((f) => /\.js$/i.test(f)));
  const cmp = sameSet(new Set(scripts), swJs);
  if (!cmp.equal) {
    fail(
      "Scripts do index.html e FILES do sw.js divergem. Só no index: [" +
        cmp.onlyA.join(", ") +
        "] | só no sw.js: [" +
        cmp.onlyB.join(", ") +
        "]"
    );
  } else {
    ok("index.html e sw.js listam os mesmos " + swJs.size + " scripts");
  }
  const missing = [...new Set([...scripts, ...files])].filter((f) => f && !existsSync(join(root, f)));
  if (missing.length) fail("Arquivos referenciados que não existem: " + missing.join(", "));
  else ok("Todos os arquivos do index.html e do sw.js existem");
} catch (err) {
  fail("T1 " + (err.message || String(err)));
}

// T2: versão do cache do sw.js == ?v= do registro do service worker
try {
  const c = swSrc.match(/const CACHE = "[^"]*?v(\d+)"/);
  const r = indexHtml.match(/serviceWorker\.register\("sw\.js\?v=(\d+)"/);
  if (!c || !r) fail("Não achei a versão do CACHE no sw.js ou o register no index.html");
  else if (c[1] !== r[1]) fail("CACHE do sw.js (v" + c[1] + ") difere de sw.js?v=" + r[1] + " no index.html");
  else ok("Versão do cache alinhada (v" + c[1] + ")");
} catch (err) {
  fail("T2 " + (err.message || String(err)));
}

// Um primeiro acesso online deve bastar para o próximo boot offline, inclusive em subpasta.
try {
  const location = new URL("https://example.test/Nave_Space/sw.js");
  const handlers = {};
  const paths = new Set();
  const deleted = [];
  const cache = {
    async addAll(requests) {
      for (const req of requests) paths.add(req.url);
    },
    async match(url) {
      return paths.has(url) ? new Response(url) : undefined;
    },
  };
  const caches = {
    open: async () => cache,
    keys: async () => ["outro-app", "space-survivor-v1", cacheName],
    delete: async (key) => deleted.push(key),
  };
  const self = { location, addEventListener: (type, fn) => { handlers[type] = fn; }, clients: { claim() {} } };
  const fetch = async () => { throw new Error("offline"); };
  const cacheName = vm.runInNewContext(swSrc + "\nCACHE", { self, caches, fetch, URL, Request, Response });
  async function dispatch(type, request) {
    let response;
    const take = (p) => { response = p; };
    handlers[type]({ waitUntil: take, respondWith: take, request });
    return response;
  }
  await dispatch("install");
  await dispatch("activate");
  assert.deepEqual(deleted, ["space-survivor-v1"]);
  const assets = [...indexHtml.matchAll(/(?:src|href)="([^"]+\.(?:js|css)\?v=\d+)"/g)].map((m) => m[1]);
  for (const file of ["./", "index.html", ...assets]) {
    const request = new Request(new URL(file, location));
    const res = await dispatch("fetch", request);
    assert.equal(await res?.text(), new URL(file.split("?")[0], location).href, file);
  }
  for (const path of ["ausente.js", "https://api.example.test/rpc/get_leaderboard"]) {
    assert.equal(await dispatch("fetch", new Request(new URL(path, location))), undefined);
  }
  cache.addAll = async () => { throw new Error("falha de instalação"); };
  await assert.rejects(dispatch("install"), /falha de instalação/);
  ok("SW: boot offline com JS/CSS versionados, caches alheios preservados e falha de precache sinalizada");
} catch (err) {
  fail("SW offline: " + err.message);
}

// T3: todo id usado em GameUi.collectElements existe no index.html
try {
  const ui = readText("js/game/game-ui.js");
  const body = ui.match(/function collectElements\(\)\s*\{([\s\S]*?)\n  \}/);
  if (!body) throw new Error("Não achei collectElements em js/game/game-ui.js");
  const ids = [...body[1].matchAll(/getElementById\("([^"]+)"\)/g)].map((x) => x[1]);
  const htmlIds = new Set([...indexHtml.matchAll(/\bid="([^"]+)"/g)].map((x) => x[1]));
  const missing = ids.filter((id) => !htmlIds.has(id));
  if (!ids.length) fail("collectElements sem ids");
  else if (missing.length) fail("ids de collectElements ausentes no index.html: " + missing.join(", "));
  else ok("Os " + ids.length + " ids de collectElements existem no index.html");
} catch (err) {
  fail("T3 " + (err.message || String(err)));
}

// T4..T6: carrega entities/save/megaboss num contexto isolado (sem DOM)
function makeContext() {
  const store = new Map();
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };
  const ctx = { console, crypto: globalThis.crypto, AbortController, setTimeout, clearTimeout, localStorage, window: {} };
  vm.createContext(ctx);
  return ctx;
}

const VM_FILES = [
  "js/entities.js",
  "js/save.js",
  "js/game/game-combat.js",
  "js/megaboss/megaboss-titan.js",
  "js/megaboss/megaboss-survival.js",
  "js/megaboss/megaboss-prisma.js",
  "js/megaboss/megaboss-orbita.js",
];

let sandbox = null;
try {
  const ctx = makeContext();
  for (const f of VM_FILES) vm.runInContext(readText(f), ctx, { filename: f });
  const kinds = vm.runInContext(
    "[typeof Save, typeof BulletPool, typeof EnemyPool, typeof ParticlePool, typeof MegaBoss, typeof PrismaMega, typeof OrbitaMega, typeof SurvivalMega].join(',')",
    ctx
  );
  if (kinds.split(",").some((k) => k === "undefined")) fail("Globais ausentes após carregar no vm: " + kinds);
  else {
    sandbox = ctx;
    ok("entities.js, save.js e megaboss/* carregam no vm sem erro");
  }
} catch (err) {
  fail("T4 carga no vm: " + (err.message || String(err)));
}

// T4: Save preserva história, quadro da história, sessão e options.showCoop
if (sandbox) {
  try {
    const r = vm.runInContext(
      `(() => {
        const session = { v: 2, mode: "story", stage: 3, score: 4321 };
        Save.setName("Piloto Teste");
        Save.saveStory({ nextStage: 4, campaignScore: 9876, cleared: 3 });
        Save.saveSession(session);
        Save.setOptions({ showCoop: true });
        Save.pushBoard("story", { name: "Piloto Teste", score: 777, extra: "fase 3" });
        const d = Save.load();
        return JSON.stringify({
          story: d.story,
          board: d.storyBoard.map((e) => e.score),
          session: d.session,
          showCoop: d.options && d.options.showCoop,
          hasSession: Save.hasSession(),
        });
      })()`,
      sandbox
    );
    const d = JSON.parse(r);
    const problems = [];
    if (!d.story || d.story.nextStage !== 4 || d.story.campaignScore !== 9876 || d.story.cleared !== 3) problems.push("story");
    if (d.board.length !== 1 || d.board[0] !== 777) problems.push("storyBoard");
    if (!d.session || d.session.v !== 2 || d.session.stage !== 3 || d.session.score !== 4321 || !d.hasSession) problems.push("session");
    if (d.showCoop !== true) problems.push("options.showCoop");
    if (problems.length) fail("Save não preservou: " + problems.join(", "));
    else ok("Save preserva story, storyBoard, session e options.showCoop");
  } catch (err) {
    fail("T4 Save: " + (err.message || String(err)));
  }
}

// Saves históricos de 95b360f (v1) e 35b3f8f (v2), sempre em armazenamento isolado.
try {
  const [v1, v2, v3] = [1, 2, 3].map((v) => "space-survivor-save-v" + v);
  const legacy = JSON.stringify({ name: "Ana", story: { nextStage: 4 }, survivalBoard: [{ score: 921 }] });
  const recent = JSON.stringify({ ...storySaveFixture(), shipId: "dardo" });
  function loadFixture(storage, blocked) {
    const ctx = makeContext();
    const ls = ctx.localStorage;
    for (const [key, raw] of Object.entries(storage)) ls.setItem(key, raw);
    if (blocked) ls[blocked] = () => { throw new Error("Armazenamento bloqueado"); };
    const save = vm.runInContext(readText("js/save.js") + "\nSave", ctx);
    const data = save.load();
    assert.match(data.pilotId, /^[a-f0-9-]{36}$/);
    assert.equal(data.pilotId, save.getPilotId());
    return { save, data, ls };
  }
  const first = loadFixture({});
  assert.equal(JSON.parse(first.ls.getItem(v3)).pilotId, first.data.pilotId);
  const old = loadFixture({ [v1]: legacy, [v2]: "{" });
  assert.equal(old.ls.getItem(v1), legacy);
  const migrated = JSON.parse(old.ls.getItem(v3));
  assert.equal(migrated.name, "Ana");
  assert.equal(migrated.story.nextStage, 4);
  assert.equal(migrated.previousBoard[0].score, 921);
  assert.equal(migrated.survivalBoard.length, 0);
  old.save.pushBoard("survival", { score: 50 });
  assert.equal(old.save.load().survivalBoard[0].score, 50);
  assert.equal(old.save.load().previousBoard[0].score, 921);
  const exported = JSON.parse(old.save.exportHangar());
  assert.doesNotMatch(JSON.stringify(exported), /pilotId|survivalBoard|previousBoard|bestScore|Ana/);
  const target = loadFixture({});
  const targetId = target.data.pilotId;
  target.save.rewardFlight(2, 0, 4000, 0);
  Object.assign(exported, { pilotId: old.data.pilotId, name: "Injetado", survivalBoard: [{ score: 987 }] });
  exported.career.bestScore = 12345678;
  exported.career.credits = -3;
  assert.equal(target.save.restoreHangar(JSON.stringify(exported)), false);
  assert.equal(target.save.load().career.credits, 1);
  exported.career.credits = 3;
  assert.ok(target.save.restoreHangar(JSON.stringify(exported)));
  assert.equal(target.save.load().career.credits, 3);
  assert.equal(target.save.load().pilotId, targetId);
  assert.equal(target.save.load().name, "");
  assert.equal(target.save.load().career.bestScore, 4000);
  assert.equal(target.save.load().survivalBoard.length, 0);
  assert.ok(!target.save.restoreHangar("x".repeat(32769)));
  target.ls.setItem = () => { throw Error("Sem espaço"); };
  exported.career.credits = 8;
  assert.equal(target.save.restoreHangar(JSON.stringify(exported)), false);
  assert.equal(target.save.load().career.credits, 3);
  const newer = loadFixture({ [v1]: legacy, [v2]: recent });
  assert.equal(newer.ls.getItem(v2), recent);
  const reloaded = loadFixture({ [v3]: newer.ls.getItem(v3) }).data;
  assert.equal(reloaded.shipId, "dardo");
  assert.equal(reloaded.session.stageId, 3);
  assert.equal(reloaded.pilotId, storySaveFixture().pilotId);
  assert.equal(reloaded.options.showCoop, true);
  assert.equal(reloaded.storyBoard[0].score, 12345);
  const current = loadFixture({ [v2]: recent, [v3]: first.ls.getItem(v3) });
  assert.equal(current.ls.getItem(v3), first.ls.getItem(v3));
  assert.equal(current.data.pilotId, first.data.pilotId);
  for (const blocked of ["getItem", "setItem", null]) {
    const fallback = loadFixture({ [v3]: "{", [v2]: recent }, blocked);
    fallback.save.setName("Bia");
    assert.equal(fallback.save.isPersistent(), false);
    assert.equal(fallback.save.load().name, "Bia");
    if (blocked !== "getItem") assert.equal(fallback.ls.getItem(v3), "{");
  }
  const full = loadFixture({ [v2]: recent }, "setItem");
  assert.equal(full.save.isPersistent(), false);
  assert.equal(full.save.load().session.stageId, 3);
  assert.equal(full.ls.getItem(v2), recent);
  assert.equal(full.ls.getItem(v3), null);
  ok("Save: migra v1 e v2 preservando originais, prioriza v3, mantém UUID e funciona em memória se necessário");
} catch (err) {
  fail("Migração e persistência: " + err.message);
}

// T5: pools ignoram release duplo e obtain entrega objetos distintos
if (sandbox) {
  try {
    const r = vm.runInContext(
      `(() => {
        const out = {};
        const b1 = BulletPool.obtain(0, 0, 0, 1, true, "#fff", 1);
        BulletPool.release(b1);
        BulletPool.release(b1);
        const b2 = BulletPool.obtain(0, 0, 0, 1, true, "#fff", 1);
        const b3 = BulletPool.obtain(0, 0, 0, 1, true, "#fff", 1);
        out.bullet = b2 !== b3;
        const e1 = EnemyPool.obtain(10, 10, "chaser", 1);
        EnemyPool.release(e1);
        EnemyPool.release(e1);
        const e2 = EnemyPool.obtain(10, 10, "chaser", 1);
        const e3 = EnemyPool.obtain(10, 10, "chaser", 1);
        out.enemy = e2 !== e3;
        const p1 = ParticlePool.obtain(0, 0, "#fff", 1);
        ParticlePool.release(p1);
        ParticlePool.release(p1);
        const p2 = ParticlePool.obtain(0, 0, "#fff", 1);
        const p3 = ParticlePool.obtain(0, 0, "#fff", 1);
        out.particle = p2 !== p3;
        return JSON.stringify(out);
      })()`,
      sandbox
    );
    const d = JSON.parse(r);
    const bad = Object.keys(d).filter((k) => !d[k]);
    if (bad.length) fail("Pool devolveu o mesmo objeto duas vezes após release duplo: " + bad.join(", "));
    else ok("Pools (bullet, enemy, particle) ignoram release duplo e entregam objetos distintos");
  } catch (err) {
    fail("T5 pools: " + (err.message || String(err)));
  }
}

// T6: SurvivalMega cria titan/prisma/orbita em modo sobrevivência e pickType gira
if (sandbox) {
  try {
    const r = vm.runInContext(
      `(() => {
        const made = ["titan", "prisma", "orbita"].map((id) => {
          const b = SurvivalMega.createInstance(id, 400, -80, 0, 800, 600, 8);
          return { id, profileId: b.profileId, survivalMode: b.survivalMode === true };
        });
        const rot = [0, 1, 2, 3, 4, 5].map((i) => SurvivalMega.pickType(i));
        return JSON.stringify({ made, rot });
      })()`,
      sandbox
    );
    const d = JSON.parse(r);
    const badMode = d.made.filter((m) => !m.survivalMode || m.profileId !== m.id).map((m) => m.id);
    if (badMode.length) fail("SurvivalMega.createInstance sem survivalMode/perfil certo: " + badMode.join(", "));
    else ok("SurvivalMega.createInstance (titan, prisma, orbita) com survivalMode === true");
    // O rodízio deve pular projetos futuros sem repetir o Titan três vezes.
    const expected = ["titan", "prisma", "orbita", "titan", "prisma", "orbita"];
    if (d.rot.join(",") !== expected.join(",")) fail("pickType fora da rotação esperada: " + d.rot.join(","));
    else ok("SurvivalMega.pickType repete duas voltas completas de Titan, Prisma e Órbita");
  } catch (err) {
    fail("T6 SurvivalMega: " + (err.message || String(err)));
  }
}

/* ---------- Etapa 1: correções críticas ---------- */

/** Contexto novo (estado de módulo limpo) com AudioFx mudo, para simular lutas. */
function freshGameContext(extraFiles = []) {
  const ctx = makeContext();
  ctx.AudioFx = new Proxy({}, { get: () => () => {} });
  for (const f of [...VM_FILES, ...extraFiles]) vm.runInContext(readText(f), ctx, { filename: f });
  return ctx;
}

// T7 (A1): fase 3 do mega não pode virar softlock (núcleo imortal após a última janela)
try {
  const ctx = freshGameContext();
  const r = vm.runInContext(
    `(() => {
      const W = 1920, H = 1080, dt = 1 / 60;
      const hooks = { burst() {}, addScore() {}, onCoreDown() {} };
      const player = { x: W / 2, y: H * 0.8, vx: 0, vy: 0, hp: 100, r: 14 };
      SurvivalMega.startEncounter();
      const t = SurvivalMega.createInstance("titan", W / 2, H * 0.22, 0, W, H, 12);
      t.onFightStart();
      const killCores = () => {
        for (const s of t.subCores) {
          if (!s.alive) continue;
          s.hp = 1; s.hitIframes = 0;
          const p = t.getWeakSpotWorldPos(s);
          const b = new Bullet(p.x, p.y, 0, 0, true, "#fff", 10);
          b.px = p.x; b.py = p.y;
          t.handlePlayerBullet(b, hooks);
        }
      };
      const step = (sec) => {
        for (let i = 0; i < sec * 60; i++) {
          SurvivalMega.tickPhase(dt, t);
          t.updateFight(dt, W, H, player, [], null);
        }
      };
      for (let ph = 1; ph <= 3; ph++) { killCores(); step(SurvivalMega.VULN_SEC + 1.5); }
      step(10);
      const hpBefore = t.coreHp;
      const b = new Bullet(t.x, t.y + 10, 0, 0, true, "#fff", 10);
      b.px = b.x; b.py = b.y;
      t.handlePlayerBullet(b, hooks);
      const prisma = SurvivalMega.createInstance("prisma", W / 2, H * 0.3, 0, W, H, 12);
      prisma.shieldActive = false;
      return JSON.stringify({
        phase: SurvivalMega.getPhase(),
        coreOpen: SurvivalMega.coreOpen(t),
        hullBlocks: t.hullBlocksShot(),
        hpBefore, hpAfter: t.coreHp,
        prismaCoreOpen: SurvivalMega.coreOpen(prisma),
      });
    })()`,
    ctx
  );
  const d = JSON.parse(r);
  if (d.phase !== 3) fail("A1: simulação não chegou na fase 3 (fase " + d.phase + ")");
  else if (!d.coreOpen || d.hullBlocks || !(d.hpAfter < d.hpBefore) || !d.prismaCoreOpen)
    fail("A1: softlock na fase 3 — núcleo bloqueado após a última janela " + JSON.stringify(d));
  else ok("A1: após a última janela da fase 3 o núcleo segue aberto e toma dano (sem softlock)");
} catch (err) {
  fail("T7 A1: " + (err.message || String(err)));
}

// T8 (A5): bala que dá a volta na tela não pode acertar o que está no meio do caminho
try {
  const ctx = freshGameContext();
  const r = vm.runInContext(
    `(() => {
      const W = 1920, H = 1080, dt = 1 / 60, R = 34;
      const out = [];
      const cases = [
        { x: W - 3, y: 300, a: 0, tx: W / 2, ty: 300 },
        { x: 3, y: 500, a: Math.PI, tx: W / 2, ty: 500 },
        { x: 700, y: 3, a: -Math.PI / 2, tx: 700, ty: H / 2 },
      ];
      for (const c of cases) {
        const b = new Bullet(c.x, c.y, c.a, 640, true, "#fff", 10);
        let wrapped = false, ghost = false;
        for (let i = 0; i < 4; i++) {
          b.update(dt, W, H);
          if (Math.abs(b.x - c.x) > W / 2 || Math.abs(b.y - c.y) > H / 2) wrapped = true;
          if (circleHitsBullet(b, c.tx, c.ty, R)) ghost = true;
        }
        out.push({ wrapped, ghost });
      }
      const sweep = new Bullet(100, 300, 0, 640, true, "#fff", 10);
      sweep.update(dt, W, H);
      const realHit = circleHitsBullet(sweep, 105, 300, 1);
      return JSON.stringify({ out, realHit });
    })()`,
    ctx
  );
  const d = JSON.parse(r);
  const ghosts = d.out.filter((c) => c.ghost).length;
  if (d.out.some((c) => !c.wrapped)) fail("A5: cenário de teste não fez wrap " + JSON.stringify(d.out));
  else if (ghosts) fail("A5: acerto fantasma no wrap em " + ghosts + " de " + d.out.length + " casos");
  else if (!d.realHit) fail("A5: varredura normal (sem wrap) deixou de detectar acerto entre frames");
  else ok("A5: bala que faz wrap não gera acerto fantasma; varredura normal continua funcionando");
} catch (err) {
  fail("T8 A5: " + (err.message || String(err)));
}

// T9 (B1 + B2): kamikaze nasce do lado certo e sai de cena ao chegar no ponto travado
try {
  const ctx = freshGameContext();
  const r = vm.runInContext(
    `(() => {
      const W = 1920, H = 1080, dt = 1 / 60;
      const d = new BossDrone(W + 50, 500, "kamikaze", { x: 400, y: 600 });
      d.update(dt, W, H, null, null);
      const xAfterFirst = d.x;
      let spentAt = -1;
      for (let i = 1; i < 60 * 12; i++) {
        d.update(dt, W, H, null, null);
        if (d.spent) { spentAt = i * dt; break; }
      }
      const stuck = new BossDrone(100, 100, "kamikaze", { x: NaN, y: NaN });
      for (let i = 0; i < 60 * 12 && !stuck.spent; i++) stuck.update(dt, W, H, null, null);
      return JSON.stringify({ xAfterFirst, spentAt, x: d.x, y: d.y, stuckSpent: stuck.spent });
    })()`,
    ctx
  );
  const d = JSON.parse(r);
  const problems = [];
  if (!(d.xAfterFirst > 1920)) problems.push("B2: kamikaze teletransportado no spawn (x no 1º frame = " + d.xAfterFirst + ")");
  if (d.spentAt < 0) problems.push("B1: kamikaze nunca é removido (fica no ponto travado)");
  else if (Math.hypot(d.x - 400, d.y - 600) > 1) problems.push("B1: kamikaze removido longe do alvo");
  if (!d.stuckSpent) problems.push("B1: kamikaze sem alvo válido não expira");
  if (problems.length) problems.forEach((m) => fail(m));
  else ok("B1/B2: kamikaze entra pela direita e detona ao chegar (" + d.spentAt.toFixed(2) + " s)");
} catch (err) {
  fail("T9 B1/B2: " + (err.message || String(err)));
}

// T10 (D9): Shift/Alt/Ctrl+F8 só funcionam no modo DEV, nunca em partida ranqueada
try {
  const ctx = makeContext();
  const handlers = {};
  ctx.navigator = {};
  ctx.window = {
    addEventListener: (type, fn) => {
      (handlers[type] = handlers[type] || []).push(fn);
    },
  };
  vm.runInContext(readText("js/input.js"), ctx, { filename: "js/input.js" });
  const Input = vm.runInContext("Input", ctx);
  Input.attach({ addEventListener() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1, height: 1 }) });
  const key = (type, code) => (handlers[type] || []).forEach((fn) => fn({ code, preventDefault() {} }));
  const combo = (mod) => {
    key("keydown", mod);
    key("keydown", "F8");
    const snap = Input.snapshot();
    key("keyup", "F8");
    key("keyup", mod);
    Input.snapshot();
    return { boss: snap.debugMegaBoss, prisma: snap.debugMegaPrisma, orbita: snap.debugMegaOrbita };
  };
  const run = () => [combo("ShiftLeft").boss, combo("AltLeft").prisma, combo("ControlLeft").orbita];
  const ranked = run();
  if (typeof Input.setDebugGate === "function") Input.setDebugGate(() => true);
  const dev = run();
  // Lado do jogo, comportamental: roda debugKeysAllowed + handleDebugMegaKeys reais de js/game.js em cada modo.
  const gameSide = gameFnSource("debugKeysAllowed") + gameFnSource("handleDebugMegaKeys");
  const pressAll = (mode, unlocked) => {
    const gctx = freshGameContext();
    Object.assign(gctx, { calls: [] });
    vm.runInContext(
      `(() => {
        const likeDevLab = () => ${JSON.stringify(mode)} === "devlab";
        const devLabUnlocked = () => ${unlocked};
        const megaEncounterActive = () => false;
        const announceSurvivalMega = (t) => calls.push(t);
        ${gameSide}
        handleDebugMegaKeys({ debugMegaOrbita: true });
        handleDebugMegaKeys({ debugMegaPrisma: true });
        handleDebugMegaKeys({ debugMegaBoss: true });
        calls.push("gate=" + debugKeysAllowed());
      })()`,
      gctx
    );
    return gctx.calls.join(",");
  };
  const modes = {
    survival: pressAll("survival", true),
    story: pressAll("story", true),
    link: pressAll("link", true),
    devlabTrancado: pressAll("devlab", false),
    devlab: pressAll("devlab", true),
  };
  // Guarda de texto (não comportamental): o init entrega ao Input o mesmo predicado testado acima.
  const gateWired = /Input\.setDebugGate\(debugKeysAllowed\)/.test(readText("js/game.js"));
  const problems = [];
  if (ranked.some(Boolean)) problems.push("atalhos F8 ativos fora do modo DEV " + JSON.stringify(ranked));
  if (!dev.every(Boolean)) problems.push("atalhos F8 não funcionam no modo DEV " + JSON.stringify(dev));
  for (const k of ["survival", "story", "link", "devlabTrancado"])
    if (modes[k] !== "gate=false") problems.push("game.js obedece atalhos de debug em " + k + ": " + modes[k]);
  if (modes.devlab !== "orbita,prisma,titan,gate=true") problems.push("atalhos não funcionam no DEV desbloqueado: " + modes.devlab);
  if (!gateWired) problems.push("init não liga Input.setDebugGate(debugKeysAllowed)");
  if (problems.length) problems.forEach((m) => fail("D9: " + m));
  else ok("D9: Shift/Alt/Ctrl+F8 só disparam no modo DEV (ranqueado ignora)");
} catch (err) {
  fail("T10 D9: " + (err.message || String(err)));
}

// T11 (D8): contador de megas derrotados (rodízio e escala) zera ao iniciar uma partida
try {
  const ctx = freshGameContext();
  const r = vm.runInContext(
    `(() => {
      SurvivalMega.startEncounter();
      SurvivalMega.onVictory();
      SurvivalMega.onVictory();
      const before = SurvivalMega.defeatedCount();
      const hasReset = typeof SurvivalMega.resetRun === "function";
      if (hasReset) SurvivalMega.resetRun();
      return JSON.stringify({
        before,
        hasReset,
        after: SurvivalMega.defeatedCount(),
        phase: SurvivalMega.getPhase(),
        vuln: SurvivalMega.getVulnerableLeft(),
        nextType: SurvivalMega.pickType(SurvivalMega.defeatedCount()),
      });
    })()`,
    ctx
  );
  const d = JSON.parse(r);
  // Comportamental: roda o resetArena real de js/game.js depois de 2 vitórias e confere o SurvivalMega.
  const actx = freshGameContext();
  const a = JSON.parse(
    vm.runInContext(
      `(() => {
        const w = 1280, h = 720, selectedShipId = "lanca", mode = "survival";
        const likeDevLab = () => false;
        const linkHost = () => false;
        const drainBullets = () => {};
        const drainEnemies = () => {};
        const els = { flash: { style: { opacity: "1" } } };
        let flashTimer = 42, canceled;
        const clearTimeout = id => { canceled = id; };
        ${gameFnSource("clearFlash")}
        let player, bullets = [], heartShots, emillyWasOn, rocks, enemies = [], bosses, particles, powers, combo, comboTime,
          comboSinceHit, hitStopLeft, stageScore, wave, elapsed, spawnRock, spawnEnemy, spawnHeal, shake, bossPhase, stageDone,
          surgeTimer, diffTier, survJitter, survJitterSec, megaBoss, bossDrones, bossDroneTimer, bossState, bossIntroTimer,
          bossWarnTimer, comboGraceLeft, comboWasLocked, survivalMegaTypeId, spawningEnabled;
        ${gameFnSource("resetArena")}
        SurvivalMega.startEncounter();
        SurvivalMega.onVictory();
        SurvivalMega.onVictory();
        const before = SurvivalMega.defeatedCount();
        resetArena();
        if (canceled !== 42 || els.flash.style.opacity !== "0") throw Error("aviso da partida anterior sobreviveu ao reset");
        return JSON.stringify({ before, after: SurvivalMega.defeatedCount(), next: SurvivalMega.pickType(SurvivalMega.defeatedCount()) });
      })()`,
      actx
    )
  );
  const wired = a.before === 2 && a.after === 0 && a.next === "titan";
  const problems = [];
  if (d.before !== 2) problems.push("simulação esperava 2 vitórias, veio " + d.before);
  if (!d.hasReset || d.after !== 0 || d.phase !== 1 || d.vuln !== 0 || d.nextType !== "titan")
    problems.push("SurvivalMega não zera o contador/estado ao iniciar run " + JSON.stringify(d));
  if (!wired) problems.push("resetArena() (início de toda partida) não zera o SurvivalMega " + JSON.stringify(a));
  if (problems.length) problems.forEach((m) => fail("D8: " + m));
  else ok("D8: defeatedCount e estado de fase zeram no início de cada partida");
} catch (err) {
  fail("T11 D8: " + (err.message || String(err)));
}

// T12: onda de mega com boss clássico vivo não pode pular o mega (roda o maybeSpawnSurvivalBoss real)
try {
  const game = readText("js/game.js");
  const m = game.match(/  function maybeSpawnSurvivalBoss\(\) \{[\s\S]*?\n  \}\n/);
  if (!m) throw new Error("Não achei maybeSpawnSurvivalBoss em js/game.js");
  const runWave = (waveNum, classicAlive) => {
    const ctx = freshGameContext();
    Object.assign(ctx, {
      wave: waveNum,
      lastBossWave: 0,
      bosses: classicAlive ? [{ kind: "mini_hunter" }] : [],
      calls: [],
    });
    vm.runInContext(
      `(() => {
        const likeDevLab = () => false;
        const likeSurvival = () => true;
        const megaEncounterActive = () => false;
        const announceSurvivalMega = () => { calls.push("mega"); bosses.length = 0; };
        const spawnBoss = (kind) => { calls.push("classic:" + kind); };
        ${m[0]}
        maybeSpawnSurvivalBoss();
      })()`,
      ctx
    );
    return { calls: [...ctx.calls], lastBossWave: ctx.lastBossWave };
  };
  const megaWave = vm.runInContext(
    "Math.ceil(SurvivalMega.MIN_WAVE / SurvivalMega.WAVE_INTERVAL) * SurvivalMega.WAVE_INTERVAL",
    freshGameContext()
  );
  const withClassic = runWave(megaWave, true);
  const alone = runWave(megaWave, false);
  const classicStillBlocks = runWave(16, true);
  const problems = [];
  if (withClassic.calls.join() !== "mega" || withClassic.lastBossWave !== megaWave)
    problems.push("onda " + megaWave + " com clássico vivo não anunciou o mega " + JSON.stringify(withClassic));
  if (alone.calls.join() !== "mega") problems.push("onda " + megaWave + " sem clássico não anunciou o mega");
  if (classicStillBlocks.calls.length) problems.push("clássico vivo deveria impedir novo clássico na onda 16");
  if (problems.length) problems.forEach((p) => fail("Mega x clássico: " + p));
  else ok("Onda de mega anuncia o mega mesmo com boss clássico vivo; clássico não empilha");
} catch (err) {
  fail("T12 mega x clássico: " + (err.message || String(err)));
}

/** Extrai o texto de uma função interna de js/game.js para rodar com stubs no vm (comportamento real). */
function gameFnSource(name) {
  const game = readText("js/game.js");
  const m = game.match(new RegExp("  function " + name + "\\([^)]*\\) \\{[\\s\\S]*?\\n  \\}\\n"));
  if (!m) throw new Error("Não achei a função " + name + " em js/game.js");
  return m[0];
}

/** Canvas falso que registra cada arco com o centro absoluto (segue translate/save/restore). */
const RECORDING_CTX_SRC = `function recordingCtx() {
  const arcs = [];
  let tx = 0, ty = 0;
  const stack = [];
  const ctx = new Proxy({
    arcs,
    save() { stack.push([tx, ty]); },
    restore() { const s = stack.pop(); if (s) { tx = s[0]; ty = s[1]; } },
    translate(x, y) { tx += x; ty += y; },
    setTransform() { tx = 0; ty = 0; },
    arc(x, y, r) { arcs.push({ x: x + tx, y: y + ty, r, alpha: this.globalAlpha, lw: this.lineWidth }); },
  }, {
    get: (o, k) => (k in o ? o[k] : () => {}),
    set: (o, k, v) => { o[k] = v; return true; },
  });
  ctx.globalAlpha = 1;
  ctx.lineWidth = 1;
  return ctx;
}`;

// T14 (B-1 + revalidação): kamikaze marca o alvo desde o spawn, avisa ~0,7 s, explode em área pelo strike/hurt
// normal e desenha um anel de choque que chega ao raio real de dano.
try {
  const strikeSrc = gameFnSource("strike");
  const resolveSrc = gameFnSource("resolveSpentDrones");
  const scenario = (offset, prep) => {
    const ctx = freshGameContext();
    Object.assign(ctx, { combo: 0, comboTime: 0, shake: 0, remote: null, bursts: [], blastRings: [] });
    const r = vm.runInContext(
      `(() => {
        ${RECORDING_CTX_SRC}
        const W = 1920, H = 1080, dt = 1 / 60;
        const linkHost = () => false;
        const rumble = () => {};
        const comboTimerMax = () => 3;
        const burst = (x, y, color) => { bursts.push(color); };
        ${strikeSrc}
        ${resolveSrc}
        const LX = 600, LY = 500;
        player = new Player(LX + ${offset}, LY, "lanca");
        ${prep}
        const hp0 = player.hp, shield0 = player.shield;
        bossDrones = [new BossDrone(LX + 300, LY, "kamikaze", { x: LX, y: LY })];
        const dr = bossDrones[0];
        dr.update(dt, W, H, player, null);
        const c0 = recordingCtx();
        dr.draw(c0);
        const markerAtSpawn = c0.arcs.some((a) => Math.hypot(a.x - LX, a.y - LY) < 0.5 && a.r > 0 && a.r < 30);
        let arrivedAt = -1, goneAt = -1, hpAtArrival = -1, armedDrawn = false;
        for (let i = 2; i <= 60 * 12 && goneAt < 0; i++) {
          bossDrones.forEach((d) => d.update(dt, W, H, player, null));
          if (arrivedAt < 0 && dr.x === LX && dr.y === LY) { arrivedAt = i * dt; hpAtArrival = player.hp; }
          resolveSpentDrones();
          if (arrivedAt >= 0 && bossDrones.length && dr.armLeft > 0) armedDrawn = true;
          if (!bossDrones.length) goneAt = i * dt;
        }
        const ring = blastRings[0];
        let ringMaxR = 0, ringFrames = 0, ringAlphaAtMax = 0;
        if (ring && typeof ring.update === "function") {
          for (let i = 0; i < 120 && !ring.done; i++) {
            const c1 = recordingCtx();
            ring.draw(c1);
            for (const a of c1.arcs) {
              if (Math.hypot(a.x - LX, a.y - LY) > 0.5) continue;
              if (a.r > ringMaxR + 1e-9) { ringMaxR = a.r; ringAlphaAtMax = a.alpha; }
              else if (Math.abs(a.r - ringMaxR) <= 1e-9) ringAlphaAtMax = Math.max(ringAlphaAtMax, a.alpha);
            }
            ring.update(dt);
            ringFrames++;
          }
        }
        const perks = shipPerks("lanca");
        const expected = (typeof KAMIKAZE_BLAST_DMG !== "undefined" ? KAMIKAZE_BLAST_DMG : -1) * (perks.hullDmgMul || 1) * (perks.incomingDmgMul || 1);
        return JSON.stringify({ hp0, hp: player.hp, shield0, shield: player.shield, arrivedAt, goneAt, hpAtArrival, armedDrawn,
          expected, R: typeof KAMIKAZE_BLAST_R !== "undefined" ? KAMIKAZE_BLAST_R : null, r: player.r, bursts,
          markerAtSpawn, rings: blastRings.length, ringMaxR, ringFrames, ringAlphaAtMax, ringDone: !!(ring && ring.done) });
      })()`,
      ctx
    );
    return JSON.parse(r);
  };
  const inside = scenario(40, "");
  const outside = scenario(56 + 14 + 10 + 20, "");
  const iframes = scenario(40, "player.iframes = 30;");
  const shielded = scenario(40, "player.shield = 5;");
  const problems = [];
  if (!inside.markerAtSpawn) problems.push("ponto de detonação não é marcado desde o spawn");
  if (inside.arrivedAt < 0 || inside.goneAt < 0) problems.push("kamikaze não chegou/saiu de cena " + JSON.stringify(inside));
  else {
    const tele = inside.goneAt - inside.arrivedAt;
    if (!inside.armedDrawn || tele < 0.65 || tele > 0.85) problems.push("aviso deveria durar ~0,7 s, durou " + tele.toFixed(2) + " s");
    if (inside.hpAtArrival !== inside.hp0) problems.push("dano antes do fim do aviso");
  }
  if (!(inside.R >= 50 && inside.R <= 60)) problems.push("raio fora de 50–60 px: " + inside.R);
  if (!(Math.abs(inside.hp0 - inside.hp - inside.expected) <= 1e-6))
    problems.push("jogador dentro do raio deveria perder " + inside.expected + " HP, perdeu " + (inside.hp0 - inside.hp));
  if (outside.hp !== outside.hp0) problems.push("jogador fora do raio perdeu HP (" + (outside.hp0 - outside.hp) + ")");
  if (iframes.hp !== iframes.hp0) problems.push("dano em área ignorou i-frames");
  if (shielded.hp !== shielded.hp0 || !(shielded.shield < shielded.shield0)) problems.push("escudo não absorveu a detonação como no dano normal");
  if (inside.rings !== 1 || Math.abs(inside.ringMaxR - inside.R) > 0.5 || !(inside.ringAlphaAtMax >= 0.6) || !inside.ringDone)
    problems.push(
      "explosão não mostra o raio real (anel de choque até " + inside.R + " px, legível, que some) " +
        JSON.stringify({ rings: inside.rings, maxR: inside.ringMaxR, alpha: inside.ringAlphaAtMax, frames: inside.ringFrames })
    );
  if (problems.length) problems.forEach((m) => fail("Kamikaze: " + m));
  else
    ok(
      "Kamikaze: alvo marcado desde o spawn, aviso de " + (inside.goneAt - inside.arrivedAt).toFixed(2) + " s, explosão em raio " +
        inside.R + " px com anel de choque até " + inside.ringMaxR + " px (" + inside.expected + " HP dentro, 0 fora; respeita i-frames e escudo)"
    );
} catch (err) {
  fail("T14 kamikaze em área: " + (err.message || String(err)));
}

// T16 (revalidação item 3): encostar no kamikaze durante o aviso detona a explosão em área (roda o GameCollide.run real);
// fora do aviso o contato usa o mesmo dano da explosão (KAMIKAZE_BLAST_DMG) e some.
try {
  const strikeSrc = gameFnSource("strike");
  const resolveSrc = gameFnSource("resolveSpentDrones");
  const touch = (arming) => {
    const ctx = freshGameContext();
    Object.assign(ctx, { combo: 0, comboTime: 0, shake: 0, remote: null, blastRings: [] });
    vm.runInContext(readText("js/game/game-collide.js"), ctx, { filename: "js/game/game-collide.js" });
    const r = vm.runInContext(
      `(() => {
        const W = 1280, H = 720, dt = 1 / 60;
        const linkHost = () => false;
        const rumble = () => {};
        const comboTimerMax = () => 3;
        const burst = () => {};
        ${strikeSrc}
        ${resolveSrc}
        player = new Player(600, 400, "lanca");
        bossDrones = [];
        const dr = new BossDrone(${arming ? 600 + 2 : 900}, 400, "kamikaze", { x: ${arming ? 600 + 2 : 300}, y: 400 });
        if (${arming}) dr.update(dt, W, H, player, null); // chega ao ponto e entra no aviso
        dr.x = 610; dr.y = 400; // encostado no casco
        bossDrones.push(dr);
        const armingBefore = dr.armLeft >= 0 && !dr.spent;
        const base = {
          getBullets: () => [], getRocks: () => [], getEnemies: () => [], getBosses: () => [], getPowers: () => [],
          getPlayer: () => player, getRemote: () => null, getMegaBoss: () => null, getBossState: () => "FIGHT",
          getBossDrones: () => bossDrones, getMode: () => "survival", getStageId: () => 1, getBossPhase: () => false,
          caps: () => ({ rockMax: 10 }), linkHost, strike, burst, resolveSpentDrones,
        };
        GameBridge = { k: new Proxy(base, { get: (o, k) => (k in o ? o[k] : () => {}) }) };
        const hp0 = player.hp;
        GameCollide.run();
        const perks = shipPerks("lanca");
        const mul = (perks.hullDmgMul || 1) * (perks.incomingDmgMul || 1);
        return JSON.stringify({ armingBefore, lost: hp0 - player.hp, left: bossDrones.length, rings: blastRings.length,
          blast: (typeof KAMIKAZE_BLAST_DMG !== "undefined" ? KAMIKAZE_BLAST_DMG : -1) * mul, contact: (typeof KAMIKAZE_BLAST_DMG !== "undefined" ? KAMIKAZE_BLAST_DMG : -1) * mul });
      })()`,
      ctx
    );
    return JSON.parse(r);
  };
  const armed = touch(true);
  const flying = touch(false);
  const problems = [];
  if (!armed.armingBefore) problems.push("cenário inválido: kamikaze não estava em aviso");
  if (armed.lost !== armed.blast || armed.left !== 0 || armed.rings !== 1)
    problems.push("contato durante o aviso deveria detonar a explosão em área (" + armed.blast + " HP + anel) " + JSON.stringify(armed));
  if (flying.armingBefore || flying.lost !== flying.contact || flying.left !== 0 || flying.rings !== 0)
    problems.push("contato em voo mudou (esperado " + flying.contact + " e sumir, sem explosão) " + JSON.stringify(flying));
  if (problems.length) problems.forEach((m) => fail("Kamikaze contato: " + m));
  else ok("Kamikaze contato: durante o aviso detona a explosão em área (" + armed.lost + " HP); em voo segue " + flying.lost + " e some");
} catch (err) {
  fail("T16 kamikaze contato: " + (err.message || String(err)));
}

// T15 (P3/B-3): mega que chega com boss clássico vivo tira o clássico sem pontos, com burst de saída e sem sobra de estado
try {
  const announceSrc = gameFnSource("announceSurvivalMega");
  const ctx = freshGameContext();
  const r = vm.runInContext(
    `(() => {
      const log = { bursts: [], addScore: 0, timers: 0, audio: [] };
      const classList = () => { const set = new Set(); return { add: (c) => set.add(c), remove: (c) => set.delete(c), contains: (c) => set.has(c) }; };
      const els = { flash: { style: {} }, bossHud: { classList: classList() }, bossHudMega: { classList: classList() } };
      const likeSurvival = () => true;
      const megaEncounterActive = () => false;
      const drainEnemies = () => {};
      const comboTimerMax = () => 3;
      const rumble = () => {};
      const setTimeout = () => { log.timers++; };
      const clearTimeout = () => {};
      let flashTimer;
      ${gameFnSource("clearFlash")}
      ${gameFnSource("showFlash")}
      const addScore = () => { log.addScore++; };
      const burst = (x, y, color) => { log.bursts.push({ x, y, color }); };
      AudioFx = new Proxy({}, { get: (_, k) => () => { log.audio.push(String(k)); } });
      let rocks = [], enemies = [], spawningEnabled = true, megaBoss = null, bossState = "INACTIVE", bossWarnTimer = 0;
      let comboGraceLeft = 0, combo = 0, comboTime = 0, survivalMegaTypeId = "titan", bossPhase = false, score = 4321;
      const classic = new Boss(300, 200, "cruiser");
      els.bossHud.classList.remove("hidden");
      let bosses = [classic];
      let blastRings = [];
      let bullets = [new Bullet(320, 220, 0, 200, false, "#f00", 16), new Bullet(500, 300, 0, 600, true, "#0ff", 10), new Bullet(700, 300, 1, 200, false, "#f00", 16)];
      ${gameFnSource("cutBullet")}
      ${announceSrc}
      announceSurvivalMega();
      const atBoss = log.bursts.filter((b) => b.x === classic.x && b.y === classic.y);
      return JSON.stringify({
        bosses: bosses.length,
        score,
        addScore: log.addScore,
        burstsAtBoss: atBoss.length,
        bossHudHidden: els.bossHud.classList.contains("hidden"),
        bossPhase,
        bossState,
        timers: log.timers,
        bossSound: log.audio.filter((a) => a === "boss").length,
        enemyBullets: bullets.filter((b) => !b.fromPlayer).length,
        playerBullets: bullets.filter((b) => b.fromPlayer).length,
        exitRing: blastRings.some((r) => r.x === classic.x && r.y === classic.y && r.maxR >= classic.r),
      });
    })()`,
    ctx
  );
  const d = JSON.parse(r);
  const problems = [];
  if (d.bosses !== 0) problems.push("boss clássico continua em bosses[] (" + d.bosses + ")");
  if (d.score !== 4321 || d.addScore) problems.push("clássico removido deu pontos");
  if (!d.burstsAtBoss) problems.push("clássico some sem burst de saída na posição dele");
  if (!d.bossHudHidden) problems.push("HUD do boss clássico continua visível");
  if (d.bossPhase) problems.push("flag bossPhase ficou ligada");
  if (d.bossState !== "WARN") problems.push("mega não entrou em WARN (" + d.bossState + ")");
  if (d.timers > 1 || d.bossSound) problems.push("timers/sons extras ligados ao clássico " + JSON.stringify(d));
  if (d.enemyBullets !== 0 || d.playerBullets !== 1)
    problems.push("balas inimigas (inclusive as do clássico) deveriam ser neutralizadas no anúncio, e as do jogador mantidas " + JSON.stringify(d));
  if (!d.exitRing) problems.push("saída do clássico sem anel de warp-out do tamanho dele");
  if (problems.length) problems.forEach((m) => fail("Mega remove clássico: " + m));
  else ok("Mega remove o boss clássico sem pontos, com burst + anel de saída e sem sobra (bosses[], HUD, bossPhase, timers, sons, balas inimigas)");
} catch (err) {
  fail("T15 mega remove clássico: " + (err.message || String(err)));
}

/* ---------- Etapa 2: só Sobrevivência (+ DEV Lab) ---------- */

/** Carrega js/features.js num contexto próprio, opcionalmente trocando as flags (para testar o desligamento). */
function featuresContext(flags) {
  const ctx = makeContext();
  let src = readText("js/features.js");
  if (flags) src = src.replace(/value: Object\.freeze\(\{[^}]*\}\)/, "value: Object.freeze(" + JSON.stringify(flags) + ")");
  vm.runInContext(src, ctx, { filename: "js/features.js" });
  return ctx;
}

// E2-T1: js/features.js existe, carrega antes de save.js (e de todos os scripts) e expõe as flags story/online
try {
  const problems = [];
  if (!existsSync(join(root, "js", "features.js"))) throw new Error("js/features.js não existe");
  const srcs = [...indexHtml.matchAll(/<script\s+[^>]*src="([^"]+)"/g)].map((x) => stripQuery(x[1]));
  const iF = srcs.indexOf("js/features.js");
  const iS = srcs.indexOf("js/save.js");
  if (iF < 0) problems.push("features.js fora do index.html");
  else if (iF !== 0 || !(iF < iS)) problems.push("features.js precisa ser o primeiro script (antes de save.js)");
  if (!swFiles(swSrc).includes("js/features.js")) problems.push("features.js fora do precache do sw.js");
  const ctx = featuresContext();
  const d = JSON.parse(
    vm.runInContext(
      `JSON.stringify({ keys: Object.keys(window.__FEATURES__).sort(), frozen: Object.isFrozen(window.__FEATURES__),
        types: [typeof Features.on("story"), typeof Features.on("online")], unknown: Features.on("nada") })`,
      ctx
    )
  );
  if (d.keys.join() !== "online,story") problems.push("chaves das flags: " + d.keys.join());
  if (!d.frozen) problems.push("window.__FEATURES__ não está congelado");
  if (d.types.some((t) => t !== "boolean") || d.unknown !== false) problems.push("Features.on não devolve boolean");
  if (problems.length) problems.forEach((m) => fail("E2-T1 features.js: " + m));
  else ok("E2-T1: js/features.js é o primeiro script, está no precache e expõe as flags story/online");
} catch (err) {
  fail("E2-T1 features.js: " + (err.message || String(err)));
}

/**
 * Boot do jogo inteiro no vm com um DOM falso (sem browser e sem rede).
 * - dropIds: ids que "não existem" no DOM (getElementById devolve null);
 * - skipScripts: scripts do index.html que não são carregados;
 * - prunedByFeatures: Features.prune devolve os elementos [data-feature] do index.html para os modos desligados.
 * Elementos guardam listeners: click(id) dispara o "click" registrado no bind().
 * Rede bloqueada: fetch nunca resolve (só registra a URL) e WebSocket conta e lança.
 */
function bootGame({ skipScripts = [], dropIds = [], storage = {}, fetchImpl = null } = {}) {
  const log = { ws: 0, intervals: [], fetches: [], posts: [], alerts: [], pruned: [] };
  const drop = new Set(dropIds);
  const htmlIds = new Set([...indexHtml.matchAll(/\bid="([^"]+)"/g)].map((x) => x[1]));
  const featureNodes = featureElements(indexHtml);
  const elements = new Map();
  let rafCb = null;
  let frameTime = 0;
  const listeners = {};
  const stub = (name) => {
    const store = {};
    const listeners = {};
    const classes = new Set();
    return new Proxy(function () {}, {
      get(t, k) {
        if (k === Symbol.toPrimitive || k === "valueOf") return () => 0;
        if (k === "toString") return () => "";
        if (k === "then") return undefined;
        if (k in store) return store[k];
        if (k === "classList")
          return (store.classList = {
            add: (...c) => c.forEach((x) => classes.add(x)),
            remove: (...c) => c.forEach((x) => classes.delete(x)),
            toggle: (c, f) => {
              const on = f === undefined ? !classes.has(c) : !!f;
              if (on) classes.add(c);
              else classes.delete(c);
              return on;
            },
            contains: (c) => classes.has(c),
          });
        if (k === "dataset") return (store.dataset = {});
        if (k === "style") return (store.style = { setProperty() {}, removeProperty() {}, getPropertyValue: () => "" });
        if (k === "addEventListener") return (ev, fn) => (listeners[ev] = listeners[ev] || []).push(fn);
        if (k === "removeEventListener") return () => {};
        if (k === "click") return () => (listeners.click || []).forEach((fn) => fn({ target: { closest: () => null } }));
        if (k === "__fire") return (ev, evt) => (listeners[ev] || []).forEach((fn) => fn(evt));
        if (k === "value" || k === "textContent" || k === "innerHTML") return "";
        if (k === "checked" || k === "disabled") return false;
        if (k === "length") return 0;
        if (k === "id") return name;
        return stub(name + "." + String(k));
      },
      set(t, k, v) {
        store[k] = v;
        return true;
      },
      apply() {
        return stub(name + "()");
      },
    });
  };
  const document = {
    getElementById: (id) => {
      if (drop.has(id) || !htmlIds.has(id)) return null;
      if (!elements.has(id)) elements.set(id, stub("#" + id));
      return elements.get(id);
    },
    querySelectorAll: (sel) => {
      const m = [...String(sel).matchAll(/\[data-feature="([^"]+)"\]/g)].map((x) => x[1]);
      if (!m.length) return [];
      return featureNodes
        .filter((n) => m.includes(n.feature))
        .map((n) => ({
          remove() {
            log.pruned.push(n.feature + ":" + n.tag + (n.id ? "#" + n.id : ""));
            n.ids.forEach((id) => drop.add(id));
          },
        }));
    },
    querySelector: () => null,
    createElement: (t) => stub("<" + t + ">"),
    addEventListener() {},
    removeEventListener() {},
    body: stub("body"),
    head: stub("head"),
    documentElement: stub("html"),
    activeElement: null,
    hidden: false,
    fullscreenElement: null,
  };
  const ls = new Map(Object.entries(storage));
  const ctx = {
    console,
    crypto: globalThis.crypto,
    TextEncoder,
    URL,
    URLSearchParams,
    document,
    navigator: { userAgent: "node", getGamepads: () => [], maxTouchPoints: 0, platform: "Linux", vibrate() {} },
    location: { href: "https://example.test/", search: "", hash: "", pathname: "/", origin: "https://example.test", hostname: "example.test" },
    history: { replaceState() {} },
    localStorage: {
      getItem: (k) => (ls.has(k) ? ls.get(k) : null),
      setItem: (k, v) => ls.set(k, String(v)),
      removeItem: (k) => ls.delete(k),
      clear: () => ls.clear(),
    },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }),
    requestAnimationFrame: (cb) => {
      rafCb = cb;
      return 1;
    },
    cancelAnimationFrame() {},
    setTimeout: () => 0,
    clearTimeout() {},
    setInterval: (fn, ms) => {
      log.intervals.push(ms);
      return log.intervals.length;
    },
    clearInterval() {},
    fetch: (url, opts) => {
      log.fetches.push(String(url));
      if (opts && opts.body) log.posts.push({ url: String(url), body: String(opts.body) });
      return fetchImpl ? fetchImpl(String(url), opts) : new Promise(() => {});
    },
    WebSocket: function () {
      log.ws += 1;
      throw new Error("WebSocket bloqueado no teste");
    },
    alert: (m) => log.alerts.push(String(m)),
    confirm: () => true,
    performance: { now: () => frameTime },
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
    innerWidth: 1280,
    innerHeight: 720,
    devicePixelRatio: 1,
    addEventListener: (type, fn) => (listeners[type] ??= []).push(fn),
    removeEventListener() {},
    screen: { orientation: null },
  };
  vm.createContext(ctx);
  vm.runInContext("globalThis.window = globalThis; globalThis.self = globalThis;", ctx);
  const scripts = [...indexHtml.matchAll(/<script\s+[^>]*src="([^"]+)"/g)].map((x) => stripQuery(x[1])).filter((f) => !skipScripts.includes(f));
  for (const f of scripts) vm.runInContext(readText(f), ctx, { filename: f });
  vm.runInContext("window.SpaceSurvivor.start()", ctx);
  const api = {
    ctx,
    log,
    scripts,
    click: (id) => {
      const el = document.getElementById(id);
      if (!el) throw new Error("#" + id + " não existe no DOM");
      el.click();
    },
    fire: (id, ev, evt) => {
      const el = document.getElementById(id);
      if (!el) throw new Error("#" + id + " não existe no DOM");
      el.__fire(ev, evt);
    },
    key: (code, down) => {
      for (const fn of listeners[down ? "keydown" : "keyup"] || []) fn({ code, preventDefault() {} });
    },
    frames: (n, fps = 60) => {
      for (let i = 0; i < n; i++) {
        frameTime += 1000 / fps;
        if (rafCb) rafCb(frameTime);
      }
    },
    k: (expr) => vm.runInContext("(() => { const k = GameBridge.k; return " + expr + "; })()", ctx),
    has: (id) => !!document.getElementById(id),
  };
  return api;
}

/** Elementos do index.html com data-feature: { feature, tag, id, ids[] } (ids = o próprio e os descendentes). */
function featureElements(html) {
  const VOID = new Set(["input", "br", "img", "meta", "link", "hr", "source", "polygon", "path", "circle", "rect", "line"]);
  const out = [];
  const stack = [];
  for (const m of html.matchAll(/<(\/?)([a-zA-Z][a-zA-Z0-9-]*)([^>]*?)(\/?)>/g)) {
    const [, close, tagRaw, attrs, selfClose] = m;
    const tag = tagRaw.toLowerCase();
    if (tag === "script" || tag === "style") continue;
    if (close) {
      const i = stack.map((s) => s.tag).lastIndexOf(tag);
      if (i >= 0) stack.length = i;
      continue;
    }
    const id = (attrs.match(/\bid="([^"]+)"/) || [])[1] || "";
    const feature = (attrs.match(/\bdata-feature="([^"]+)"/) || [])[1] || "";
    const node = { tag, id, feature, ids: id ? [id] : [] };
    stack.forEach((s) => {
      if (s.node.feature && id) s.node.ids.push(id);
    });
    if (feature) out.push(node);
    if (!VOID.has(tag) && !selfClose) stack.push({ tag, node });
  }
  return out;
}

const MODE_SCRIPTS = ["js/story.js", "js/net.js", "js/game/game-link.js"];
const MODE_IDS = [
  "btn-continue", "btn-story", "btn-link", "btn-link-label",
  "view-link", "link-room", "link-status", "btn-link-host", "link-code", "btn-link-join", "btn-link-back",
  "view-link-lobby", "link-lobby-code", "link-lobby-status", "link-lobby-mate", "btn-link-start", "btn-link-lobby-back",
  "view-brief", "brief-kicker", "brief-title", "brief-text", "brief-goal", "btn-brief-go", "btn-brief-back",
  "rank-story", "opt-coop", "btn-pause-save",
  "view-clear", "clear-text", "btn-next", "btn-clear-menu",
  "view-win", "win-text", "win-name", "btn-win-save", "btn-win-menu", "win-msg",
];

/** Fluxo do Sobrevivência de ponta a ponta (menu → hangar → partida → game over → ranking → menu). */
function survivalFlow(g) {
  const steps = [];
  const step = (name, fn) => {
    try {
      fn();
      steps.push(name);
    } catch (err) {
      throw new Error(name + ": " + (err.message || String(err)));
    }
  };
  step("entrar", () => g.click("btn-enter"));
  step("sobrevivência", () => g.click("btn-survival"));
  step("hangar", () => {
    if (g.k("k.getState()") !== "ships") throw new Error("state " + g.k("k.getState()"));
    g.click("btn-ship-go");
  });
  step("partida", () => {
    if (g.k("k.getState()") !== "play" || g.k("k.getMode()") !== "survival") throw new Error("state/mode " + g.k("k.getState() + '/' + k.getMode()"));
    g.frames(180);
  });
  step("game over", () => {
    g.k("k.gameOver()");
    if (g.k("k.getState()") !== "dead") throw new Error("state " + g.k("k.getState()"));
  });
  step("salvar ranking", () => g.click("btn-save-score"));
  step("tentar de novo", () => {
    g.click("btn-retry");
    if (g.k("k.getState()") !== "play") throw new Error("state " + g.k("k.getState()"));
    g.frames(30);
    g.k("k.gameOver()");
  });
  step("menu", () => g.click("btn-over-menu"));
  step("ranking", () => {
    g.click("btn-ranks");
    g.click("btn-ranks-back");
  });
  step("opções", () => {
    g.click("btn-options");
    g.click("btn-opt-back");
  });
  return steps;
}

// E2-T2: sem os scripts e sem os elementos dos modos, o boot e o fluxo do Sobrevivência não quebram (bind/refreshTitle/init guardados)
try {
  const g = bootGame({ skipScripts: MODE_SCRIPTS, dropIds: MODE_IDS });
  const steps = survivalFlow(g);
  const leaked = g.k("[typeof Story, typeof Net, typeof GameLink].join()");
  if (leaked !== "undefined,undefined,undefined") fail("E2-T2: scripts dos modos vazaram no teste: " + leaked);
  else ok("E2-T2: boot + Sobrevivência (" + steps.length + " passos) sem Story/Net/GameLink e sem os " + MODE_IDS.length + " elementos dos modos");
} catch (err) {
  fail("E2-T2 boot sem os modos: " + (err.message || String(err)));
}

/** Cloud num vm com rede falsa: conta WebSocket e intervals, registra URLs de fetch (que nunca resolvem). */
function cloudContext(fetchImpl) {
  const ctx = featuresContext();
  const log = { ws: 0, intervals: [], fetches: [] };
  ctx.WebSocket = function () {
    log.ws += 1;
    this.close = () => {};
  };
  ctx.setInterval = (fn, ms) => {
    log.intervals.push(ms);
    return log.intervals.length;
  };
  ctx.clearInterval = () => {};
  ctx.setTimeout = () => 0;
  ctx.clearTimeout = () => {};
  ctx.fetch = (url, opts) => {
    log.fetches.push(String(url));
    return fetchImpl ? fetchImpl(String(url), opts) : new Promise(() => {});
  };
  for (const f of ["js/save.js", "js/auth.js", "js/cloud.js"]) vm.runInContext(readText(f), ctx, { filename: f });
  return { ctx, log };
}

// E2-T3 (D4): com online desligado, Cloud.watchCoop não abre WebSocket nem agenda o probe de 45 s
try {
  const { ctx, log } = cloudContext();
  const r = JSON.parse(
    vm.runInContext(
      `(() => { let calls = 0; Cloud.watchCoop(() => calls++); Cloud.probeRealtime();
        return JSON.stringify({ online: Features.on("online"), ready: Cloud.coopReady(), calls }); })()`,
      ctx
    )
  );
  const problems = [];
  if (r.online !== false) problems.push("flag online continua ligada");
  if (log.ws) problems.push(log.ws + " WebSocket(s) aberto(s)");
  if (log.intervals.includes(45000)) problems.push("probe de 45 s agendado");
  if (r.ready !== false) problems.push("coopReady deveria ser false (é " + r.ready + ")");
  if (problems.length) problems.forEach((m) => fail("E2-T3 D4: " + m));
  else ok("E2-T3 (D4): online desligado → watchCoop/probeRealtime sem WebSocket e sem probe de 45 s");
} catch (err) {
  fail("E2-T3 D4: " + (err.message || String(err)));
}

// E2-T4: boot real (index.html + features.js): nada do online sobra no DOM e nenhum WebSocket é aberto
try {
  const g = bootGame();
  const steps = survivalFlow(g);
  const problems = [];
  if (g.log.ws) problems.push(g.log.ws + " WebSocket(s) no boot/partida");
  if (g.log.intervals.includes(45000)) problems.push("probe de 45 s agendado");
  const online = featureElements(indexHtml).filter((n) => n.feature === "online");
  const need = ["btn-link", "view-link", "view-link-lobby", "opt-coop"];
  const tagged = new Set(online.flatMap((n) => n.ids));
  const untagged = need.filter((id) => !tagged.has(id));
  if (untagged.length) problems.push("sem data-feature=\"online\": " + untagged.join(", "));
  const still = need.filter((id) => g.has(id));
  if (still.length) problems.push("continuam no DOM após o boot: " + still.join(", "));
  if (g.k('k.linkHost() || k.linkGuest()')) problems.push("linkHost/linkGuest ligados");
  if (problems.length) problems.forEach((m) => fail("E2-T4 online: " + m));
  else ok("E2-T4: boot + Sobrevivência (" + steps.length + " passos) sem WebSocket; botão, salas e opção do coop fora do DOM");
} catch (err) {
  fail("E2-T4 online: " + (err.message || String(err)));
}

/** Save v3 de um jogador que tinha uma partida da História salva (fase 3) e progresso de campanha. */
function storySaveFixture() {
  return {
    pilotId: "a1b2c3d4-e5f6-4789-a012-3456789abcde",
    name: "Piloto Antigo",
    shipId: "lanca",
    story: { nextStage: 3, campaignScore: 12345, cleared: 2 },
    survivalBoard: [],
    storyBoard: [{ pilotId: "a1b2c3d4-e5f6-4789-a012-3456789abcde", name: "Piloto Antigo", score: 12345, extra: "fase 2", shipId: "lanca", date: 1 }],
    session: { v: 2, mode: "story", stageId: 3, score: 12345, elapsed: 61 },
    options: { introSeen: true, showCoop: true },
  };
}

// E2-T5: História desligada: sem caminho no menu/pausa/ranking, ranking só pede survival e o título não fala da história
try {
  const problems = [];
  const { ctx, log } = cloudContext((url) =>
    Promise.resolve({ ok: true, json: () => Promise.resolve([{ pilot_id: "p1", name: "A", score: 10, extra: "onda 2", ship_id: "lanca" }]) })
  );
  const boardsP = vm.runInContext("Cloud.boards()", ctx);
  if (vm.runInContext('Features.on("story")', ctx) !== false) problems.push("flag story continua ligada");
  const g = bootGame({ storage: { "space-survivor-save-v3": JSON.stringify(storySaveFixture()) } });
  const title = String(g.ctx.document.getElementById("story-save").textContent);
  if (/hist[óo]ria|campanha|CONTINUAR/i.test(title)) problems.push("título ainda fala da história: " + title);
  const need = ["btn-continue", "btn-story", "view-brief", "rank-story", "btn-pause-save", "view-clear", "view-win"];
  const tagged = new Set(featureElements(indexHtml).filter((n) => n.feature === "story").flatMap((n) => n.ids));
  const untagged = need.filter((id) => !tagged.has(id));
  if (untagged.length) problems.push("sem data-feature=\"story\": " + untagged.join(", "));
  const still = need.filter((id) => g.has(id));
  if (still.length) problems.push("continuam no DOM após o boot: " + still.join(", "));
  const steps = survivalFlow(g);
  if (g.log.fetches.some((u) => /mode=eq\.story/.test(u))) problems.push("ranking do jogo ainda pede mode=eq.story");
  const visibleTitleText = indexHtml.match(/<div class="panel hidden" data-view="title"[\s\S]*?<label class="name-row">/)[0];
  if (/hist[óo]ria|dois pilotos/i.test(visibleTitleText.replace(/<[^>]*data-feature="[^"]+"[^>]*>[\s\S]*?<\/(button|span|p)>/g, "")))
    problems.push("subtítulo do menu ainda cita História/dois pilotos");
  const devLab = indexHtml.match(/data-view="dev"[\s\S]*?<\/div>\s*<\/div>/);
  if (devLab && /da hist[óo]ria/i.test(devLab[0])) problems.push("Área DEV ainda rotula os bosses como da história");
  boardsP
    .then((b) => {
      const p2 = [];
      if (log.fetches.some((u) => /mode=eq\.story/.test(u))) p2.push("Cloud.boards pediu mode=eq.story");
      if (!b || b.ok !== true || !Array.isArray(b.story) || b.story.length || b.survival.length !== 1) p2.push("Cloud.boards devolveu " + JSON.stringify(b));
      const all = problems.concat(p2);
      if (all.length) all.forEach((m) => fail("E2-T5 história: " + m));
      else ok("E2-T5: História desligada → fora do menu/pausa/ranking, boards só survival, fluxo (" + steps.length + " passos) ok com save antigo da história");
    })
    .catch((err) => fail("E2-T5 história: " + (err.message || String(err))));
  await boardsP.catch(() => {});
  await new Promise((r) => setImmediate(r));
} catch (err) {
  fail("E2-T5 história: " + (err.message || String(err)));
}

// E2-T6: Save.clearSession(dono) só apaga a sessão do próprio modo; jogar Sobrevivência não apaga dados da História
try {
  const problems = [];
  const ctx = makeContext();
  vm.runInContext(readText("js/save.js"), ctx, { filename: "js/save.js" });
  const u = JSON.parse(
    vm.runInContext(
      `(() => {
        const out = {};
        Save.saveSession({ v: 2, mode: "story", stageId: 3 });
        Save.clearSession("survival");
        out.keptBySurvival = !!(Save.load().session && Save.load().session.mode === "story");
        Save.clearSession("story");
        out.clearedByOwner = Save.load().session === null;
        Save.saveSession({ v: 2, mode: "story", stageId: 3 });
        Save.clearSession();
        out.clearedByAll = Save.load().session === null;
        return JSON.stringify(out);
      })()`,
      ctx
    )
  );
  Object.keys(u).filter((k) => !u[k]).forEach((k) => problems.push("Save.clearSession: " + k));
  const fx = storySaveFixture();
  const g = bootGame({ storage: { "space-survivor-save-v3": JSON.stringify(fx) } });
  survivalFlow(g);
  const after = JSON.parse(g.ctx.localStorage.getItem("space-survivor-save-v3"));
  if (!after.session || after.session.mode !== "story" || after.session.stageId !== 3) problems.push("sessão da História apagada pelo Sobrevivência: " + JSON.stringify(after.session));
  if (JSON.stringify(after.story) !== JSON.stringify(fx.story)) problems.push("progresso da História mudou: " + JSON.stringify(after.story));
  if (!after.storyBoard || after.storyBoard.length !== 1 || after.storyBoard[0].score !== 12345) problems.push("storyBoard mudou");
  if (!after.options || after.options.showCoop !== true) problems.push("options.showCoop perdido");
  if (!after.survivalBoard || !after.survivalBoard.length) problems.push("a partida de Sobrevivência não gravou no ranking local");
  if (problems.length) problems.forEach((m) => fail("E2-T6 clearSession: " + m));
  else ok("E2-T6: clearSession com dono; Sobrevivência (início, game over, retry) preserva sessão, progresso e ranking da História");
} catch (err) {
  fail("E2-T6 clearSession: " + (err.message || String(err)));
}

// E2-T7: os módulos dos modos ficam isolados em js/modes/ (fora do index.html, do precache e da linha de base) e carregam sozinhos no vm
try {
  const problems = [];
  const moved = { "js/story.js": "js/modes/story/story.js", "js/net.js": "js/modes/online/net.js", "js/game/game-link.js": "js/modes/online/game-link.js" };
  const srcs = [...indexHtml.matchAll(/<script\s+[^>]*src="([^"]+)"/g)].map((x) => stripQuery(x[1]));
  const sw = swFiles(swSrc);
  const base = JSON.parse(readText("tests/asset-versions.json")).files;
  for (const [oldPath, newPath] of Object.entries(moved)) {
    if (!existsSync(join(root, newPath))) problems.push(newPath + " não existe");
    if (existsSync(join(root, oldPath))) problems.push(oldPath + " ainda existe fora de js/modes/");
    for (const p of [oldPath, newPath]) {
      if (srcs.includes(p)) problems.push(p + " ainda carregado no index.html");
      if (sw.includes(p)) problems.push(p + " ainda no precache do sw.js");
      if (base[p]) problems.push(p + " ainda em tests/asset-versions.json");
    }
  }
  if (srcs.some((p) => p.startsWith("js/modes/")) || sw.some((p) => p.startsWith("js/modes/"))) problems.push("algo de js/modes/ carregado ou cacheado");
  if (!problems.length) {
    const g = bootGame();
    const leaked = g.k("[typeof Story, typeof Net, typeof GameLink].join()");
    if (leaked !== "undefined,undefined,undefined") problems.push("boot real ainda define Story/Net/GameLink: " + leaked);
    const iso = makeContext();
    iso.window = iso;
    vm.runInContext(readText("js/modes/story/story.js"), iso, { filename: "story.js" });
    vm.runInContext("const Cloud = { url: () => '', key: () => '' }; const GameBridge = { k: {} }; const GameUi = {};", iso);
    vm.runInContext(readText("js/modes/online/net.js"), iso, { filename: "net.js" });
    vm.runInContext(readText("js/modes/online/game-link.js"), iso, { filename: "game-link.js" });
    const kinds = vm.runInContext("[typeof Story, Story.stages.length, typeof Net, typeof GameLink].join()", iso);
    if (kinds !== "object,8,object,object") problems.push("módulos isolados não carregam: " + kinds);
  }
  if (problems.length) problems.forEach((m) => fail("E2-T7 módulos: " + m));
  else ok("E2-T7: story/net/game-link isolados em js/modes/ (fora do index, do sw e da base) e carregam sozinhos no vm");
} catch (err) {
  fail("E2-T7 módulos: " + (err.message || String(err)));
}

// E2-T8 (regressão): o que o Sobrevivência usa continua de pé — envio ao ranking (REST, mode=survival) e Área DEV (megas e bosses clássicos)
try {
  const problems = [];
  const g = bootGame({
    storage: {
      "space-survivor-dev-unlock-v1": "1",
      "space-survivor-save-v3": JSON.stringify({ pilotId: "a1b2c3d4-e5f6-4789-a012-3456789abcde", name: "Piloto E2" }),
    },
  });
  survivalFlow(g);
  const stats = g.ctx.document.getElementById("dev-stats");
  if (stats.textContent) problems.push("diagnóstico DEV apareceu fora da arena");
  await new Promise((r) => setTimeout(r, 50));
  const direct = g.log.fetches.filter((u) => /\/rest\/v1\/scores/.test(u));
  if (direct.length) problems.push("ainda fala direto com /rest/v1/scores: " + direct[0]);
  const startsBeforeDev = g.log.fetches.filter((u) => /rpc\/start_run/.test(u)).length;
  const devFight = (spec) => ({ target: { closest: () => ({ dataset: { devFight: spec } }) } });
  for (const spec of ["mega:titan", "mega:prisma", "mega:orbita", "boss:mini_rock", "boss:mini_hunter", "boss:cruiser", "boss:core"]) {
    try {
      g.click("btn-dev");
      g.fire("view-dev", "click", devFight(spec));
      if (g.k("k.getState()") !== "ships") throw new Error("não abriu o hangar");
      g.click("btn-ship-go");
      if (g.k("k.getMode()") !== "devlab" || g.k("k.getState()") !== "play") throw new Error("mode/state " + g.k("k.getMode() + '/' + k.getState()"));
      const isMega = spec.startsWith("mega:");
      if (isMega && g.k("k.getBossState()") === "INACTIVE") throw new Error("mega não anunciado");
      if (!isMega && !g.k("k.getBosses().length")) throw new Error("boss clássico não nasceu");
      g.frames(240);
      assert.match(stats.textContent, /60 FPS.*16\.7 ms.*máx [\d.]+[\s\S]*Balas \d+.*Part \d+[\s\S]*Colisões\/quadro [\d.]+[\s\S]*Livres/);
      g.k("k.gameOver()");
      assert.equal(stats.textContent, "");
      g.click("btn-over-menu");
    } catch (err) {
      problems.push("DEV " + spec + ": " + (err.message || String(err)));
    }
  }
  // E3-SC5: a Área DEV nunca abre partida no servidor
  const devStarts = g.log.fetches.filter((u) => /rpc\/start_run/.test(u)).length - startsBeforeDev;
  if (devStarts) problems.push("Área DEV chamou rpc/start_run " + devStarts + "x");
  if (problems.length) problems.forEach((m) => fail("E2-T8 regressão: " + m));
  else ok("E2-T8 (regressão) + E3-SC5: ranking sem REST direto em scores; Área DEV abre os 3 megas e os 4 bosses e não chama start_run");
} catch (err) {
  fail("E2-T8 regressão: " + (err.message || String(err)));
}

// E2-T9 (mutação do T13): numa cópia temporária, mudar um script e subir só o ?v= dele (sem subir o CACHE) tem que dar FAIL
// no modo padrão; com SELF_CHECK_LOTE=1 vira só aviso. Não roda dentro da própria cópia (evita recursão).
if (process.env.SELF_CHECK_CHILD !== "1") {
  let tmp = "";
  try {
    tmp = mkdtempSync(join(tmpdir(), "nave-t13-"));
    cpSync(root, tmp, { recursive: true, filter: (src) => {
      const rel = src.slice(root.length);
      return !/[\\/](\.git|\.playwright-mcp|node_modules|mobile|media|_site|_preview)([\\/]|$)/.test(rel) &&
        !/(\.zip|\.local\.js)$/.test(rel);
    } });
    // Simula uma edição posterior ao CACHE atual mesmo durante a preparação de uma versão.
    const fixture = JSON.parse(readText("tests/asset-versions.json"));
    fixture.cache = Number(readText("sw.js").match(/const CACHE = "[^"]*?v(\d+)"/)[1]);
    writeFileSync(join(tmp, "tests", "asset-versions.json"), JSON.stringify(fixture));
    const target = "js/main.js";
    writeFileSync(join(tmp, target), readText(target) + "\n// mutação do teste T13\n");
    const html = readText("index.html").replace(/(src="js\/main\.js\?v=)(\d+)/, (m0, a, v) => a + (+v + 1));
    writeFileSync(join(tmp, "index.html"), html);
    const run = (extra) =>
      spawnSync(process.execPath, [join(tmp, "tests", "self-check.mjs")], {
        env: { ...process.env, SELF_CHECK_CHILD: "1", SELF_CHECK_LOTE: "", ...extra },
        encoding: "utf8",
      });
    const strict = run({});
    const lote = run({ SELF_CHECK_LOTE: "1" });
    const strictOut = strict.stdout + strict.stderr;
    const loteOut = lote.stdout + lote.stderr;
    const problems = [];
    if (!/FAIL: Cache-bust: scripts mudaram desde .* mas o CACHE do sw\.js continua/.test(strictOut))
      problems.push("padrão: script mudado sem CACHE novo não falhou (exit " + strict.status + ")");
    if (/FAIL: Cache-bust/.test(loteOut) || !/aviso \(SELF_CHECK_LOTE=1\)/.test(loteOut)) problems.push("SELF_CHECK_LOTE=1: deveria só avisar, sem FAIL do Cache-bust");
    if (problems.length) problems.forEach((m) => fail("E2-T9 T13 mutação: " + m));
    else ok("E2-T9 (mutação): script alterado sem CACHE novo → FAIL no padrão; só aviso com SELF_CHECK_LOTE=1");
  } catch (err) {
    fail("E2-T9 T13 mutação: " + (err.message || String(err)));
  } finally {
    if (tmp) rmSync(tmp, { recursive: true, force: true });
  }
}

// E2-T10 (+E3): piloto novo sem nome vê "Conta #XXXX criada. Digite um nome para entrar no ranking.";
// desde a E3 a tag é a do servidor, sha256('nave-tag:'+uid) da sessão anônima (sem sessão: "Conta criada.")
try {
  const pid = "a1b2c3d4-e5f6-4789-a012-3456789abcde";
  const uid = "0b5e7a0c-1d2e-4f30-8a4b-5c6d7e8f9a0b";
  const session = { access_token: "AT", refresh_token: "RT", uid, expires_at: Math.floor(Date.now() / 1000) + 3600 };
  const g = bootGame({ storage: { "space-survivor-save-v3": JSON.stringify({ pilotId: pid, name: "" }), "nave-auth-v1": JSON.stringify(session) } });
  const tag = hexSha256("nave-tag:" + uid).slice(0, 4).toUpperCase();
  const want = "Conta #" + tag + " criada. Digite um nome para entrar no ranking.";
  let got = "";
  let tagTimer;
  try {
    const tagP = Promise.resolve(g.k("Auth.tagOf(Auth.uid())"));
    const timed = new Promise((_, rej) => {
      tagTimer = setTimeout(() => rej(new Error("timeout na promise de Auth.tagOf")), 2000);
    });
    await Promise.race([tagP.then(() => new Promise((r) => setImmediate(r))), timed]);
  } finally {
    if (tagTimer) clearTimeout(tagTimer);
  }
  g.k("GameUi.refreshTitle()");
  got = String(g.ctx.document.getElementById("story-save").textContent);
  const g0 = bootGame({ storage: { "space-survivor-save-v3": JSON.stringify({ pilotId: pid, name: "" }) } });
  const got0 = String(g0.ctx.document.getElementById("story-save").textContent);
  if (got !== want) fail("E2-T10 título sem nome: esperado \"" + want + "\", veio \"" + got + "\"");
  else if (got0 !== "Jogando offline. Digite um nome para entrar no ranking quando a conexão voltar.") fail("E2-T10 sem sessão: veio \"" + got0 + "\"");
  else {
    g.k("k.commitName && k.commitName('Ana')");
    const named = String(g.ctx.document.getElementById("story-save").textContent);
    if (!/^Ana( · conta #)?/.test(named)) fail("E2-T10 commitName deveria atualizar o título, veio \"" + named + "\"");
    else ok("E2-T10 (+E3): piloto sem nome → \"" + got + "\" (tag do servidor); offline → \"" + got0 + "\"; commitName atualiza o título");
  }
} catch (err) {
  fail("E2-T10 título sem nome: " + (err.message || String(err)));
}

// E3-UI: ranking global usa pilot_tag/verified do servidor; nome vira texto (sem HTML); linha antiga leva o selo "antigo"
try {
  const g = bootGame();
  const made = [];
  g.ctx.document.createElement = (t) => {
    const o = { tag: t, textContent: "", innerHTML: "" };
    made.push(o);
    return o;
  };
  const ol = { textContent: "", appendChild() {} };
  g.ctx.__ol = ol;
  g.ctx.__rows = [
    { name: "<img src=x onerror=alert(1)>", score: 900, extra: "onda 4", shipId: "dardo", pilotTag: "A1B2", verified: true },
    { name: "LEGADO", score: 800, extra: "onda 3", shipId: "lanca", pilotTag: "", verified: false },
    { pilotId: "a1b2c3d4-e5f6-4789-a012-3456789abcde", name: "Local", score: 10, extra: "onda 1", shipId: "lanca" },
  ];
  if (typeof g.k("GameUi.fillRankOl") !== "function") throw new Error("GameUi.fillRankOl não exportado");
  g.k("GameUi.fillRankOl(__ol, __rows)");
  const lines = made.map((m) => String(m.textContent));
  const problems = [];
  // textContent já é seguro: o nome aparece com < > & literais, sem entidades e sem innerHTML
  if (!/^<img src=x onerror=alert\(1\)> #A1B2 — /.test(lines[0] || "")) problems.push("linha 1: " + lines[0]);
  if (made.some((m) => m.innerHTML)) problems.push("usou innerHTML");
  if (!/^LEGADO — .*· antigo \(antes da verificação\)$/.test(lines[1] || "")) problems.push("linha 2 (verified=false): " + lines[1]);
  if (/#/.test(lines[2] || "")) problems.push("linha local não deveria mostrar tag (a tag agora é a da conta no servidor): " + lines[2]);
  g.ctx.__amp = [{ name: "A & B > C", score: 1, extra: "onda 1", shipId: "lanca", verified: true }];
  made.length = 0;
  g.k("GameUi.fillRankOl(__ol, __amp)");
  if (!/^A & B > C — /.test(made[0] && made[0].textContent || "")) problems.push("ampersand/maior: " + (made[0] && made[0].textContent));
  if (problems.length) problems.forEach((m) => fail("E3-UI ranking: " + m));
  else ok("E3-UI: ranking mostra pilot_tag, selo \"antigo (antes da verificação)\" e nome só como texto");
} catch (err) {
  fail("E3-UI ranking: " + (err.message || String(err)));
}

// E2-T11: window.__FEATURES__ congelado e não reatribuível — não dá pra religar História/online pelo console
try {
  const ctx = featuresContext();
  const d = JSON.parse(
    vm.runInContext(
      `(() => {
        const out = {};
        const desc = Object.getOwnPropertyDescriptor(window, "__FEATURES__") || {};
        out.writable = desc.writable; out.configurable = desc.configurable;
        out.frozen = Object.isFrozen(window.__FEATURES__);
        try { window.__FEATURES__ = { story: true, online: true }; } catch (e) {}
        try { window.__FEATURES__.story = true; window.__FEATURES__.online = true; } catch (e) {}
        try { Object.defineProperty(window, "__FEATURES__", { value: { story: true, online: true } }); } catch (e) {}
        try { delete window.__FEATURES__; } catch (e) {}
        out.strictThrows = (() => { try { (function () { "use strict"; window.__FEATURES__ = { story: true }; })(); return false; } catch (e) { return true; } })();
        out.story = Features.on("story"); out.online = Features.on("online");
        return JSON.stringify(out);
      })()`,
      ctx
    )
  );
  const problems = [];
  if (d.writable !== false || d.configurable !== false) problems.push("propriedade reatribuível (writable " + d.writable + ", configurable " + d.configurable + ")");
  if (!d.frozen) problems.push("objeto das flags não congelado");
  if (!d.strictThrows) problems.push("atribuição em strict mode não lança");
  if (d.story !== false || d.online !== false) problems.push("flags religadas pelo console: story " + d.story + ", online " + d.online);
  if (problems.length) problems.forEach((m) => fail("E2-T11 flags travadas: " + m));
  else ok("E2-T11: window.__FEATURES__ congelado, writable:false e configurable:false; reatribuir/mutar/redefinir/apagar não religa os modos");
} catch (err) {
  fail("E2-T11 flags travadas: " + (err.message || String(err)));
}

// E2-T12: tests/asset-versions.json não chama de "publicada" uma base que não está no ar; o que está no GitHub Pages fica em "published"
try {
  const av = JSON.parse(readText("tests/asset-versions.json"));
  const pub = av.published || {};
  const problems = [];
  if (!(pub.cache > 0) || !pub.branch || !pub.site || !pub.checked) problems.push("bloco published {site, branch, cache, checked} ausente ou incompleto");
  if (/publicad/i.test(av._doc || "") && /última versão publicada/i.test(av._doc) && pub.cache !== av.cache)
    problems.push("_doc diz que a base v" + av.cache + " é a última versão publicada, mas o Pages está em v" + pub.cache);
  if (pub.cache > av.cache) problems.push("published.cache (v" + pub.cache + ") maior que a base local (v" + av.cache + ")");
  if (problems.length) problems.forEach((m) => fail("E2-T12 asset-versions: " + m));
  else ok("E2-T12: base local v" + av.cache + " separada do publicado (" + pub.branch + " v" + pub.cache + ", conferido em " + pub.checked + ")");
} catch (err) {
  fail("E2-T12 asset-versions: " + (err.message || String(err)));
}

/* ---------- Etapa 3: ranking seguro (cliente) ---------- */

// E3-SC3: normalizador de nome do cliente = regra do servidor (mesmos casos do teste de integração)
try {
  const casos = JSON.parse(readText("tests/fixtures/nomes-e3.json")).casos;
  const ctx = makeContext();
  vm.runInContext(readText("js/save.js"), ctx, { filename: "js/save.js" });
  if (vm.runInContext("typeof Save.normalizeName", ctx) !== "function") throw new Error("Save.normalizeName não existe");
  ctx.__casos = casos;
  const r = JSON.parse(vm.runInContext("JSON.stringify(__casos.map((c) => Save.normalizeName(c.in)))", ctx));
  const bad = casos.filter((c, i) => r[i] !== c.out).map((c, i) => JSON.stringify(c.in) + " → " + JSON.stringify(r[casos.indexOf(c)]) + " (esperado " + JSON.stringify(c.out) + ")");
  const setName = vm.runInContext('Save.setName("  Ana   Lúcia ")', ctx);
  if (setName !== "Ana Lúcia") bad.push("Save.setName não normaliza espaços: " + JSON.stringify(setName));
  const kept = vm.runInContext('Save.setName("<b>"); Save.load().name', ctx);
  if (kept !== "Ana Lúcia") bad.push("Save.setName deveria recusar nome inválido e manter o anterior: " + JSON.stringify(kept));
  if (bad.length) bad.forEach((m) => fail("E3-SC3 nome: " + m));
  else ok("E3-SC3: normalizador de nome do cliente bate com os " + casos.length + " casos compartilhados (e Save.setName normaliza)");
} catch (err) {
  fail("E3-SC3 nome: " + (err.message || String(err)));
}

// E3-AUTH: js/auth.js — signup com body {}, sessão em nave-auth-v1, renova com < 60 s, offline resolve null, tag igual à do servidor
function authContext(fetchImpl, store) {
  const ctx = makeContext();
  if (store) {
    ctx.localStorage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
      clear: () => store.clear(),
    };
  }
  ctx.TextEncoder = TextEncoder;
  const log = { calls: [] };
  ctx.fetch = (url, opts) => {
    log.calls.push({ url: String(url), opts });
    return fetchImpl(String(url), opts);
  };
  for (const f of ["js/save.js", "js/auth.js"]) vm.runInContext(readText(f), ctx, { filename: f });
  vm.runInContext('Auth.configure("https://exemplo.invalid", "anon-teste")', ctx);
  return { ctx, log };
}
function jsonRes(status, body) {
  return Promise.resolve({ ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) });
}
function textRes(status, text) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.reject(new SyntaxError("not json")),
    text: () => Promise.resolve(text == null ? "" : String(text)),
  });
}
const UID_A = "0b5e7a0c-1d2e-4f30-8a4b-5c6d7e8f9a0b";
try {
  if (!existsSync(join(root, "js/auth.js"))) throw new Error("js/auth.js não existe");
  const problems = [];
  // 1) sem sessão → signup com body {} e grava a sessão
  let a = authContext((url) =>
    url.endsWith("/auth/v1/signup")
      ? jsonRes(200, { access_token: "AT1", refresh_token: "RT1", expires_in: 3600, user: { id: UID_A, is_anonymous: true } })
      : jsonRes(500, null)
  );
  const legacy = vm.runInContext('Save.setName("Ana"); Save.getPilotId()', a.ctx);
  const s1 = await vm.runInContext("Auth.ensureSession()", a.ctx);
  const c0 = a.log.calls[0];
  if (!c0 || !c0.url.endsWith("/auth/v1/signup") || c0.opts.method !== "POST" || c0.opts.body !== "{}") problems.push("signup não foi POST com body {}");
  if (!c0 || c0.opts.headers.apikey !== "anon-teste") problems.push("signup sem apikey");
  if (!s1 || s1.uid !== UID_A || s1.access_token !== "AT1") problems.push("sessão não veio do signup");
  const stored = JSON.parse(vm.runInContext('localStorage.getItem("nave-auth-v1") || "null"', a.ctx) || "null");
  if (!stored || stored.refresh_token !== "RT1" || stored.uid !== UID_A) problems.push("sessão não gravada em nave-auth-v1");
  if (!stored || stored.legacyPilotId !== legacy) problems.push("legacyPilotId não guardou o pilotId antigo");
  const h = JSON.parse(vm.runInContext("JSON.stringify(Auth.authHeaders(" + JSON.stringify(s1) + "))", a.ctx));
  if (h.Authorization !== "Bearer AT1" || h.apikey !== "anon-teste") problems.push("authHeaders com sessão errado: " + JSON.stringify(h));
  const hAnon = JSON.parse(vm.runInContext("JSON.stringify(Auth.authHeaders(null))", a.ctx));
  if (hAnon.Authorization !== "Bearer anon-teste") problems.push("authHeaders sem sessão deveria usar a anon key");
  // 2) sessão válida → sem rede
  const before = a.log.calls.length;
  await vm.runInContext("Auth.ensureSession()", a.ctx);
  if (a.log.calls.length !== before) problems.push("sessão válida não deveria chamar a rede");
  // 3) faltando < 60 s → refresh_token
  a = authContext((url, opts) =>
    url.indexOf("/auth/v1/token?grant_type=refresh_token") >= 0 && JSON.parse(opts.body).refresh_token === "RT0"
      ? jsonRes(200, { access_token: "AT2", refresh_token: "RT2", expires_in: 3600, user: { id: UID_A } })
      : jsonRes(500, null)
  );
  vm.runInContext(
    `localStorage.setItem("nave-auth-v1", JSON.stringify({ access_token: "AT0", refresh_token: "RT0", uid: "${UID_A}", expires_at: Math.floor(Date.now()/1000) + 30 }))`,
    a.ctx
  );
  const s3 = await vm.runInContext("Auth.ensureSession()", a.ctx);
  if (!s3 || s3.access_token !== "AT2" || a.log.calls.length !== 1) problems.push("com < 60 s não renovou pelo refresh_token");
  // 4) offline → null sem exceção
  a = authContext(() => Promise.reject(new TypeError("Failed to fetch")));
  const s4 = await vm.runInContext("Auth.ensureSession()", a.ctx);
  if (s4 !== null) problems.push("offline deveria resolver null");
  // 5) tag = upper(left(hex(sha256('nave-tag:'+uid)),4))
  const want = hexSha256("nave-tag:" + UID_A).slice(0, 4).toUpperCase();
  const tag = await vm.runInContext(`Auth.tagOf("${UID_A}")`, a.ctx);
  if (tag !== want) problems.push("tagOf " + tag + " ≠ " + want);
  if (problems.length) problems.forEach((m) => fail("E3-AUTH: " + m));
  else ok("E3-AUTH: auth.js faz signup {} → nave-auth-v1 (com legacyPilotId), renova com < 60 s, offline → null, tag = sha256('nave-tag:'+uid)");
} catch (err) {
  fail("E3-AUTH: " + (err.message || String(err)));
}


// E3-O1: depois de um signup que falha, espera crescente em localStorage (60 s → 5 min → 15 min; 429 vai direto a 15 min)
try {
  const problems = [];
  const near = (got, want, slack) => Math.abs(got - want) <= slack;
  // 5 tentativas offline → 1 signup só, espera de ~60 s
  let a = authContext(() => Promise.reject(new TypeError("Failed to fetch")));
  const r = [];
  for (let i = 0; i < 5; i++) r.push(await vm.runInContext("Auth.ensureSession()", a.ctx));
  if (r.some((x) => x !== null)) problems.push("offline com espera deveria devolver null");
  if (a.log.calls.length !== 1) problems.push("5 ensureSession offline geraram " + a.log.calls.length + " signups (esperado 1)");
  const b1 = JSON.parse(vm.runInContext('localStorage.getItem("nave-auth-backoff-v1") || "null"', a.ctx));
  if (!b1 || !near(b1.until, Date.now() + 60000, 2000) || b1.step !== 1) problems.push("1ª falha deveria esperar ~60 s: " + JSON.stringify(b1));
  // espera expirou → nova tentativa; 2ª falha espera ~5 min
  vm.runInContext('localStorage.setItem("nave-auth-backoff-v1", JSON.stringify({ until: Date.now() - 1, step: 1 }))', a.ctx);
  await vm.runInContext("Auth.ensureSession()", a.ctx);
  if (a.log.calls.length !== 2) problems.push("depois da espera não tentou de novo");
  const b2 = JSON.parse(vm.runInContext('localStorage.getItem("nave-auth-backoff-v1") || "null"', a.ctx));
  if (!b2 || !near(b2.until, Date.now() + 300000, 2000) || b2.step !== 2) problems.push("2ª falha deveria esperar ~5 min: " + JSON.stringify(b2));
  // 3ª falha → 15 min
  vm.runInContext('localStorage.setItem("nave-auth-backoff-v1", JSON.stringify({ until: Date.now() - 1, step: 2 }))', a.ctx);
  await vm.runInContext("Auth.ensureSession()", a.ctx);
  const b3 = JSON.parse(vm.runInContext('localStorage.getItem("nave-auth-backoff-v1") || "null"', a.ctx));
  if (!b3 || !near(b3.until, Date.now() + 900000, 2000)) problems.push("3ª falha deveria esperar ~15 min: " + JSON.stringify(b3));
  // 429 vai direto a 15 min, e não tenta de novo
  a = authContext(() => jsonRes(429, { error: "too_many" }));
  await vm.runInContext("Auth.ensureSession()", a.ctx);
  await vm.runInContext("Auth.ensureSession()", a.ctx);
  if (a.log.calls.length !== 1) problems.push("429 gerou " + a.log.calls.length + " signups");
  const b429 = JSON.parse(vm.runInContext('localStorage.getItem("nave-auth-backoff-v1") || "null"', a.ctx));
  if (!b429 || !near(b429.until, Date.now() + 900000, 2000)) problems.push("429 deveria esperar ~15 min: " + JSON.stringify(b429));
  // signup ok apaga a espera
  vm.runInContext('localStorage.setItem("nave-auth-backoff-v1", JSON.stringify({ until: Date.now() - 1, step: 2 }))', a.ctx);
  a = authContext((url) =>
    url.endsWith("/auth/v1/signup")
      ? jsonRes(200, { access_token: "AT1", refresh_token: "RT1", expires_in: 3600, user: { id: UID_A, is_anonymous: true } })
      : jsonRes(500, null)
  );
  vm.runInContext('localStorage.setItem("nave-auth-backoff-v1", JSON.stringify({ until: Date.now() - 1, step: 2 }))', a.ctx);
  const okS = await vm.runInContext("Auth.ensureSession()", a.ctx);
  const left = vm.runInContext('localStorage.getItem("nave-auth-backoff-v1")', a.ctx);
  if (!okS || left) problems.push("signup ok deveria apagar a espera (ficou " + left + ")");
  if (problems.length) problems.forEach((m) => fail("E3-O1 espera: " + m));
  else ok("E3-O1: signup que falha gera espera 60 s → 5 min → 15 min no localStorage; 429 vai a 15 min; sucesso apaga a espera");
} catch (err) {
  fail("E3-O1 espera: " + (err.message || String(err)));
}

// E3-O2: duas abas (dois vm com o mesmo localStorage) — relê antes de renovar e antes de forget(), sem trocar o uid
try {
  const problems = [];
  const UID_B = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
  const shared = new Map();
  const sess = (access, refresh, expIn) =>
    JSON.stringify({ access_token: access, refresh_token: refresh, uid: UID_A, expires_at: Math.floor(Date.now() / 1000) + expIn });
  // A já leu a sessão válida; B grava tokens novos; A relê e não usa o cache velho
  const a = authContext((url) => jsonRes(500, null), shared);
  const b = authContext((url) => jsonRes(500, null), shared);
  shared.set("nave-auth-v1", sess("AT0", "RT0", 3600));
  const first = await vm.runInContext("Auth.ensureSession()", a.ctx);
  if (!first || first.access_token !== "AT0") problems.push("aba A não leu a sessão inicial");
  shared.set("nave-auth-v1", sess("AT2", "RT2", 3600));
  const again = await vm.runInContext("Auth.ensureSession()", a.ctx);
  if (!again || again.access_token !== "AT2") problems.push("aba A não relê o localStorage (continuou com " + (again && again.access_token) + ")");
  if (a.log.calls.length) problems.push("aba A não deveria renovar uma sessão ainda válida da outra aba");
  // refresh da aba A falha (token já girado); B já gravou a sessão nova; A não pode apagar nem criar outro uid
  let wroteDuringRefresh = false;
  const cStore = new Map();
  const c = authContext((url, opts) => {
    if (/grant_type=refresh_token/.test(url) && JSON.parse(opts.body).refresh_token === "RT0") {
      cStore.set("nave-auth-v1", sess("AT2", "RT2", 3600));
      wroteDuringRefresh = true;
      return jsonRes(400, { error: "invalid_grant" });
    }
    if (/grant_type=refresh_token/.test(url) && JSON.parse(opts.body).refresh_token === "RT2") {
      return jsonRes(200, { access_token: "AT3", refresh_token: "RT3", expires_in: 3600, user: { id: UID_A } });
    }
    if (/\/auth\/v1\/signup$/.test(url)) {
      return jsonRes(200, { access_token: "ATX", refresh_token: "RTX", expires_in: 3600, user: { id: UID_B, is_anonymous: true } });
    }
    return jsonRes(500, null);
  }, cStore);
  cStore.set("nave-auth-v1", sess("AT0", "RT0", 30));
  const kept = await vm.runInContext("Auth.ensureSession()", c.ctx);
  const after = JSON.parse(cStore.get("nave-auth-v1") || "null");
  if (!wroteDuringRefresh) problems.push("o teste não chegou a gravar a sessão da outra aba durante o refresh");
  if (!kept || kept.uid !== UID_A) problems.push("aba A trocou o uid (ficou " + (kept && kept.uid) + ")");
  if (after && after.uid === UID_B) problems.push("forget()+signup apagou o piloto da outra aba");
  if (!after || (after.refresh_token !== "RT2" && after.refresh_token !== "RT3")) problems.push("sessão da outra aba foi perdida: " + JSON.stringify(after));
  if (c.log.calls.some((x) => /signup$/.test(x.url))) problems.push("aba A fez signup e criaria outro uid");
  if (problems.length) problems.forEach((m) => fail("E3-O2 abas: " + m));
  else ok("E3-O2: duas abas com o mesmo localStorage — relê a sessão antes de renovar e não apaga o piloto da outra aba quando o refresh antigo falha");
} catch (err) {
  fail("E3-O2 abas: " + (err.message || String(err)));
}

// E3-SC2: cloud.js só fala com o ranking por RPC (nada de POST/GET direto em /rest/v1/scores)
try {
  const src = readText("js/cloud.js");
  const problems = [];
  if (/\/rest\/v1\/scores/.test(src)) problems.push("cloud.js ainda monta /rest/v1/scores");
  for (const fn of ["rpc/start_run", "rpc/submit_score", "rpc/get_leaderboard"].map((x) => x.split("/")[1]))
    if (!new RegExp('"' + fn + '"|rpc/' + fn).test(src)) problems.push("cloud.js não chama " + fn);
  if (/pushScore|validateScorePush|dedupeScores/.test(src)) problems.push("pushScore/validateScorePush/dedupeScores continuam no cloud.js");
  if (problems.length) problems.forEach((m) => fail("E3-SC2: " + m));
  else ok("E3-SC2: cloud.js sem acesso direto a /rest/v1/scores; ranking só por start_run/submit_score/get_leaderboard");
} catch (err) {
  fail("E3-SC2: " + (err.message || String(err)));
}

/** Supabase falso para os testes do cliente: signup/refresh/start_run/submit_score/get_leaderboard. */
function fakeSupabase(opts = {}) {
  const st = { signups: 0, refreshes: 0, starts: [], submits: [], boards: 0, token: "AT1", runN: 0 };
  const submitPlan = opts.submitPlan || [];
  const handler = (url, o) => {
    const body = o && o.body ? JSON.parse(o.body) : null;
    const auth = (o && o.headers && o.headers.Authorization) || "";
    if (/\/auth\/v1\/signup$/.test(url)) {
      st.signups += 1;
      return jsonRes(200, { access_token: st.token, refresh_token: "RT1", expires_in: 3600, user: { id: UID_A, is_anonymous: true } });
    }
    if (/\/auth\/v1\/token\?grant_type=refresh_token/.test(url)) {
      st.refreshes += 1;
      st.token = "AT" + (st.refreshes + 1);
      return jsonRes(200, { access_token: st.token, refresh_token: "RT" + (st.refreshes + 1), expires_in: 3600, user: { id: UID_A } });
    }
    if (/\/rest\/v1\/rpc\/start_run$/.test(url)) {
      st.starts.push({ body, auth });
      if (opts.startFail) return opts.startFail === "network" ? Promise.reject(new TypeError("offline")) : jsonRes(200, { ok: false, reason: opts.startFail });
      st.runN += 1;
      return jsonRes(200, { ok: true, run_id: "00000000-0000-4000-8000-" + String(st.runN).padStart(12, "0"), started_at: new Date().toISOString(), expires_at: new Date(Date.now() + 43200000).toISOString() });
    }
    if (/\/rest\/v1\/rpc\/submit_score$/.test(url)) {
      st.submits.push({ body, auth });
      const step = submitPlan.length ? submitPlan.shift() : { ok: true };
      if (step === "network") return Promise.reject(new TypeError("offline"));
      if (typeof step === "number") return jsonRes(step, { code: "42501", message: "auth_required" });
      if (step.ok) return jsonRes(200, { ok: true, score_id: 1, name: body.p_name });
      return jsonRes(200, { ok: false, reason: step.reason });
    }
    if (/\/rest\/v1\/rpc\/get_leaderboard/.test(url)) {
      st.boards += 1;
      return jsonRes(200, opts.board || []);
    }
    if (/\/rest\/v1\/pilots/.test(url)) return jsonRes(200, []);
    return jsonRes(404, null);
  };
  return { st, handler };
}
const tick = () => new Promise((r) => setImmediate(r));
async function settle(n = 12) {
  for (let i = 0; i < n; i++) await tick();
}

// E3-SC4 (Cloud): contrato do submit_score — corpo, motivo → final (zera o runId?), 401 renova 1x, rede guarda 1 reenvio no boot
try {
  const problems = [];
  const RUN = "00000000-0000-4000-8000-000000000001";
  const finals = {
    run_invalid: true, run_used: true, run_expired: true, too_fast: true, time_mismatch: true,
    wave_implausible: true, score_implausible: true, input_invalid: true, rate_limit: false, name_invalid: false,
  };
  // startRun
  {
    const fake = fakeSupabase();
    const { ctx } = cloudContext(fake.handler);
    const id = await vm.runInContext('Cloud.startRun("dardo")', ctx);
    const call = fake.st.starts[0];
    if (id !== RUN) problems.push("startRun devolveu " + id);
    if (!call || JSON.stringify(call.body) !== JSON.stringify({ p_ship: "dardo", p_client: "web-e3-score2" })) problems.push("start_run com corpo " + JSON.stringify(call && call.body));
    if (!call || call.auth !== "Bearer AT1") problems.push("start_run sem o Bearer do usuário");
    const fakeRl = fakeSupabase({ startFail: "rate_limit" });
    const c2 = cloudContext(fakeRl.handler).ctx;
    if ((await vm.runInContext('Cloud.startRun("lanca")', c2)) !== null) problems.push("startRun com rate_limit deveria dar null");
    const c3 = cloudContext(fakeSupabase({ startFail: "network" }).handler).ctx;
    if ((await vm.runInContext('Cloud.startRun("lanca")', c3)) !== null) problems.push("startRun offline deveria dar null");
  }
  // cada motivo
  for (const reason of Object.keys(finals)) {
    const fake = fakeSupabase({ submitPlan: [{ ok: false, reason }] });
    const { ctx } = cloudContext(fake.handler);
    const r = await vm.runInContext(`Cloud.submitRun("${RUN}", { name: "  Ana   Lúcia ", score: 1234, wave: 3, playSeconds: 61.7 })`, ctx);
    if (!r || r.ok !== false || r.reason !== reason || r.final !== finals[reason]) problems.push(reason + " → " + JSON.stringify(r));
  }
  // ok + corpo exato
  {
    const fake = fakeSupabase();
    const { ctx } = cloudContext(fake.handler);
    const r = await vm.runInContext(`Cloud.submitRun("${RUN}", { name: "  Ana   Lúcia ", score: 1234, wave: 3, playSeconds: 61.7 })`, ctx);
    const sent = fake.st.submits[0];
    const want = { p_run_id: RUN, p_name: "Ana Lúcia", p_score: 1234, p_wave: 3, p_play_seconds: 61 };
    if (!r || r.ok !== true || r.final !== true) problems.push("ok → " + JSON.stringify(r));
    if (!sent || JSON.stringify(sent.body) !== JSON.stringify(want)) problems.push("corpo do submit_score: " + JSON.stringify(sent && sent.body));
    if (!sent || sent.auth !== "Bearer AT1") problems.push("submit_score sem o Bearer do usuário");
    const bad = await vm.runInContext(`Cloud.submitRun("${RUN}", { name: "<b>", score: 1, wave: 1, playSeconds: 20 })`, ctx);
    if (bad.reason !== "name_invalid" || fake.st.submits.length !== 1) problems.push("nome inválido deveria parar no cliente (name_invalid) sem chamar o servidor");
    const none = await vm.runInContext(`Cloud.submitRun(null, { name: "Ana", score: 1, wave: 1, playSeconds: 20 })`, ctx);
    if (none.reason !== "no_run" || fake.st.submits.length !== 1) problems.push("sem runId não pode enviar");
    for (const patch of ["score: -1", "score: NaN", "score: 1.5", "score: '80'", "score: Infinity",
      "wave: 0", "wave: null", "wave: 1.5", "playSeconds: -1", "playSeconds: undefined"]) {
      const reject = await vm.runInContext(`Cloud.submitRun("${RUN}", { name:"Ana", score:20, wave:1, playSeconds:21, ${patch} })`, ctx);
      if (reject.ok || reject.reason !== "input_invalid" || fake.st.submits.length !== 1) problems.push("aceitou " + patch);
    }
  }
  // 401 → renova 1x e repete
  {
    const fake = fakeSupabase({ submitPlan: [401, { ok: true }] });
    const { ctx } = cloudContext(fake.handler);
    const r = await vm.runInContext(`Cloud.submitRun("${RUN}", { name: "Ana", score: 10, wave: 1, playSeconds: 20 })`, ctx);
    if (!r.ok || fake.st.refreshes !== 1 || fake.st.submits.length !== 2 || fake.st.submits[1].auth !== "Bearer AT2") problems.push("401: renovou " + fake.st.refreshes + "x, enviou " + fake.st.submits.length + "x → " + JSON.stringify(r));
    const fake2 = fakeSupabase({ submitPlan: [401, 401, { ok: true }] });
    const c2 = cloudContext(fake2.handler).ctx;
    const r2 = await vm.runInContext(`Cloud.submitRun("${RUN}", { name: "Ana", score: 10, wave: 1, playSeconds: 20 })`, c2);
    if (r2.reason !== "network" || fake2.st.submits.length !== 2 || fake2.st.refreshes !== 1) problems.push("401 duas vezes deveria parar em 'network' após 1 renovação (enviou " + fake2.st.submits.length + "x)");
  }
  // rede → guarda e reenvia 1x no boot; vencido é descartado
  {
    const fake = fakeSupabase({ submitPlan: ["network", { ok: true }] });
    const { ctx } = cloudContext(fake.handler);
    const r = await vm.runInContext(`Cloud.submitRun("${RUN}", { name: "Ana", score: 10, wave: 1, playSeconds: 20 })`, ctx);
    const kept = JSON.parse(vm.runInContext('localStorage.getItem("nave-cloud-pending-v1") || "[]"', ctx));
    if (r.reason !== "network" || r.final !== false || kept.length !== 1 || kept[0].runId !== RUN) problems.push("rede: não guardou o envio pendente");
    const out = await vm.runInContext("Cloud.flushPending()", ctx);
    const left = vm.runInContext('localStorage.getItem("nave-cloud-pending-v1")', ctx);
    if (!out || !out[0] || out[0].ok !== true || fake.st.submits.length !== 2 || left) problems.push("flushPending não reenviou 1x: " + JSON.stringify(out));
    const again = await vm.runInContext("Cloud.flushPending()", ctx);
    if (again.length || fake.st.submits.length !== 2) problems.push("flushPending reenviou mais de 1x");
    vm.runInContext(`localStorage.setItem("nave-cloud-pending-v1", JSON.stringify([{ runId: "${RUN}", payload: { p_run_id: "${RUN}" }, until: Date.now() - 1000 }]))`, ctx);
    const old = await vm.runInContext("Cloud.flushPending()", ctx);
    if (fake.st.submits.length !== 2 || !old[0] || old[0].reason !== "run_expired") problems.push("pendente fora do prazo não deveria ser reenviado");
    for (const patch of [{ p_run_id: "outra partida" }, { p_score: -20 }, { extra: true }, { p_name: "<b>" }]) {
      const broken = [{ ...kept[0], payload: { ...kept[0].payload, ...patch } }];
      ctx.localStorage.setItem("nave-cloud-pending-v1", JSON.stringify(broken));
      const rejected = await vm.runInContext("Cloud.flushPending()", ctx);
      if (fake.st.submits.length !== 2 || rejected[0]?.reason !== "input_invalid") problems.push("reenvio de registro corrompido");
    }
  }
  {
    const fake = fakeSupabase({ submitPlan: ["network", "network", { ok: true }] });
    const { ctx } = cloudContext(fake.handler);
    const cloud = vm.runInContext("Cloud", ctx);
    await cloud.submitRun(RUN, { name: "Ana", score: 9150, wave: 2, playSeconds: 32 });
    const saved = ctx.localStorage.getItem("nave-cloud-pending-v1");
    await Promise.all([cloud.flushPending(), cloud.flushPending()]);
    if (!saved || ctx.localStorage.getItem("nave-cloud-pending-v1") !== saved || fake.st.submits.length !== 2)
      problems.push("a segunda falha de rede perdeu ou duplicou o envio");
    const result = await cloud.flushPending();
    if (!result[0]?.ok || ctx.localStorage.getItem("nave-cloud-pending-v1") || fake.st.submits.length !== 3)
      problems.push("o resultado deveria ser entregue após recuperar a conexão");
  }
  // leaderboard por RPC: pilot_tag/verified prontos do servidor
  {
    const fake = fakeSupabase({ board: [
      { pos: 1, name: "<img src=x onerror=alert(1)>", score: 900, wave: "onda 4", ship_id: "dardo", pilot_tag: "A1B2", verified: true, created_at: "2026-12-01T00:00:00Z" },
      { pos: 2, name: "LEGADO", score: 800, wave: "onda 3", ship_id: "lanca", pilot_tag: null, verified: false, created_at: "2026-11-01T00:00:00Z" },
    ] });
    const { ctx, log } = cloudContext(fake.handler);
    const b = JSON.parse(JSON.stringify(await vm.runInContext("Cloud.boards()", ctx)));
    const row = b.survival && b.survival[0];
    if (!b.ok || b.survival.length !== 2 || row.pilotTag !== "A1B2" || row.verified !== true || row.extra !== "onda 4" || b.survival[1].verified !== false)
      problems.push("boards via get_leaderboard: " + JSON.stringify(b));
    if (!log.fetches.some((u) => /rpc\/get_leaderboard/.test(u))) problems.push("boards não usou rpc/get_leaderboard");
    if (fake.st.signups) problems.push("ler o ranking não deveria criar conta");
  }
  if (problems.length) problems.forEach((m) => fail("E3-SC4 cloud: " + m));
  else ok("E3-SC4 (Cloud): 10 entradas inválidas e 4 pendências corrompidas bloqueadas, corpo exato, 10 motivos de recusa, renovação, reenvio no prazo e ranking por RPC");
} catch (err) {
  fail("E3-SC4 cloud: " + (err.message || String(err)));
}

// E3-SC4/5/6 (jogo): texto de cada motivo, runId zerado só quando a partida acabou no servidor; História não envia; session guarda o runId
try {
  const problems = [];
  const texts = {
    run_invalid: /já foi enviada ou não vale para o ranking/,
    run_used: /já foi enviada ou não vale para o ranking/,
    run_expired: /aberta tempo demais/,
    rate_limit: /Muitos envios seguidos/,
    name_invalid: /Use 1 a 16 letras/,
    too_fast: /pontuação incompatível com esta partida/,
    time_mismatch: /pontuação incompatível com esta partida/,
    wave_implausible: /pontuação incompatível com esta partida/,
    score_implausible: /pontuação incompatível com esta partida/,
    input_invalid: /pontuação incompatível com esta partida/,
    ok: /enviado ao ranking global/,
  };
  const keep = new Set(["rate_limit", "name_invalid"]);
  const reasons = Object.keys(texts);
  const fake = fakeSupabase({ submitPlan: reasons.map((r) => (r === "ok" ? { ok: true } : { ok: false, reason: r })) });
  const g = bootGame({
    storage: { "space-survivor-save-v3": JSON.stringify({ pilotId: "a1b2c3d4-e5f6-4789-a012-3456789abcde", name: "Ana" }) },
    fetchImpl: fake.handler,
  });
  if (typeof g.k("k.getRunId") !== "function") throw new Error("GameBridge sem getRunId");
  g.click("btn-enter");
  g.click("btn-survival");
  g.click("btn-ship-go");
  for (const reason of reasons) {
    await settle();
    const rid = g.k("k.getRunId()");
    if (!rid) {
      problems.push(reason + ": partida sem runId depois do start_run");
      break;
    }
    g.frames(5);
    g.k("k.gameOver()");
    g.ctx.document.getElementById("over-name").value = "Ana";
    g.click("btn-save-score");
    await settle();
    const msg = String(g.ctx.document.getElementById("save-msg").textContent);
    if (!texts[reason].test(msg)) problems.push(reason + ": texto \"" + msg + "\"");
    const after = g.k("k.getRunId()");
    if (keep.has(reason) ? after !== rid : after !== null) problems.push(reason + ": runId " + (after ? "mantido" : "zerado") + " (esperado " + (keep.has(reason) ? "mantido" : "zerado") + ")");
    g.click("btn-retry");
  }
  // sem runId (start_run falhou) → não envia e avisa
  const fake2 = fakeSupabase({ startFail: "network" });
  const g2 = bootGame({ storage: { "space-survivor-save-v3": JSON.stringify({ pilotId: "a1b2c3d4-e5f6-4789-a012-3456789abcde", name: "Ana" }) }, fetchImpl: fake2.handler });
  g2.click("btn-enter");
  g2.click("btn-survival");
  g2.click("btn-ship-go");
  await settle();
  g2.k("k.gameOver()");
  g2.ctx.document.getElementById("over-name").value = "Ana";
  g2.click("btn-save-score");
  await settle();
  if (fake2.st.submits.length) problems.push("sem runId enviou submit_score");
  if (!/não vale para o ranking global/.test(String(g2.ctx.document.getElementById("save-msg").textContent))) problems.push("sem runId: falta o aviso de que a partida não vale ranking");
  // SC-6: snapshot da partida leva o runId; restaurar devolve; snapshot sem runId não é elegível
  g2.k("k.setRunId && k.setRunId('00000000-0000-4000-8000-0000000000aa')");
  const snap = g2.k("k.buildSessionSnapshot && k.buildSessionSnapshot()");
  if (!snap || snap.runId !== "00000000-0000-4000-8000-0000000000aa") problems.push("buildSessionSnapshot sem runId");
  else {
    g2.k("k.setRunId(null)");
    g2.k("k.applySessionSnapshot(" + JSON.stringify(snap) + ")");
    if (g2.k("k.getRunId()") !== snap.runId) problems.push("applySessionSnapshot não restaurou o runId");
    const noRun = Object.assign({}, snap);
    delete noRun.runId;
    g2.k("k.applySessionSnapshot(" + JSON.stringify(noRun) + ")");
    if (g2.k("k.getRunId()") !== null) problems.push("session sem runId deveria ficar sem runId");
  }
  // SC-5: História fica só no ranking local
  const src = readText("js/game.js");
  const pub = src.slice(src.indexOf("function publishRankEntry"), src.indexOf("function gameOver"));
  if (!/kind !== "survival"/.test(pub)) problems.push("publishRankEntry não barra kind≠survival antes do submitRun");
  if (/Cloud\.pushScore/.test(src)) problems.push("game.js ainda chama Cloud.pushScore");
  if (problems.length) problems.forEach((m) => fail("E3-SC4/5/6 jogo: " + m));
  else ok("E3-SC4/5/6 (jogo): " + reasons.length + " respostas com o texto certo e runId zerado só em resposta definitiva; sem runId não envia; snapshot guarda/restaura runId; História só local");
} catch (err) {
  fail("E3-SC4/5/6 jogo: " + (err.message || String(err)));
}

// E3-SC1: o SALT e o token de integridade da fase 1 saíram do cliente e da documentação ativa (só em docs/**/_obsoleto)
try {
  const { readdirSync, statSync } = await import("fs");
  const walk = (rel) => {
    const abs = join(root, rel);
    if (!existsSync(abs)) return [];
    if (statSync(abs).isFile()) return [rel];
    return readdirSync(abs).flatMap((n) => (n === "_obsoleto" ? [] : walk(rel + "/" + n)));
  };
  const files = ["index.html", "feedback.html", "sw.js", ...walk("js"), ...walk("docs").filter(path => /\.(?:md|js|html|sql|txt)$/i.test(path))];
  const re = /8f3c2a1e9b4d7c6f|NaveSpace-score|integrity_token|ScoreIntegrity/;
  const hits = files.filter((f) => re.test(readText(f)));
  if (hits.length) hits.forEach((f) => fail("E3-SC1: SALT/token de integridade em " + f));
  else ok("E3-SC1: nenhum SALT/integrity_token/ScoreIntegrity em js/, index.html, sw.js e docs/ (fora _obsoleto) — " + files.length + " arquivos");
} catch (err) {
  fail("E3-SC1: " + (err.message || String(err)));
}

// Nunca inclui valores encontrados na saída de diagnóstico.
try {
  for (const file of ["sw.js", ...swFiles(swSrc).filter((path) => /\.(?:js|html|json|css)$/.test(path))]) {
    const src = readText(file);
    if (/sb_secret_[\w-]+|-----BEGIN (?:RSA |EC )?PRIVATE KEY-----/i.test(src)) fail("Credencial privada em " + file);
    for (const match of src.matchAll(/eyJ[\w-]+\.([\w-]+)\.[\w-]+/g)) {
      const payload = JSON.parse(Buffer.from(match[1], "base64url").toString());
      if (payload.role !== "anon") fail("JWT não público em " + file);
    }
  }
  ok("Verificação de credenciais privadas e de papéis dos JWTs no precache concluída");
} catch {
  fail("Erro ao verificar JWTs do precache");
}

// E3-SC7: integrity.js fora do index/sw/base; auth.js dentro dos três (T13 cobra o ?v= dele)
try {
  const base = JSON.parse(readText("tests/asset-versions.json"));
  const problems = [];
  if (existsSync(join(root, "js/integrity.js"))) problems.push("js/integrity.js ainda existe");
  if (/js\/integrity\.js/.test(indexHtml)) problems.push("index.html ainda carrega integrity.js");
  if (/js\/integrity\.js/.test(swSrc)) problems.push("sw.js ainda faz precache de integrity.js");
  if (base.files["js/integrity.js"]) problems.push("tests/asset-versions.json ainda lista integrity.js");
  if (!/<script src="js\/auth\.js\?v=\d+"><\/script>\s*<script src="js\/cloud\.js\?v=/.test(indexHtml)) problems.push("auth.js não está logo antes de cloud.js no index.html");
  if (!/"js\/auth\.js"/.test(swSrc)) problems.push("auth.js fora do precache do sw.js");
  if (!base.files["js/auth.js"]) problems.push("auth.js fora de tests/asset-versions.json");
  if (problems.length) problems.forEach((m) => fail("E3-SC7: " + m));
  else ok("E3-SC7: integrity.js removido (arquivo, index, sw, base) e auth.js no index antes do cloud.js, no sw e na base");
} catch (err) {
  fail("E3-SC7: " + (err.message || String(err)));
}

// E3-INT: o teste de integração existe, só aceita Supabase local e não carrega URL/chave de produção
try {
  const rel = "tests/e3-integration.mjs";
  if (!existsSync(join(root, rel))) throw new Error(rel + " não existe");
  const src = readText(rel);
  const problems = [];
  if (/sncenrdjoxbbzvlxyrcj|eyJ[A-Za-z0-9_-]{10,}/.test(src)) problems.push("contém URL ou chave de produção");
  if (!/SUPABASE_URL/.test(src) || !/SUPABASE_ANON_KEY/.test(src)) problems.push("não lê SUPABASE_URL/SUPABASE_ANON_KEY do ambiente");
  if (!/127\.0\.0\.1|localhost/.test(src) || !/só roda contra o Supabase local/.test(src)) problems.push("falta a trava de host local");
  if (/service_role|SERVICE_ROLE|sb_secret/.test(src)) problems.push("menciona chave de serviço");
  if (/writeFileSync\([^)]*js\//.test(src)) problems.push("escreve em js/ (o código de produção não pode mudar)");
  if (problems.length) problems.forEach((m) => fail("E3-INT: " + m));
  else ok("E3-INT: tests/e3-integration.mjs só local (trava de host), URL/anon por ambiente, sem chave de produção nem de serviço");
} catch (err) {
  fail("E3-INT: " + (err.message || String(err)));
}


function cap(p, ms) {
  return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("teste estourou " + ms + " ms")), ms))]);
}


// E3-FO2/FO3: resposta atrasada não aparece na partida seguinte; 2º SALVAR durante o envio não diz "já foi salva";
// recusa definitiva em pt-BR; start_run com rate_limit não fala de "sem conexão"
try {
  const problems = [];
  let resolveSubmit = null;
  const deferred = fakeSupabase();
  const handler = (url, o) => {
    if (/\/rest\/v1\/rpc\/submit_score$/.test(url)) {
      return new Promise((res) => {
        resolveSubmit = () =>
          res({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, score_id: 1, name: "Ana" }) });
      });
    }
    return deferred.handler(url, o);
  };
  const g = bootGame({
    storage: { "space-survivor-save-v3": JSON.stringify({ pilotId: "a1b2c3d4-e5f6-4789-a012-3456789abcde", name: "Ana" }) },
    fetchImpl: handler,
  });
  g.click("btn-enter");
  g.click("btn-survival");
  g.click("btn-ship-go");
  await settle();
  g.k("k.gameOver()");
  g.ctx.document.getElementById("over-name").value = "Ana";
  g.click("btn-save-score");
  await settle();
  if (String(g.ctx.document.getElementById("save-msg").textContent) !== "Salvando no ranking…") {
    problems.push("1º clique deveria mostrar Salvando…: " + g.ctx.document.getElementById("save-msg").textContent);
  }
  g.click("btn-save-score");
  await settle();
  const mid = String(g.ctx.document.getElementById("save-msg").textContent);
  if (/já foi salva/.test(mid)) problems.push("2º clique durante o envio não pode dizer que já foi salva: " + mid);
  if (!/Ainda enviando/.test(mid) && mid !== "Salvando no ranking…") problems.push("2º clique durante o envio: " + mid);
  // TENTAR DE NOVO e morrer de novo; só então a resposta antiga chega
  g.click("btn-retry");
  await settle();
  g.k("k.gameOver()");
  const before = String(g.ctx.document.getElementById("save-msg").textContent);
  if (typeof resolveSubmit !== "function") problems.push("o envio atrasado não foi capturado");
  else resolveSubmit();
  await settle(20);
  const after = String(g.ctx.document.getElementById("save-msg").textContent);
  if (/enviado ao ranking global/.test(after)) problems.push("resposta atrasada vazou para o game over seguinte: " + after);
  if (after !== before && after !== "") problems.push("mensagem do game over novo mudou com a resposta antiga: " + after);
  // recusa definitiva: 2º clique em pt-BR, sem a palavra "run"
  const fakeEnd = fakeSupabase({ submitPlan: [{ ok: false, reason: "too_fast" }] });
  const g3 = bootGame({
    storage: { "space-survivor-save-v3": JSON.stringify({ pilotId: "a1b2c3d4-e5f6-4789-a012-3456789abcde", name: "Ana" }) },
    fetchImpl: fakeEnd.handler,
  });
  g3.click("btn-enter");
  g3.click("btn-survival");
  g3.click("btn-ship-go");
  await settle();
  g3.k("k.gameOver()");
  g3.ctx.document.getElementById("over-name").value = "Ana";
  g3.click("btn-save-score");
  await settle();
  g3.click("btn-save-score");
  await settle();
  const again = String(g3.ctx.document.getElementById("save-msg").textContent);
  if (/\brun\b/i.test(again)) problems.push("mensagem de 2º clique ainda tem 'run': " + again);
  if (!/não pode mais ser enviada|já foi enviada/.test(again) && !/pontuação incompatível/.test(again)) {
    problems.push("2º clique após recusa definitiva: " + again);
  }
  if (/já foi enviada/.test(again) && /incompatível/.test(String(g3.ctx.document.getElementById("save-msg").textContent))) {
    /* unlikely both */
  }
  // se o 2º clique só repetiu o texto de recusa, também é aceitável desde que não diga "run";
  // o esperado é "Esta partida não pode mais ser enviada."
  if (!/Esta partida não pode mais ser enviada/.test(again)) problems.push("esperado 'Esta partida não pode mais ser enviada.', veio: " + again);
  // start_run rate_limit
  const fakeRl = fakeSupabase({ startFail: "rate_limit" });
  const g4 = bootGame({
    storage: { "space-survivor-save-v3": JSON.stringify({ pilotId: "a1b2c3d4-e5f6-4789-a012-3456789abcde", name: "Ana" }) },
    fetchImpl: fakeRl.handler,
  });
  g4.click("btn-enter");
  g4.click("btn-survival");
  g4.click("btn-ship-go");
  await settle();
  g4.k("k.gameOver()");
  g4.ctx.document.getElementById("over-name").value = "Ana";
  g4.click("btn-save-score");
  await settle();
  const rl = String(g4.ctx.document.getElementById("save-msg").textContent);
  if (/sem conexão/.test(rl)) problems.push("start_run com rate_limit não deveria falar de conexão: " + rl);
  if (!/Muitas partidas seguidas/.test(rl)) problems.push("faltou o aviso de muitas partidas: " + rl);
  if (problems.length) problems.forEach((m) => fail("E3-FO2/FO3 jogo: " + m));
  else ok("E3-FO2/FO3: resposta atrasada não vaza; 2º SALVAR espera o envio; recusa definitiva em pt-BR; start_run com limite não fala de conexão");
} catch (err) {
  fail("E3-FO2/FO3 jogo: " + (err.message || String(err)));
}

// E3-TIMEOUT / rede: 8–10 s (aqui 40 ms) viram "network"; 429 não queima a partida; 403 não força refresh; start_run tenta 1x se a rede cair
try {
  const problems = [];
  const hang = () => new Promise(() => {});
  const armTimers = (ctx) => {
    ctx.AbortController = AbortController;
    ctx.setTimeout = setTimeout;
    ctx.clearTimeout = clearTimeout;
  };
  // Auth: fetch que nunca resolve
  const a = authContext(hang);
  armTimers(a.ctx);
  if (vm.runInContext("typeof Auth.setNetworkTimeout", a.ctx) !== "function") throw new Error("Auth.setNetworkTimeout não existe");
  vm.runInContext("Auth.setNetworkTimeout(40)", a.ctx);
  const t0 = Date.now();
  const sOff = await cap(vm.runInContext("Auth.ensureSession()", a.ctx), 400);
  const d0 = Date.now() - t0;
  if (sOff !== null) problems.push("auth no timeout deveria devolver null");
  if (d0 < 20 || d0 > 300) problems.push("auth timeout fora da janela: " + d0 + " ms");
  // Cloud.submitRun e boards
  const { ctx } = cloudContext(hang);
  armTimers(ctx);
  if (vm.runInContext("typeof Cloud.setNetworkTimeout", ctx) !== "function") throw new Error("Cloud.setNetworkTimeout não existe");
  vm.runInContext("Auth.setNetworkTimeout(40); Cloud.setNetworkTimeout(40)", ctx);
  const RUN = "00000000-0000-4000-8000-000000000001";
  const t1 = Date.now();
  const sub = await cap(vm.runInContext(`Cloud.submitRun("${RUN}", { name: "Ana", score: 10, wave: 1, playSeconds: 20 })`, ctx), 400);
  const d1 = Date.now() - t1;
  if (!sub || sub.reason !== "network" || sub.final !== false) problems.push("submitRun no timeout: " + JSON.stringify(sub));
  if (d1 < 20 || d1 > 300) problems.push("submitRun timeout fora da janela: " + d1 + " ms");
  const t2 = Date.now();
  const brd = await cap(vm.runInContext("Cloud.boards()", ctx), 400);
  const d2 = Date.now() - t2;
  if (!brd || brd.ok !== false) problems.push("boards no timeout deveria ser ok:false: " + JSON.stringify(brd));
  if (d2 < 20 || d2 > 300) problems.push("boards timeout fora da janela: " + d2 + " ms");
  // 429 → rate_limit, não queima
  const fake429 = fakeSupabase({ submitPlan: [429] });
  const c429 = cloudContext(fake429.handler).ctx;
  const r429 = await vm.runInContext(`Cloud.submitRun("${RUN}", { name: "Ana", score: 10, wave: 1, playSeconds: 20 })`, c429);
  if (!r429 || r429.reason !== "rate_limit" || r429.final !== false) problems.push("429 deveria ser rate_limit não definitivo: " + JSON.stringify(r429));
  // 403 de RLS não força refresh
  const fake403 = fakeSupabase({ submitPlan: [403] });
  const c403 = cloudContext(fake403.handler).ctx;
  const r403 = await vm.runInContext(`Cloud.submitRun("${RUN}", { name: "Ana", score: 10, wave: 1, playSeconds: 20 })`, c403);
  if (fake403.st.refreshes !== 0) problems.push("403 não deveria forçar refresh (renovou " + fake403.st.refreshes + "x)");
  if (r403 && r403.reason === "network" && fake403.st.refreshes === 0) {
    /* ok: recusa HTTP sem renovar */
  } else if (r403 && r403.final === true && fake403.st.refreshes === 0) {
    /* also ok */
  }
  // start_run: rede cai na 1ª, ok na 2ª
  let starts = 0;
  const flaky = fakeSupabase();
  const orig = flaky.handler;
  const wrap = (url, o) => {
    if (/rpc\/start_run$/.test(url)) {
      starts += 1;
      if (starts === 1) return Promise.reject(new TypeError("offline"));
    }
    return orig(url, o);
  };
  const cFlake = cloudContext(wrap).ctx;
  const id = await vm.runInContext('Cloud.startRun("lanca")', cFlake);
  if (starts !== 2 || !id) problems.push("start_run deveria tentar 1x de novo na queda de rede (tentativas=" + starts + ", id=" + id + ")");
  // start_run rate_limit não repete e guarda o motivo
  const cRl = cloudContext(fakeSupabase({ startFail: "rate_limit" }).handler).ctx;
  const idRl = await vm.runInContext('Cloud.startRun("lanca")', cRl);
  const why = vm.runInContext("typeof Cloud.startReason === 'function' ? Cloud.startReason() : ''", cRl);
  if (idRl !== null) problems.push("start_run com rate_limit deveria devolver null");
  if (why !== "rate_limit") problems.push("Cloud.startReason deveria ser rate_limit, veio " + JSON.stringify(why));
  if (problems.length) problems.forEach((m) => fail("E3-TIMEOUT: " + m));
  else ok("E3-TIMEOUT: fetch parado cai em 40 ms como network; 429 não queima a partida; 403 não renova token; start_run tenta 1x na rede e guarda rate_limit");
} catch (err) {
  fail("E3-TIMEOUT: " + (err.message || String(err)));
}


// E3-FO4: sync/pull de pilots não enviam nem gravam next_stage, campaign_score e cleared (progresso da História fica local)
try {
  const problems = [];
  const src = readText("js/cloud.js");
  if (/next_stage|campaign_score/.test(src)) problems.push("cloud.js ainda menciona next_stage/campaign_score");
  const posts = [];
  const fake = fakeSupabase();
  const handler = (url, o) => {
    if (/\/rest\/v1\/pilots/.test(url) && o && String(o.method || "GET").toUpperCase() === "POST") {
      posts.push(JSON.parse(o.body || "{}"));
      return jsonRes(200, []);
    }
    if (/\/rest\/v1\/pilots/.test(url)) {
      return jsonRes(200, [{ id: UID_A, name: "Ana", ship_id: "dardo", next_stage: 8, campaign_score: 999999, cleared: 8, options: {} }]);
    }
    return fake.handler(url, o);
  };
  const { ctx } = cloudContext(handler);
  ctx.setTimeout = setTimeout;
  ctx.clearTimeout = clearTimeout;
  vm.runInContext('Save.setName("Ana"); Save.saveStory({ nextStage: 4, campaignScore: 123456, cleared: 3 });', ctx);
  await vm.runInContext("Auth.ensureSession()", ctx);
  vm.runInContext("Cloud.sync()", ctx);
  await new Promise((r) => setTimeout(r, 500));
  if (!posts.length) problems.push("Cloud.sync não enviou o perfil");
  else {
    const body = posts[0];
    for (const k of ["next_stage", "campaign_score", "cleared"]) {
      if (Object.prototype.hasOwnProperty.call(body, k)) problems.push("sync ainda envia " + k + "=" + body[k]);
    }
  }
  const storyBefore = JSON.parse(vm.runInContext("JSON.stringify(Save.load().story)", ctx));
  await vm.runInContext("Cloud.pull()", ctx);
  const storyAfter = JSON.parse(vm.runInContext("JSON.stringify(Save.load().story)", ctx));
  if (JSON.stringify(storyBefore) !== JSON.stringify(storyAfter)) {
    problems.push("pull alterou o progresso da História: " + JSON.stringify(storyBefore) + " → " + JSON.stringify(storyAfter));
  }
  const ship = vm.runInContext("Save.load().shipId", ctx);
  if (ship !== "dardo") problems.push("pull deveria continuar aplicando a nave (" + ship + ")");
  if (problems.length) problems.forEach((m) => fail("E3-FO4 pilots: " + m));
  else ok("E3-FO4: sync/pull de pilots não levam next_stage/campaign_score/cleared; a História local fica intacta");
} catch (err) {
  fail("E3-FO4 pilots: " + (err.message || String(err)));
}

// E3-BR1: start_run só repete e fala "network" em falha real de rede; HTTP 4xx (mesmo sem JSON) leva o motivo certo e não fala "sem conexão"
try {
  const problems = [];
  const cases = [
    [400, "rejected"],
    [403, "rejected"],
    [404, "rejected"],
    [429, "rate_limit"],
  ];
  for (const [status, reason] of cases) {
    const fake = fakeSupabase();
    const handler = (url, o) => {
      if (/\/rest\/v1\/rpc\/start_run$/.test(url)) return textRes(status, "nope");
      return fake.handler(url, o);
    };
    const { ctx, log } = cloudContext(handler);
    const id = await vm.runInContext('Cloud.startRun("lanca")', ctx);
    const why = vm.runInContext("Cloud.startReason()", ctx);
    const starts = log.fetches.filter((u) => /rpc\/start_run$/.test(u)).length;
    if (id !== null) problems.push(status + ": deveria devolver null (id=" + id + ")");
    if (why !== reason) problems.push(status + ": startReason=" + JSON.stringify(why) + " (esperado " + reason + ")");
    if (starts !== 1) problems.push(status + ": repetiu start_run (" + starts + " chamadas)");
  }
  {
    let n = 0;
    const fake = fakeSupabase();
    const handler = (url, o) => {
      if (/\/rest\/v1\/rpc\/start_run$/.test(url)) {
        n += 1;
        return textRes(503, "unavailable");
      }
      return fake.handler(url, o);
    };
    const { ctx } = cloudContext(handler);
    await vm.runInContext('Cloud.startRun("lanca")', ctx);
    const why = vm.runInContext("Cloud.startReason()", ctx);
    if (n !== 2) problems.push("503 deveria tentar de novo (chamadas=" + n + ")");
    if (why !== "network") problems.push("503 deveria ser network, veio " + JSON.stringify(why));
  }
  {
    const fake = fakeSupabase();
    const handler = (url, o) => {
      if (/\/rest\/v1\/rpc\/start_run$/.test(url)) return textRes(429, "rate limited");
      return fake.handler(url, o);
    };
    const g = bootGame({
      storage: { "space-survivor-save-v3": JSON.stringify({ pilotId: "a1b2c3d4-e5f6-4789-a012-3456789abcde", name: "Ana" }) },
      fetchImpl: handler,
    });
    g.click("btn-enter");
    g.click("btn-survival");
    g.click("btn-ship-go");
    await settle();
    g.k("k.gameOver()");
    g.ctx.document.getElementById("over-name").value = "Ana";
    g.click("btn-save-score");
    await settle();
    const msg = String(g.ctx.document.getElementById("save-msg").textContent);
    if (/sem conexão/.test(msg)) problems.push("HTTP 429 no start_run falou de conexão: " + msg);
    if (!/Muitas partidas seguidas/.test(msg)) problems.push("HTTP 429 no start_run: " + msg);
  }
  {
    const fake = fakeSupabase();
    const handler = (url, o) => {
      if (/\/rest\/v1\/rpc\/start_run$/.test(url)) return textRes(403, "forbidden");
      return fake.handler(url, o);
    };
    const g = bootGame({
      storage: { "space-survivor-save-v3": JSON.stringify({ pilotId: "a1b2c3d4-e5f6-4789-a012-3456789abcde", name: "Ana" }) },
      fetchImpl: handler,
    });
    g.click("btn-enter");
    g.click("btn-survival");
    g.click("btn-ship-go");
    await settle();
    g.k("k.gameOver()");
    g.ctx.document.getElementById("over-name").value = "Ana";
    g.click("btn-save-score");
    await settle();
    const msg = String(g.ctx.document.getElementById("save-msg").textContent);
    if (/sem conexão/.test(msg)) problems.push("HTTP 403 no start_run falou de conexão: " + msg);
    if (!/Nuvem recusou/.test(msg)) problems.push("HTTP 403 no start_run deveria recusar sem falar de conexão: " + msg);
  }
  if (problems.length) problems.forEach((m) => fail("E3-BR1 start_run 4xx: " + m));
  else ok("E3-BR1: start_run em HTTP 400/403/404/429 (corpo não JSON) não repete e guarda o motivo certo; só rede/5xx repetem; o jogo não diz 'sem conexão'");
} catch (err) {
  fail("E3-BR1 start_run 4xx: " + (err.message || String(err)));
}

// E3-BR4/S2: publishRankEntry devolve reason; depois de rate_limit, o 2º clique em menos de 4 s não reenvia e pede para esperar
try {
  const problems = [];
  const fake = fakeSupabase({ submitPlan: [{ ok: false, reason: "rate_limit" }, { ok: true }] });
  const g = bootGame({
    storage: { "space-survivor-save-v3": JSON.stringify({ pilotId: "a1b2c3d4-e5f6-4789-a012-3456789abcde", name: "Ana" }) },
    fetchImpl: fake.handler,
  });
  g.click("btn-enter");
  g.click("btn-survival");
  g.click("btn-ship-go");
  await settle();
  g.k("k.gameOver()");
  g.ctx.document.getElementById("over-name").value = "Ana";
  g.click("btn-save-score");
  await settle();
  const first = String(g.ctx.document.getElementById("save-msg").textContent);
  if (!/Muitos envios seguidos/.test(first)) problems.push("1º clique rate_limit: " + first);
  const n1 = fake.st.submits.length;
  if (n1 !== 1) problems.push("1º clique deveria enviar 1x (veio " + n1 + ")");
  g.click("btn-save-score");
  await settle();
  const second = String(g.ctx.document.getElementById("save-msg").textContent);
  if (fake.st.submits.length !== n1) problems.push("2º clique após rate_limit reenviou (submits " + n1 + "→" + fake.st.submits.length + ")");
  if (!/Aguarde uns segundos/.test(second)) problems.push("2º clique após rate_limit deveria pedir espera: " + second);
  if (problems.length) problems.forEach((m) => fail("E3-BR4/S2 espera rate_limit: " + m));
  else ok("E3-BR4/S2: depois de rate_limit, o 2º clique em menos de 4 s não reenvia e mostra 'Aguarde uns segundos'");
} catch (err) {
  fail("E3-BR4/S2 espera rate_limit: " + (err.message || String(err)));
}

// E3-BR2: espera de signup maior que 15 min, ou marcada num futuro absurdo, conta como vencida (relógio que voltou)
try {
  const problems = [];
  const signupOk = (url) =>
    url.endsWith("/auth/v1/signup")
      ? jsonRes(200, { access_token: "AT1", refresh_token: "RT1", expires_in: 3600, user: { id: UID_A, is_anonymous: true } })
      : jsonRes(500, null);
  let a = authContext(signupOk);
  vm.runInContext('localStorage.setItem("nave-auth-backoff-v1", JSON.stringify({ until: Date.now() + 840000, step: 2 }))', a.ctx);
  const still = await vm.runInContext("Auth.ensureSession()", a.ctx);
  if (still !== null) problems.push("espera de 14 min deveria continuar bloqueando");
  if (a.log.calls.length) problems.push("espera de 14 min não deveria chamar signup");
  const futures = [
    ["16min", "Date.now() + 960000"],
    ["24h", "Date.now() + 86400000"],
    ["2100", "Date.parse('2100-01-01T00:00:00Z')"],
  ];
  for (const [label, expr] of futures) {
    a = authContext(signupOk);
    vm.runInContext('localStorage.setItem("nave-auth-backoff-v1", JSON.stringify({ until: ' + expr + ', step: 2 }))', a.ctx);
    const s = await vm.runInContext("Auth.ensureSession()", a.ctx);
    if (!s || s.access_token !== "AT1") problems.push(label + ": espera absurda deveria ser tratada como vencida");
    if (a.log.calls.length !== 1) problems.push(label + ": esperado 1 signup, veio " + a.log.calls.length);
  }
  if (problems.length) problems.forEach((m) => fail("E3-BR2 teto da espera: " + m));
  else ok("E3-BR2: espera de signup > 15 min ou num futuro absurdo é tratada como vencida; 14 min ainda bloqueia");
} catch (err) {
  fail("E3-BR2 teto da espera: " + (err.message || String(err)));
}

// E3-S9: nome inválido no menu e no game over mostra aviso curto e não grava nem envia esse nome
try {
  const problems = [];
  const fake = fakeSupabase();
  const g = bootGame({
    storage: { "space-survivor-save-v3": JSON.stringify({ pilotId: "a1b2c3d4-e5f6-4789-a012-3456789abcde", name: "Ana" }) },
    fetchImpl: fake.handler,
  });
  g.click("btn-enter");
  g.ctx.document.getElementById("pilot-name").value = "<b>oi</b>";
  g.fire("pilot-name", "change");
  const hintEl = g.ctx.document.getElementById("name-hint");
  const hint = hintEl ? String(hintEl.textContent) : "";
  if (!hintEl) problems.push("falta o aviso #name-hint no menu");
  else if (!/Use 1 a 16 letras/.test(hint)) problems.push("menu com nome inválido: " + JSON.stringify(hint));
  const kept = vm.runInContext("Save.load().name", g.ctx);
  if (kept !== "Ana") problems.push("menu: nome inválido alterou o gravado: " + JSON.stringify(kept));
  g.ctx.document.getElementById("pilot-name").value = "Ana";
  g.fire("pilot-name", "change");
  const cleared = hintEl ? String(hintEl.textContent) : "x";
  if (cleared) problems.push("aviso do menu deveria sumir com nome válido: " + JSON.stringify(cleared));
  g.click("btn-survival");
  g.click("btn-ship-go");
  await settle();
  g.k("k.gameOver()");
  g.ctx.document.getElementById("over-name").value = "Zé <3";
  g.click("btn-save-score");
  await settle();
  const msg = String(g.ctx.document.getElementById("save-msg").textContent);
  if (!/Use 1 a 16 letras/.test(msg)) problems.push("game over com nome inválido: " + msg);
  if (fake.st.submits.length) problems.push("game over enviou submit_score com nome inválido (" + fake.st.submits.length + ")");
  const stillName = vm.runInContext("Save.load().name", g.ctx);
  if (stillName !== "Ana") problems.push("game over: nome inválido alterou o gravado: " + JSON.stringify(stillName));
  if (problems.length) problems.forEach((m) => fail("E3-S9 nome inválido: " + m));
  else ok("E3-S9: nome inválido no menu e no game over mostra aviso curto, mantém o nome anterior e não envia");
} catch (err) {
  fail("E3-S9 nome inválido: " + (err.message || String(err)));
}


// E4-B1: nenhuma nave morre de vida cheia com um kamikaze (explosão ou contato em voo)
try {
  const problems = [];
  const strikeSrc = gameFnSource("strike");
  const resolveSrc = gameFnSource("resolveSpentDrones");
  const hit = (shipId, kind) => {
    const ctx = freshGameContext();
    Object.assign(ctx, { combo: 0, comboTime: 0, shake: 0, remote: null, blastRings: [] });
    vm.runInContext(readText("js/game/game-collide.js"), ctx, { filename: "js/game/game-collide.js" });
    return JSON.parse(
      vm.runInContext(
        `(() => {
          const burst = () => {};
          const rumble = () => {};
          const comboTimerMax = () => 3;
          const linkHost = () => false;
          ${strikeSrc}
          ${resolveSrc}
          player = new Player(600, 400, "${shipId}");
          const hp0 = player.hp;
          if ("${kind}" === "blast") {
            strike(player, typeof KAMIKAZE_BLAST_DMG !== "undefined" ? KAMIKAZE_BLAST_DMG : 0);
          } else {
            bossDrones = [];
            const dr = new BossDrone(900, 400, "kamikaze", { x: 300, y: 400 });
            dr.x = 610; dr.y = 400;
            bossDrones.push(dr);
            GameBridge = { k: new Proxy({
              getBullets: () => [], getRocks: () => [], getEnemies: () => [], getBosses: () => [], getPowers: () => [],
              getPlayer: () => player, getRemote: () => null, getMegaBoss: () => null, getBossState: () => "FIGHT",
              getBossDrones: () => bossDrones, getMode: () => "survival", getStageId: () => 1, getBossPhase: () => false,
              caps: () => ({ rockMax: 10 }), linkHost, strike, burst, resolveSpentDrones,
            }, { get: (o, k) => (k in o ? o[k] : () => {}) }) };
            GameCollide.run();
          }
          const mul = (shipPerks("${shipId}").incomingDmgMul || 1);
          return JSON.stringify({ hp0, hp: player.hp, lost: hp0 - player.hp, dead: player.hp <= 0, dmg: KAMIKAZE_BLAST_DMG, mul });
        })()`,
        ctx
      )
    );
  };
  for (const id of ["lanca", "dardo", "bastiao"]) {
    for (const kind of ["blast", "contact"]) {
      const r = hit(id, kind);
      if (r.dead) problems.push(id + " " + kind + " morreu de vida cheia (HP " + r.hp0 + "→" + r.hp + ")");
      if (!(r.lost > 0)) problems.push(id + " " + kind + " não levou dano");
    }
  }
  const dardo = hit("dardo", "blast");
  if (dardo.hp0 !== 60) problems.push("Dardo deveria ter 60 HP (tem " + dardo.hp0 + ")");
  if (Math.abs(dardo.lost - 36) > 1e-6) problems.push("Dardo na explosão deveria perder 36 HP, perdeu " + dardo.lost);
  const dardoC = hit("dardo", "contact");
  if (Math.abs(dardoC.lost - 36) > 1e-6) problems.push("Dardo no contato deveria perder 36 HP (mesmo dano da explosão), perdeu " + dardoC.lost);
  if (problems.length) problems.forEach((m) => fail("E4-B1 kamikaze vida cheia: " + m));
  else ok("E4-B1: Lança, Dardo e Bastião sobrevivem a um kamikaze de vida cheia (explosão e contato); Dardo 60→24");
} catch (err) {
  fail("E4-B1 kamikaze vida cheia: " + (err.message || String(err)));
}

// E4-B2: cards das naves derivados dos stats (Bastião 550 ms / 26; Dardo 60 HP, ×1,5, 4 de dano)
try {
  const problems = [];
  const ctx = freshGameContext();
  if (vm.runInContext("typeof shipBlurb", ctx) !== "function") problems.push("shipBlurb não existe (card ainda é texto fixo)");
  const roster = JSON.parse(
    vm.runInContext(
      `JSON.stringify(SHIP_ROSTER.map((s) => ({
        id: s.id, fireRateMs: s.fireRateMs, bulletDmg: s.bulletDmg, shots: s.shots, gap: s.gap, hp: s.hp,
        blurb: typeof shipBlurb === "function" ? shipBlurb(s) : s.blurb,
      })))`,
      ctx
    )
  );
  for (const s of roster) {
    const text = String(s.blurb || "");
    if (!text.includes(String(s.fireRateMs))) problems.push(s.id + ": card não mostra fireRateMs " + s.fireRateMs + " (" + text + ")");
    if (!text.includes(String(s.bulletDmg))) problems.push(s.id + ": card não mostra bulletDmg " + s.bulletDmg + " (" + text + ")");
  }
  const b = roster.find((s) => s.id === "bastiao");
  if (!b || b.fireRateMs !== 550 || b.bulletDmg !== 26 || Math.abs(b.gap - 0.55) > 1e-9) {
    problems.push("Bastião stats deveriam ser 550 ms / 26 / gap 0,55: " + JSON.stringify(b));
  }
  if (b && /600 ms|, 10 dano/.test(String(b.blurb))) problems.push("card do Bastião ainda tem os números velhos: " + b.blurb);
  const derived = vm.runInContext(
    `(() => {
      if (typeof shipBlurb !== "function") return null;
      const s = Object.assign({}, shipById("bastiao"), { fireRateMs: 999, bulletDmg: 7 });
      return shipBlurb(s);
    })()`,
    ctx
  );
  if (derived == null) problems.push("shipBlurb não deriva o texto dos stats");
  else if (!String(derived).includes("999") || !String(derived).includes("7")) problems.push("shipBlurb não deriva dos stats: " + derived);
  const paint = readText("js/game.js");
  if (!/shipBlurb\s*\(\s*ship\s*\)/.test(paint)) problems.push("paintShips não usa shipBlurb(ship) no card");
  const d = roster.find((s) => s.id === "dardo");
  if (!d || d.hp !== 60 || d.bulletDmg !== 4) problems.push("Dardo stats deveriam ser 60 HP / 4 de dano: " + JSON.stringify(d));
  const mul = vm.runInContext("shipPerks('dardo').incomingDmgMul", ctx);
  if (mul !== 1.5) problems.push("Dardo incomingDmgMul deveria ser 1,5 (é " + mul + ")");
  if (problems.length) problems.forEach((m) => fail("E4-B2 cards/naves: " + m));
  else ok("E4-B2: cards derivados dos stats; Bastião 550 ms / 26; Dardo 60 HP, ×1,5, 4 de dano");
} catch (err) {
  fail("E4-B2 cards/naves: " + (err.message || String(err)));
}

// E4-B3: o corpo do mega só dá dano no estado FIGHT (nada na INTRO)
try {
  const problems = [];
  const strikeSrc = gameFnSource("strike");
  const resolveSrc = gameFnSource("resolveSpentDrones");
  const touch = (state, inactive = false, unarmed = false) => {
    const ctx = freshGameContext();
    Object.assign(ctx, { combo: 0, comboTime: 0, shake: 0, remote: null, blastRings: [] });
    vm.runInContext(readText("js/game/game-collide.js"), ctx, { filename: "js/game/game-collide.js" });
    return JSON.parse(
      vm.runInContext(
        `(() => {
          const burst = () => {};
          const rumble = () => {};
          const comboTimerMax = () => 3;
          const linkHost = () => false;
          ${strikeSrc}
          ${resolveSrc}
          player = new Player(640, 360, "lanca");
          const mega = { x: 640, y: 360, r: 80 };
          if (${inactive}) mega.alive = false;
          if (${unarmed}) mega.hazardsArmed = () => false;
          GameBridge = { k: new Proxy({
            getBullets: () => [], getRocks: () => [], getEnemies: () => [], getBosses: () => [], getPowers: () => [],
            getPlayer: () => player, getRemote: () => null, getMegaBoss: () => mega, getBossState: () => "${state}",
            getBossDrones: () => [], getMode: () => "survival", getStageId: () => 1, getBossPhase: () => false,
            caps: () => ({ rockMax: 10 }), linkHost, strike, burst, resolveSpentDrones,
          }, { get: (o, k) => (k in o ? o[k] : () => {}) }) };
          const hp0 = player.hp;
          GameCollide.run();
          return JSON.stringify({ hp0, hp: player.hp, lost: hp0 - player.hp });
        })()`,
        ctx
      )
    );
  };
  const intro = touch("INTRO");
  const fight = touch("FIGHT");
  const outro = touch("OUTRO");
  if (intro.lost !== 0) problems.push("INTRO não deveria dar dano de corpo (perdeu " + intro.lost + ")");
  if (!(fight.lost > 0)) problems.push("FIGHT deveria dar dano de corpo (perdeu " + fight.lost + ")");
  if (outro.lost !== 0) problems.push("OUTRO não deveria dar dano de corpo (perdeu " + outro.lost + ")");
  if (touch("FIGHT", true).lost || touch("FIGHT", false, true).lost) problems.push("corpo inativo ou desarmado causou dano");
  if (problems.length) problems.forEach((m) => fail("E4-B3 corpo do mega: " + m));
  else ok("E4-B3: corpo do mega só dá dano no FIGHT (INTRO e OUTRO sem dano)");
} catch (err) {
  fail("E4-B3 corpo do mega: " + (err.message || String(err)));
}

// E4-B4: radiação da Órbita arma em 1,5 s, sobe em 0,5 s, DPS 14+5·F
try {
  const problems = [];
  const ctx = freshGameContext();
  const r = JSON.parse(
    vm.runInContext(
      `(() => {
        const W = 1280, H = 720, dt = 1 / 60;
        const o = new OrbitaMega(W / 2, H * 0.48, { survivalMode: true });
        o.initArena(W, H);
        o.x = W / 2; o.y = H * 0.48;
        const ship = () => ({ x: o.x, y: o.y, r: 14, hp: 100, iframes: 0 });
        const a = ship();
        o.fightT = 0;
        o.applyHazards(dt, W, H, a, null);
        const beforeArm = a.hp;
        const b = ship();
        o.fightT = 1.49;
        o.applyHazards(dt, W, H, b, null);
        const at149 = b.hp;
        const c = ship();
        o.fightT = 1.5;
        o.applyHazards(dt, W, H, c, null);
        const firstTick = 100 - c.hp;
        const d = ship();
        o.fightT = 1.5;
        d._orbRadT = 0.5;
        o.applyHazards(dt, W, H, d, null);
        const fullTick = 100 - d.hp;
        const dpsF1 = o.radiationDps({ x: o.x, y: o.y, r: 14 }, 0);
        return JSON.stringify({ beforeArm, at149, firstTick, fullTick, dpsF1, fightT: o.fightT });
      })()`,
      ctx
    )
  );
  if (r.beforeArm !== 100) problems.push("radiação com fightT=0 deveria estar desarmada (HP " + r.beforeArm + ")");
  if (r.at149 !== 100) problems.push("radiação com fightT=1,49 s ainda deveria estar desarmada (HP " + r.at149 + ")");
  if (!(r.firstTick > 0 && r.firstTick < r.fullTick - 1e-9)) {
    problems.push("depois de 1,5 s a rampa de 0,5 s deveria começar abaixo do DPS cheio (1º tique " + r.firstTick + ", cheio " + r.fullTick + ")");
  }
  if (Math.abs(r.dpsF1 - 24.7) > 0.05) problems.push("DPS no centro em F1 deveria ser 14+5 * 1,3 = 24,7 (veio " + r.dpsF1 + ")");
  if (problems.length) problems.forEach((m) => fail("E4-B4 radiação Órbita: " + m));
  else ok("E4-B4: radiação da Órbita arma em 1,5 s, sobe em 0,5 s e usa 14+5·F (24,7 HP/s no centro em F1)");
} catch (err) {
  fail("E4-B4 radiação Órbita: " + (err.message || String(err)));
}

// E4-B5: escala de HP dos megas 0,70+0,03·(w−1) e reparo do Titan 15 % / 16 s
try {
  const problems = [];
  const ctx = freshGameContext();
  const r = JSON.parse(
    vm.runInContext(
      `(() => {
        SurvivalMega.startEncounter();
        const t = SurvivalMega.createInstance("titan", 640, 200, 0, 1280, 720, 12);
        const heal = new BossDrone(0, 0, "repair", t);
        return JSON.stringify({ core: t.maxCoreHp, healPct: heal.healPct });
      })()`,
      ctx
    )
  );
  if (r.core !== 577) problems.push("Titan w12 deveria ter núcleo 577 (veio " + r.core + ")");
  if (r.healPct !== 0.15) problems.push("reparo do Titan deveria curar 15 % (healPct=" + r.healPct + ")");
  const src = readText("js/game.js");
  if (!/bossDroneTimer\s*=\s*16\s*;/.test(src)) problems.push("intervalo dos drones de reparo deveria ser 16 s");
  if (/bossDroneTimer\s*=\s*12\s*;/.test(src)) problems.push("bossDroneTimer = 12 ainda está no game.js");
  if (problems.length) problems.forEach((m) => fail("E4-B5 HP/reparo: " + m));
  else ok("E4-B5: Titan w12 com núcleo 577 (escala 0,70+0,03·(w−1)); reparo 15 % a cada 16 s");
} catch (err) {
  fail("E4-B5 HP/reparo: " + (err.message || String(err)));
}

// E4-B6: Órbita — leque 3/4/5, recarga 2,6/2,2 s, nós com 90 HP
try {
  const problems = [];
  const ctx = freshGameContext();
  const r = JSON.parse(
    vm.runInContext(
      `(() => {
        const W = 1280, H = 720;
        const o = new OrbitaMega(W / 2, H * 0.48, { survivalMode: true });
        o.initArena(W, H);
        const nodeHp = o.weakSpots.map((s) => [s.hp, s.maxHp]);
        const counts = {};
        const spawned = [];
        const orig = spawnPooledBullet;
        spawnPooledBullet = function (bullets, x, y, a, spd, friendly, color, dmg) {
          spawned.push(1);
          return orig(bullets, x, y, a, spd, friendly, color, dmg);
        };
        const fan = (ph, follow) => {
          spawned.length = 0;
          o.survivalPhase = ph;
          o.fireNodePattern(o.weakSpots[0], [], { x: o.x, y: o.y + 200, vx: 0, vy: 0 }, follow);
          return spawned.length;
        };
        counts.f1 = fan(1, false);
        counts.f2 = fan(2, false);
        counts.f3 = fan(3, false);
        counts.follow = fan(2, true);
        spawnPooledBullet = orig;
        return JSON.stringify({ nodeHp, counts, nodeN: o.weakSpots.length });
      })()`,
      ctx
    )
  );
  if (!r.nodeHp.every((p) => p[0] === 90 && p[1] === 90) || r.nodeN !== 8) {
    problems.push("nós deveriam ter 90 HP (8 nós): " + JSON.stringify(r.nodeHp));
  }
  if (r.counts.f1 !== 3 || r.counts.f2 !== 4 || r.counts.f3 !== 5 || r.counts.follow !== 3) {
    problems.push("leque F1/F2/F3/follow deveria ser 3/4/5/3: " + JSON.stringify(r.counts));
  }
  const src = readText("js/megaboss/megaboss-orbita.js");
  if (!/survivalPhase\s*>=\s*3\s*\?\s*2\.2\s*:\s*2\.6/.test(src)) problems.push("recarga dos nós deveria ser 2,6 / 2,2 s");
  if (!/Math\.random\(\)\s*<\s*0\.3/.test(src)) problems.push("repique deveria ser 30 %");
  if (problems.length) problems.forEach((m) => fail("E4-B6 Órbita densidade: " + m));
  else ok("E4-B6: Órbita com leque 3/4/5, recarga 2,6/2,2 s, repique 30 % e nós de 90 HP");
} catch (err) {
  fail("E4-B6 Órbita densidade: " + (err.message || String(err)));
}

// E4-B7: fase final ativa no Prisma (anel 12+3) e na Órbita (salvo central sem nós)
try {
  const problems = [];
  const ctx = freshGameContext();
  const r = JSON.parse(
    vm.runInContext(
      `(() => {
        const W = 1280, H = 720, dt = 1 / 60;
        const openFinal = (boss) => {
          SurvivalMega.startEncounter();
          boss.survivalMode = true;
          for (let ph = 1; ph <= 3; ph++) {
            const spots = boss.weakSpots || boss.subCores || [];
            for (const s of spots) { s.alive = false; s.hp = 0; }
            SurvivalMega.onAllVitalsDown(boss);
            for (let i = 0; i < (SurvivalMega.VULN_SEC + 0.05) * 60; i++) SurvivalMega.tickPhase(dt, boss);
          }
        };
        const prisma = SurvivalMega.createInstance("prisma", W / 2, H * 0.3, 0, W, H, 24);
        openFinal(prisma);
        if (typeof prisma.onFightStart === "function") prisma.onFightStart();
        prisma.currentPattern = "IDLE";
        prisma.patternTimer = 0;
        const pBullets = [];
        prisma.updateFight(dt, W, H, { x: W / 2, y: H * 0.8, vx: 0, vy: 0 }, pBullets, null);
        const orb = SurvivalMega.createInstance("orbita", W / 2, H * 0.48, 0, W, H, 36);
        openFinal(orb);
        for (const s of orb.weakSpots) { s.alive = false; s.hp = 0; }
        orb.salvoTimer = 0;
        const oBullets = [];
        orb.updateFight(dt, W, H, { x: W / 2, y: H * 0.8, vx: 0, vy: 0, hp: 100, maxHp: 100 }, oBullets, null);
        for (let i = 0; i < 43; i++) orb.updateFight(dt, W, H, { x: W / 2, y: H * 0.8, vx: 0, vy: 0, hp: 100, maxHp: 100 }, oBullets, null);
        return JSON.stringify({
          final: SurvivalMega.isFinalOpen(),
          prismaN: pBullets.length,
          orbN: oBullets.length,
          prismaTimer: prisma.patternTimer,
        });
      })()`,
      ctx
    )
  );
  if (!r.final) problems.push("isFinalOpen deveria ser verdadeiro no teste");
  if (r.prismaN !== 15) problems.push("Prisma na fase final deveria disparar 12+3=15 balas (veio " + r.prismaN + ")");
  if (r.orbN !== 17) problems.push("Órbita na fase final deveria disparar o salvo central (17 balas; veio " + r.orbN + ")");
  if (problems.length) problems.forEach((m) => fail("E4-B7 fase final: " + m));
  else ok("E4-B7: fase final do Prisma dispara anel 12+3 e a da Órbita mantém o salvo central sem nós");
} catch (err) {
  fail("E4-B7 fase final: " + (err.message || String(err)));
}


// E4-F1: hitboxes novas — acerta dentro e erra fora da borda (círculo ou cápsula)
try {
  const problems = [];
  const ctx = freshGameContext();
  const r = JSON.parse(
    vm.runInContext(
      `(() => {
        const edge = (ship, dx, dy, cr, inside) => {
          const hx = ship.x + dx, hy = ship.y + dy;
          const hit = circleHitsShip(hx, hy, cr, ship);
          return { hit, expect: inside };
        };
        const lanca = new Player(400, 300, "lanca");
        lanca.aim = 0;
        const dardo = new Player(400, 300, "dardo");
        dardo.aim = 0;
        const bastiao = new Player(400, 300, "bastiao");
        const chaser = new Enemy(0, 0, "chaser", 1);
        const shooter = new Enemy(0, 0, "shooter", 1);
        const orbit = new Enemy(0, 0, "orbit", 1);
        const swarm = new Enemy(0, 0, "swarm", 1);
        const hunter = new Boss(0, 0, "mini_hunter");
        const cruiser = new Boss(0, 0, "cruiser");
        const titan = new MegaBoss(0, 0, { survivalMode: true });
        const prisma = new PrismaMega(0, 0, { survivalMode: true });
        const orbita = new OrbitaMega(0, 0, { survivalMode: true });
        const eps = 0.4;
        const cases = [];
        // Lança círculo r=16 (desenho continua r=14)
        cases.push(["lanca.r", lanca.r, 14]);
        cases.push(["lanca.hitR", lanca.hitR, 16]);
        cases.push(["lanca dentro", circleHitsShip(lanca.x + 16 - eps, lanca.y, 0, lanca), true]);
        cases.push(["lanca fora", circleHitsShip(lanca.x + 16 + eps, lanca.y, 0, lanca), false]);
        // Dardo cápsula: semi-eixo 14 × 6 (halfLen 8 + r 6)
        cases.push(["dardo.r", dardo.r, 10]);
        cases.push(["dardo.shape", dardo.hitShape, "capsule"]);
        cases.push(["dardo ponta dentro", circleHitsShip(dardo.x + 14 - eps, dardo.y, 0, dardo), true]);
        cases.push(["dardo ponta fora", circleHitsShip(dardo.x + 14 + eps, dardo.y, 0, dardo), false]);
        cases.push(["dardo lado dentro", circleHitsShip(dardo.x, dardo.y + 6 - eps, 0, dardo), true]);
        cases.push(["dardo lado fora", circleHitsShip(dardo.x, dardo.y + 6 + eps, 0, dardo), false]);
        // O círculo antigo r=10 acertaria este ponto lateral; a cápsula não.
        cases.push(["dardo não é círculo 10", circleHitsShip(dardo.x, dardo.y + 8, 0, dardo), false]);
        cases.push(["bastiao.r", bastiao.r, 21]);
        cases.push(["bastiao.hitR", bastiao.hitR, 23]);
        cases.push(["bastiao dentro", circleHitsShip(bastiao.x + 23 - eps, bastiao.y, 0, bastiao), true]);
        cases.push(["bastiao fora", circleHitsShip(bastiao.x + 23 + eps, bastiao.y, 0, bastiao), false]);
        cases.push(["chaser", hitRadius(chaser), 11]);
        cases.push(["shooter", hitRadius(shooter), 11]);
        cases.push(["orbit", hitRadius(orbit), 22]);
        cases.push(["swarm", hitRadius(swarm), 12]);
        cases.push(["chaser dentro", circlesHit(0, 0, 0, 0, 11 - eps, hitRadius(chaser)), true]);
        cases.push(["chaser fora", circlesHit(0, 0, 0, 0, 11 + eps, hitRadius(chaser)), false]);
        cases.push(["hunter.r", hunter.r, 24]);
        cases.push(["hunter.hitR", hitRadius(hunter), 16]);
        cases.push(["cruiser.r", cruiser.r, 40]);
        cases.push(["cruiser.hitR", hitRadius(cruiser), 27]);
        cases.push(["titan.body", +titan.bodyHitRadius().toFixed(2), +(70 * 1.13).toFixed(2)]);
        cases.push(["titan.vital", titan.vitalHitRadius({ r: 18 }), 34]);
        cases.push(["prisma.escudo", prisma.bodyHitRadius(), 26]);
        prisma.shieldActive = false;
        cases.push(["prisma.aberto", prisma.bodyHitRadius(), 34]);
        cases.push(["prisma.vitalPad", prisma.vitalHitPad, 5]);
        cases.push(["orbita.vitalPad", orbita.vitalHitPad, 5]);
        cases.push(["orbita.vital", orbita.vitalHitRadius({ r: 19 }), 24]);
        return JSON.stringify(cases);
      })()`,
      ctx
    )
  );
  for (const [name, got, want] of r) {
    if (got !== want) problems.push(name + ": veio " + got + ", esperado " + want);
  }
  if (problems.length) problems.forEach((m) => fail("E4-F1 hitboxes: " + m));
  else ok("E4-F1: hitboxes novas acertam dentro e erram fora da borda (cápsula do Dardo inclusive)");
} catch (err) {
  fail("E4-F1 hitboxes: " + (err.message || String(err)));
}

// E4-F2: chefes clássicos no Survival limpam o campo e só devolvem o spawn ao morrer o último
try {
  const problems = [];
  const src = readText("js/game.js");
  const combat = readText("js/game/game-combat.js");
  if (!/function spawnBoss\(kind\)[\s\S]*?likeSurvival\(\)[\s\S]*?spawningEnabled = false/.test(src)) {
    problems.push("spawnBoss no Survival deveria desligar o spawn e limpar o campo");
  }
  if (!/function restoreAddsAfterClassicBoss/.test(src)) problems.push("falta restoreAddsAfterClassicBoss");
  if (!/restoreAddsAfterClassicBoss\(\)/.test(combat)) {
    problems.push("a morte do último chefe clássico deveria chamar restoreAddsAfterClassicBoss");
  }
  if (problems.length) problems.forEach((m) => fail("E4-F2 campo clássico: " + m));
  else ok("E4-F2: chefes clássicos no Survival limpam inimigos/rochas/tiros e restauram o spawn ao morrer");
} catch (err) {
  fail("E4-F2 campo clássico: " + (err.message || String(err)));
}

// E4-F3: telégrafo B do kamikaze (valores da proposta) e reduced-motion; timing/dano intactos
try {
  const problems = [];
  const src = readText("js/entities.js");
  if (!/KAMIKAZE_BLAST_R\s*=\s*56/.test(src)) problems.push("KAMIKAZE_BLAST_R deveria continuar 56");
  if (!/KAMIKAZE_ARM_TIME\s*=\s*0\.7/.test(src)) problems.push("KAMIKAZE_ARM_TIME deveria continuar 0,7 s");
  if (!/KAMIKAZE_BLAST_DMG\s*=\s*24/.test(src)) problems.push("KAMIKAZE_BLAST_DMG não deve mudar neste passo (24)");
  if (!/1 \+ 0\.6 \* \(1 - k\)/.test(src)) problems.push("anel convergente deveria usar 56·(1+0,6·(1−k))");
  if (!/prefers-reduced-motion: reduce/.test(readText("js/game.js"))) problems.push("falta prefers-reduced-motion no game.js");
  if (!/telegraphLineScale/.test(src)) problems.push("falta telegraphLineScale (traço por dpr)");
  if (!/0\.3, 0\.43, 0\.55, 0\.65/.test(src) && !/0.3, 0.43, 0.55, 0.65/.test(src)) {
    problems.push("reduced-motion deveria usar os 4 alphas 0,30/0,43/0,55/0,65");
  }
  if (/blink/.test(src) && /drawArming[\s\S]*blink/.test(src)) problems.push("drawArming ainda pisca");
  if (problems.length) problems.forEach((m) => fail("E4-F3 kamikaze B: " + m));
  else ok("E4-F3: marca B do kamikaze com anel 89,6→56, reduced-motion e traço por dpr; timing e dano intactos");
} catch (err) {
  fail("E4-F3 kamikaze B: " + (err.message || String(err)));
}

// E4-F4: legibilidade dos tiros só no visual (hitbox, velocidade e dano iguais)
try {
  const problems = [];
  const src = readText("js/entities.js");
  if (!/BULLET_VIS_R_ENEMY\s*=\s*5/.test(src)) problems.push("raio visual mínimo dos tiros inimigos deveria ser 5");
  if (!/ENEMY_SHOT_AMBER/.test(src) || !/#ffb347/.test(src)) problems.push("tiros inimigos ciano/azul deveriam desenhar em âmbar");
  if (!/function bulletDrawRadius/.test(src) || !/function bulletDrawColor/.test(src)) {
    problems.push("faltam os helpers de desenho do tiro");
  }
  if (!/this\.r = fromPlayer \? 3\.2 : 3\.8/.test(src)) problems.push("o raio de colisão do tiro não deveria mudar");
  if (problems.length) problems.forEach((m) => fail("E4-F4 tiros visuais: " + m));
  else ok("E4-F4: tiros inimigos com raio visual mínimo 5 e âmbar no desenho; colisão inalterada");
} catch (err) {
  fail("E4-F4 tiros visuais: " + (err.message || String(err)));
}


// E4-D1: faixas do kamikaze com período 17 px e traço 6 px
try {
  const problems = [];
  const ctx = freshGameContext();
  const tile = vm.runInContext("KAMI_STRIPE_TILE", ctx);
  if (tile !== 17) problems.push("KAMI_STRIPE_TILE deveria ser 17 (veio " + tile + ")");
  const src = readText("js/entities.js");
  const fn = src.match(/function kamiStripeTile\(\) \{[\s\S]*?return tile;\n\}/);
  if (!fn) problems.push("não achei kamiStripeTile");
  else {
    if (!/const s = KAMI_STRIPE_TILE/.test(fn[0])) problems.push("o tile deveria usar KAMI_STRIPE_TILE");
    if (!/g\.lineWidth = 6/.test(fn[0])) problems.push("lineWidth das faixas deveria ser 6");
  }
  if (problems.length) problems.forEach((m) => fail("E4-D1 faixas kamikaze: " + m));
  else ok("E4-D1: faixas do kamikaze com KAMI_STRIPE_TILE 17 e lineWidth 6");
} catch (err) {
  fail("E4-D1 faixas kamikaze: " + (err.message || String(err)));
}


// E4-D2: tiro inimigo ganha contorno e núcleo; o do jogador fica igual; colisão inalterada
try {
  const problems = [];
  const ctx = freshGameContext();
  const r = JSON.parse(vm.runInContext(`(() => {
    const rec = () => {
      const ops = [];
      const c = {
        fillStyle: "", strokeStyle: "", shadowColor: "", shadowBlur: 0, lineWidth: 0,
        save() { ops.push({ op: "save" }); },
        restore() { ops.push({ op: "restore" }); },
        beginPath() { ops.push({ op: "beginPath" }); },
        fill() { ops.push({ op: "fill", fillStyle: c.fillStyle, r: c._r }); },
        stroke() { ops.push({ op: "stroke", strokeStyle: c.strokeStyle, lineWidth: c.lineWidth, r: c._r }); },
        arc(x, y, r) { c._r = r; ops.push({ op: "arc", x, y, r }); },
      };
      return { ctx: c, ops };
    };
    const enemy = new Bullet(100, 200, 0, 200, false, "#00ffff", 10);
    const player = new Bullet(100, 200, 0, 200, true, "#4de8ff", 10);
    const er = enemy.r, pr = player.r;
    const e = rec();
    enemy.draw(e.ctx);
    const p = rec();
    player.draw(p.ctx);
    const eStroke = e.ops.filter((o) => o.op === "stroke");
    const eCore = e.ops.filter((o) => o.op === "fill" && o.fillStyle === "#fff6c2");
    const pStroke = p.ops.filter((o) => o.op === "stroke");
    const pCore = p.ops.filter((o) => o.op === "fill" && o.fillStyle === "#fff6c2");
    return JSON.stringify({
      er, pr,
      eStrokeN: eStroke.length,
      eStrokeStyle: eStroke[0] && eStroke[0].strokeStyle,
      eStrokeW: eStroke[0] && eStroke[0].lineWidth,
      eStrokeR: eStroke[0] && +eStroke[0].r.toFixed(4),
      eCoreN: eCore.length,
      eCoreR: eCore[0] && +eCore[0].r.toFixed(4),
      pStrokeN: pStroke.length,
      pCoreN: pCore.length,
      visR: typeof BULLET_VIS_R_ENEMY === "number" ? BULLET_VIS_R_ENEMY : null,
    });
  })()`, ctx));
  if (r.er !== 3.8) problems.push("raio de colisão do tiro inimigo mudou (veio " + r.er + ")");
  if (r.pr !== 3.2) problems.push("raio de colisão do tiro do jogador mudou (veio " + r.pr + ")");
  if (r.eStrokeN < 1 || r.eStrokeStyle !== "rgba(0,0,0,0.85)" || r.eStrokeW !== 1.5)
    problems.push("tiro inimigo deveria ter contorno rgba(0,0,0,0.85) com lineWidth 1,5 (veio " + JSON.stringify({ n: r.eStrokeN, s: r.eStrokeStyle, w: r.eStrokeW }) + ")");
  const wantStrokeR = Math.max(0.5, (r.visR || 5) - 0.75);
  if (Math.abs((r.eStrokeR || 0) - wantStrokeR) > 0.05)
    problems.push("raio do contorno deveria ser rr-0,75 = " + wantStrokeR + " (veio " + r.eStrokeR + ")");
  if (r.eCoreN < 1)
    problems.push("tiro inimigo deveria ter núcleo #fff6c2");
  else if (Math.abs((r.eCoreR || 0) - (r.visR || 5) * 0.42) > 0.05)
    problems.push("raio do núcleo deveria ser 0,42·rr (veio " + r.eCoreR + ")");
  if (r.pStrokeN !== 0 || r.pCoreN !== 0)
    problems.push("tiro do jogador não deveria ganhar contorno nem núcleo (stroke=" + r.pStrokeN + ", core=" + r.pCoreN + ")");
  if (problems.length) problems.forEach((m) => fail("E4-D2 tiro inimigo: " + m));
  else ok("E4-D2: tiro inimigo com contorno e núcleo; o do jogador inalterado; colisão 3,8 / 3,2");
} catch (err) {
  fail("E4-D2 tiro inimigo: " + (err.message || String(err)));
}


// E4-M1: margem dos vitais do Titã volta a +16; Prisma e Órbita seguem em +5
try {
  const problems = [];
  const ctx = freshGameContext();
  const r = JSON.parse(vm.runInContext(`(() => {
    const titan = new MegaBoss(0, 0, { survivalMode: true });
    const prisma = new PrismaMega(0, 0, { survivalMode: true });
    const orbita = new OrbitaMega(0, 0, { survivalMode: true });
    return JSON.stringify({
      titan: titan.vitalHitRadius({ r: 18 }),
      prismaPad: prisma.vitalHitPad,
      prisma: prisma.vitalHitRadius({ r: 20 }),
      orbitaPad: orbita.vitalHitPad,
      orbita: orbita.vitalHitRadius({ r: 19 }),
    });
  })()`, ctx));
  if (r.titan !== 34) problems.push("Titã deveria ter pad +16 (18+16=34; veio " + r.titan + ")");
  if (r.prismaPad !== 5 || r.prisma !== 25) problems.push("Prisma deveria permanecer com pad +5 (veio pad=" + r.prismaPad + ", r=" + r.prisma + ")");
  if (r.orbitaPad !== 5 || r.orbita !== 24) problems.push("Órbita deveria permanecer com pad +5 (veio pad=" + r.orbitaPad + ", r=" + r.orbita + ")");
  if (problems.length) problems.forEach((m) => fail("E4-M1 pad do Titã: " + m));
  else ok("E4-M1: vitais do Titã com pad +16; Prisma e Órbita permanecem em +5");
} catch (err) {
  fail("E4-M1 pad do Titã: " + (err.message || String(err)));
}


// E4-O1: salvo central da Órbita tem 17 posições (14 radiais + 3 mirados)
try {
  const problems = [];
  const ctx = freshGameContext();
  const r = JSON.parse(vm.runInContext(`(() => {
    const W = 1280, H = 720;
    const orb = SurvivalMega.createInstance("orbita", W / 2, H * 0.48, 0, W, H, 36);
    const player = { x: W / 2, y: H * 0.8, vx: 0, vy: 0, hp: 100, maxHp: 100 };
    const bullets = [];
    orb.fireCenterSalvo(bullets, player);
    const radial = bullets.filter((b) => b.color === "#ff66bb");
    const aimed = bullets.filter((b) => b.color === "#ffb347");
    return JSON.stringify({ n: bullets.length, radial: radial.length, aimed: aimed.length });
  })()`, ctx));
  if (r.radial !== 14) problems.push("deveria disparar 14 balas radiais (veio " + r.radial + ")");
  if (r.aimed !== 3) problems.push("deveria disparar 3 balas miradas (veio " + r.aimed + ")");
  if (r.n !== 17) problems.push("salvo deveria ter 17 balas no total (veio " + r.n + ")");
  if (problems.length) problems.forEach((m) => fail("E4-O1 salvo 17: " + m));
  else ok("E4-O1: salvo central da Órbita dispara 14 radiais + 3 mirados (17 balas)");
} catch (err) {
  fail("E4-O1 salvo 17: " + (err.message || String(err)));
}


// E4-O2: aviso de 0,7 s no salvo da Órbita; anel congelado; disparos nos ângulos avisados
try {
  const problems = [];
  const ctx = freshGameContext();
  const r = JSON.parse(vm.runInContext(`(() => {
    const W = 1280, H = 720, dt = 1 / 60;
    const orb = SurvivalMega.createInstance("orbita", W / 2, H * 0.48, 0, W, H, 12);
    if (typeof orb.onFightStart === "function") orb.onFightStart();
    const player = { x: W / 2, y: H * 0.8, vx: 0, vy: 0, hp: 100, maxHp: 100 };
    const bullets = [];
    orb.salvoTimer = 0;
    orb.updateFight(dt, W, H, player, bullets, null);
    const afterStart = {
      n: bullets.length,
      warn: +(orb.salvoWarn || 0).toFixed(4),
      g1: orb.salvoG1,
      spin: orb.salvoSpin,
      angles: (orb.salvoAngles || []).slice(),
      ringSpin: orb.ringSpin,
    };
    const mid = [];
    for (let i = 0; i < 30; i++) orb.updateFight(dt, W, H, player, mid, null);
    const afterMid = {
      n: mid.length,
      warn: +(orb.salvoWarn || 0).toFixed(4),
      g1: orb.salvoG1,
      spin: orb.salvoSpin,
      angles: (orb.salvoAngles || []).slice(),
      ringSpin: orb.ringSpin,
    };
    const rec = { lines: [] };
    const fake = {
      save() {}, restore() {}, translate() {}, beginPath() {}, fill() {}, stroke() {},
      moveTo() {}, closePath() {}, arc() {},
      lineTo(x, y) { rec.lines.push({ x, y }); },
      fillStyle: "", strokeStyle: "", shadowColor: "", shadowBlur: 0, lineWidth: 0,
    };
    orb.draw(fake, W, H);
    const drawn = rec.lines.length;
    const fired = [];
    for (let i = 0; i < 30; i++) orb.updateFight(dt, W, H, player, fired, null);
    const radial = fired.filter((b) => b.color === "#ff66bb");
    const angs = afterStart.angles;
    const close = (a, b) => {
      let d = Math.abs(a - b) % (Math.PI * 2);
      if (d > Math.PI) d = Math.PI * 2 - d;
      return d < 1e-6;
    };
    const match = angs.length > 0 && radial.length === angs.length && radial.every((b, i) => close(Math.atan2(b.vy, b.vx), angs[i]));
    return JSON.stringify({
      afterStart, afterMid, drawn,
      firedN: fired.length,
      radialN: radial.length,
      warnAfter: orb.salvoWarn || 0,
      anglesAfter: orb.salvoAngles,
      match,
      bulletAngles: radial.map((b) => +Math.atan2(b.vy, b.vx).toFixed(5)),
    });
  })()`, ctx));
  if (r.afterStart.n !== 0) problems.push("o salvo não deveria disparar no início do aviso (veio " + r.afterStart.n + " balas)");
  if (Math.abs(r.afterStart.warn - 0.7) > 0.02) problems.push("aviso deveria começar em 0,7 s (veio " + r.afterStart.warn + ")");
  if (!r.afterStart.angles || r.afterStart.angles.length !== 14) problems.push("salvoAngles deveria ter 14 raios no aviso (veio " + (r.afterStart.angles && r.afterStart.angles.length) + ")");
  if (r.afterMid.n !== 0) problems.push("ainda não deveria disparar no meio do aviso (veio " + r.afterMid.n + ")");
  if (!(r.afterMid.warn > 0 && r.afterMid.warn < 0.7)) problems.push("aviso deveria continuar positivo no meio (veio " + r.afterMid.warn + ")");
  if (r.afterMid.g1 !== r.afterStart.g1 || r.afterMid.spin !== r.afterStart.spin)
    problems.push("buracos e giro do anel deveriam ficar congelados durante o aviso");
  if (JSON.stringify(r.afterMid.angles) !== JSON.stringify(r.afterStart.angles))
    problems.push("salvoAngles mudou durante o aviso");
  if (!(r.afterMid.ringSpin > r.afterStart.ringSpin))
    problems.push("o giro da arena pode continuar, mas ringSpin não avançou no teste");
  if (!(r.drawn >= 14)) problems.push("durante o aviso o draw deveria traçar os raios de salvoAngles (linhas=" + r.drawn + ")");
  if (r.firedN !== 17) problems.push("após 0,7 s deveria disparar 17 balas (veio " + r.firedN + ")");
  if (r.radialN !== 14) problems.push("deveriam sair 14 radiais (veio " + r.radialN + ")");
  if (!r.match) problems.push("as radiais deveriam sair nos ângulos avisados (balas=" + JSON.stringify(r.bulletAngles) + ", avisos=" + JSON.stringify(r.afterStart.angles) + ")");
  if (r.warnAfter > 0 || r.anglesAfter) problems.push("depois do disparo o aviso e os ângulos deveriam zerar");
  if (problems.length) problems.forEach((m) => fail("E4-O2 aviso do salvo: " + m));
  else ok("E4-O2: aviso de 0,7 s, anel congelado, raios desenhados e disparos nos ângulos avisados");
} catch (err) {
  fail("E4-O2 aviso do salvo: " + (err.message || String(err)));
}


// E4-O3: teto do pace da Órbita em 0,78 (w36 deixaria de usar ~1,59)
try {
  const problems = [];
  const ctx = freshGameContext();
  const r = JSON.parse(vm.runInContext(`(() => {
    const W = 1280, H = 720, dt = 1 / 60;
    const orb = SurvivalMega.createInstance("orbita", W / 2, H * 0.48, 0, W, H, 36);
    if (typeof orb.onFightStart === "function") orb.onFightStart();
    const raw = orb.patternScale;
    orb.updateFight(dt, W, H, { x: W / 2, y: H * 0.8, vx: 0, vy: 0, hp: 100, maxHp: 100 }, [], null);
    return JSON.stringify({ raw, pace: orb._pace });
  })()`, ctx));
  if (!(r.raw > 1.2)) problems.push("w36 deveria ter patternScale alto, acima do teto (veio " + r.raw + ")");
  if (Math.abs(r.pace - 0.78) > 1e-9) problems.push("pace efetivo deveria ser teto 0,78 (veio " + r.pace + ", raw=" + r.raw + ")");
  if (problems.length) problems.forEach((m) => fail("E4-O3 teto do pace: " + m));
  else ok("E4-O3: pace da Órbita no w36 limitado a 0,78 (patternScale " + r.raw.toFixed(3) + ")");
} catch (err) {
  fail("E4-O3 teto do pace: " + (err.message || String(err)));
}


// E4-O4: dano das balas da Órbita × (HP máx da nave / 100)^0,5
try {
  const problems = [];
  const ctx = freshGameContext();
  const r = JSON.parse(vm.runInContext(`(() => {
    const W = 1280, H = 720, dt = 1 / 60;
    const scaleOf = (maxHp) => {
      const orb = SurvivalMega.createInstance("orbita", W / 2, H * 0.48, 0, W, H, 12);
      if (typeof orb.onFightStart === "function") orb.onFightStart();
      const bullets = [];
      orb.updateFight(0, W, H, { x: W / 2, y: H * 0.8, vx: 0, vy: 0, hp: maxHp, maxHp }, bullets, null);
      bullets.length = 0;
      orb.fireCenterSalvo(bullets, { x: W / 2, y: H * 0.8, vx: 0, vy: 0, hp: maxHp, maxHp });
      const radial = bullets.find((b) => b.color === "#ff66bb");
      const aimed = bullets.find((b) => b.color === "#ffb347");
      return { n: bullets.length, radial: radial && radial.dmg, aimed: aimed && aimed.dmg };
    };
    return JSON.stringify({ lanca: scaleOf(100), dardo: scaleOf(60), bastiao: scaleOf(300) });
  })()`, ctx));
  const near = (got, want) => Math.abs(got - want) < 1e-6;
  if (!near(r.lanca.radial, 15) || !near(r.lanca.aimed, 14))
    problems.push("Lança (×1) deveria manter 15 / 14 (veio " + JSON.stringify(r.lanca) + ")");
  const dRad = 15 * Math.pow(0.6, 0.5), dAim = 14 * Math.pow(0.6, 0.5);
  const bRad = 15 * Math.pow(3, 0.5), bAim = 14 * Math.pow(3, 0.5);
  if (!near(r.dardo.radial, dRad) || !near(r.dardo.aimed, dAim))
    problems.push("Dardo deveria usar ×(0,60)^0,5 (veio " + JSON.stringify(r.dardo) + ", esperado " + dRad + " / " + dAim + ")");
  if (!near(r.bastiao.radial, bRad) || !near(r.bastiao.aimed, bAim))
    problems.push("Bastião deveria usar ×(3)^0,5 (veio " + JSON.stringify(r.bastiao) + ", esperado " + bRad + " / " + bAim + ")");
  if (problems.length) problems.forEach((m) => fail("E4-O4 escala de dano: " + m));
  else ok("E4-O4: dano das balas da Órbita × (HP máx/100)^0,5 (Lança 15, Dardo e Bastião escalados)");
} catch (err) {
  fail("E4-O4 escala de dano: " + (err.message || String(err)));
}

// Isola a nave, mantendo o loop, os controles e a colisão do jogo.
function soloFlight(ship) {
  const g = bootGame();
  g.click("btn-enter");
  g.click("btn-survival");
  g.fire("ship-grid", "click", { target: { closest: () => ({ dataset: { ship } }) } });
  g.click("btn-ship-go");
  assert.equal(g.k("k.getPlayer().shipId"), ship);
  g.k("(k.setSpawningEnabled(false), k.getRocks().length = k.getEnemies().length = 0)");
  return g;
}

try {
  const g = soloFlight("lanca");
  const k = g.k("k");
  const { Bullet, Asteroid, GameCollide } = g.k("({ Bullet, Asteroid, GameCollide })");
  const rock = new Asteroid(150, 120, 3, 0, 0);
  k.getRocks().push(rock);
  const shot = new Bullet(240, 120, 0, 960, true, "#fff", 16);
  shot.px = 80;
  shot.pierce = 2;
  k.getBullets().push(shot);
  assert.equal(GameCollide.run(), 1);
  assert.equal(rock.hp, 2);
  shot.px = shot.x = rock.x;
  assert.equal(GameCollide.run(), 0);
  assert.equal(rock.hp, 2);
  assert.equal(shot.pierce, 1);
  ok("Colisão: o tiro atravessa o asteroide entre quadros e não repete o dano");
} catch (err) {
  fail("Tiro perfurante: " + err.message);
}

try {
  const g = soloFlight("lanca");
  const k = g.k("k");
  const spawn = g.k("GameSpawn");
  k.setWave(4);
  k.spawnBoss("mini_rock");
  k.getPlayer().hp -= 10;
  k.setSpawnHeal(0.025);
  spawn.wave(1 / 60);
  spawn.wave(1 / 60);
  assert.ok(k.getPowers().some((p) => p.type === "heal"), "o relógio da cura parou durante o chefe");
  assert.equal(k.getWaveTime(), 0);
  k.getBosses().length = 0;
  k.restoreAddsAfterClassicBoss();
  k.getElapsed = () => 360;
  spawn.wave(1 / 60);
  assert.equal(k.getWave(), 4);
  assert.ok(k.getWaveTime() > 0);
  for (let i = 0; i < 30 * 60 && k.getWave() === 4; i++) spawn.wave(1 / 60);
  assert.equal(k.getWave(), 5);
  ok("Ondas: cura continua durante chefe clássico e o tempo da luta não pula ondas");
} catch (err) {
  fail("Ritmo das ondas: " + err.message);
}

try {
  const counts = [];
  for (const ship of ["lanca", "dardo", "bastiao"]) {
    for (const fps of [60, 120]) {
      const g = soloFlight(ship);
      const player = g.k("k.getPlayer()");
      const pool = g.k("BulletPool");
      const obtain = pool.obtain;
      let projectiles = 0;
      pool.obtain = (...args) => {
        const shot = obtain(...args);
        if (shot.fromPlayer) projectiles++;
        return shot;
      };
      g.key("Space", true);
      g.frames(1, fps);
      assert.equal(g.k("k.getBullets().length"), player.shots, ship + " não atirou no primeiro quadro");
      g.frames(6 * fps - 1, fps);
      const shots = projectiles / player.shots;
      const target = 6000 / player.fireRateMs;
      assert.ok(Math.abs(shots - target) <= 1, ship + " a " + fps + " FPS: " + shots + " disparos em 6 s, esperado " + target.toFixed(1));
      counts.push(ship + " " + fps + " Hz = " + shots);
      g.key("Space", false);
      const before = projectiles;
      g.frames(fps, fps);
      assert.equal(projectiles, before);
    }
  }
  ok("Tiro: resposta imediata e parada ao soltar. Disparos em 6 s: " + counts.join(", "));
} catch (err) {
  fail("Cadência: " + err.message);
}

try {
  const g = soloFlight("dardo");
  g.key("Space", true);
  g.key("Space", false);
  g.frames(10);
  assert.equal(g.k("k.getBullets().length"), 1, "toque em Espaço entre dois quadros");
  g.key("Escape", true);
  g.key("Escape", false);
  g.frames(1);
  assert.equal(g.k("k.getState()"), "pause");
  const elapsed = g.k("k.getElapsed()");
  g.frames(90);
  assert.equal(g.k("k.getElapsed()"), elapsed);
  g.click("btn-resume");
  const player = g.k("k.getPlayer()");
  player.hp = 1;
  player.iframes = 0;
  g.k("k.getPowers().push(new PowerUp(k.getPlayer().x, k.getPlayer().y, 'heal'))");
  g.k("k.getBullets().push(new Bullet(k.getPlayer().x, k.getPlayer().y, 0, 0, false, '#f00', 10))");
  g.frames(1);
  assert.equal(g.k("k.getState()"), "dead");
  assert.match(g.ctx.document.getElementById("over-text").textContent, /Causa: Disparo inimigo/i);
  g.click("btn-retry");
  assert.equal(g.k("k.getState()"), "play");
  const next = g.k("k.getPlayer()");
  assert.equal(next.shipId, "dardo");
  assert.equal(next.hp, next.maxHp);
  assert.ok(!next.lastDamageSource);
  assert.equal(g.k("k.getScore() + k.getElapsed() + k.getBullets().length"), 0);
  ok("Pausa congela tempo, colisão letal explica a morte e retry reinicia com a mesma nave");
} catch (err) {
  fail("Pausa e retry: " + err.message);
}

try {
  const ctx = freshGameContext();
  const { Player, megaBeamDamage } = vm.runInContext("({Player, megaBeamDamage})", ctx);
  const ship = new Player(400, 200, "lanca");
  ship.shield = 2;
  megaBeamDamage(ship, 1, "Laser");
  assert.equal(ship.hp, ship.maxHp);
  assert.ok(ship.hurt(10).shield);
  assert.ok(ship.iframes > 0);
  ship.shield = 0;
  megaBeamDamage(ship, 1, "Laser");
  assert.equal(ship.hp, ship.maxHp);
  assert.equal(ship.hurt(10).hull, false);
  const wait = () => ship.update(ship.iframes + 0.01, { move: { x: 0, y: 0 } }, 1280, 720);
  wait();
  assert.ok(ship.hurt(10).hull);
  assert.equal(ship.hurt(10).hull, false);
  megaBeamDamage(ship, 1, "Laser");
  assert.equal(ship.hp, ship.maxHp - 10);
  wait();
  megaBeamDamage(ship, 1, "Laser");
  assert.equal(ship.hp, ship.maxHp - 11);
  assert.equal(ship.lastDamageSource, "Laser");
  ok("Escudo e i-frames protegem contra laser e colisão, dano volta após o prazo");
} catch (err) {
  fail("I-frames: " + err.message);
}

try {
  const mega = vm.runInContext("SurvivalMega", freshGameContext());
  const W = 1280, H = 720, dt = 1 / 60;
  const player = { x: 640, y: 500, hp: 100, maxHp: 100, vx: 0, vy: 0, r: 14 };
  const titan = mega.createInstance("titan", 640, 200, 0, W, H, 12);
  titan.onFightStart();
  titan.currentPattern = "BEAM_CHARGE";
  titan.patternTimer = 0.3;
  titan.beamAngle = Math.PI / 2;
  for (let i = 0; i < 22; i++) {
    player.x += 6;
    titan.updateFight(dt, W, H, player, [], null);
    titan.applyHazards(dt, W, H, player, null);
    assert.equal(titan.beamAngle, Math.PI / 2);
  }
  assert.equal(titan.currentPattern, "BEAM_FIRE");
  assert.equal(player.hp, 100, "o jogador saiu do raio a tempo");
  player.x = titan.x;
  titan.applyHazards(dt, W, H, player, null);
  assert.ok(player.hp < 100, "o raio precisa atingir a direção anunciada");
  ok("Titan: mira travada no fim da carga e durante o laser");

  for (const firing of [false, true]) {
    const prisma = mega.createInstance("prisma", 640, 200, 1, W, H, 24);
    prisma.patternTimer = 0;
    const step = () => prisma.updateFight(dt, W, H, player, []);
    step();
    assert.equal(prisma.currentPattern, "SWEEP_CHARGE");
    const origin = { ...prisma.sweepOrigin };
    if (firing) {
      for (let i = 0; i < 90 && prisma.currentPattern === "SWEEP_CHARGE"; i++) step();
      assert.equal(prisma.currentPattern, "SWEEP_FIRE");
      assert.deepEqual({ ...prisma.sweepOrigin }, origin);
    }
    prisma.weakSpots[prisma.sweepCanon].alive = false;
    step();
    assert.equal(prisma.currentPattern, "IDLE");
  }
  ok("Prisma: canhão destruído interrompe a carga e a varredura ativa");

  const orb = mega.createInstance("orbita", 640, 200, 2, W, H, 36);
  const bullets = [];
  orb.salvoTimer = 0;
  player.x = 900;
  orb.updateFight(dt, W, H, player, bullets);
  player.x = 380;
  for (let i = 0; i < 45; i++) orb.updateFight(dt, W, H, player, bullets);
  const aimed = bullets.filter((b) => b.color === "#ffb347");
  assert.equal(aimed.length, 3);
  assert.ok(aimed.every((b) => b.vx > 0), "o trio guiado mudou de mira após o aviso");
  const exterior = orb.x + orb.ringRadius + 5;
  player.x = exterior;
  player.y = orb.y;
  orb.fightT = 2;
  orb.applyHazards(dt, W, H, player, null);
  assert.ok(player.x > exterior, "a parede não deve puxar a nave para a radiação");
  assert.equal(orb._pace, 0.78);
  assert.equal(orb.coreHp, 775);
  for (const hp of [140, 154, 168]) {
    assert.ok(orb.weakSpots.every((s) => s.alive && s.hp === hp && s.maxHp === hp), "HP dos nós na fase " + mega.getPhase());
    for (const spot of orb.weakSpots) { spot.alive = false; spot.hp = 0; }
    mega.onAllVitalsDown(orb);
    mega.tickPhase(mega.VULN_SEC + dt, orb);
  }
  assert.ok(mega.coreOpen(orb));
  ok("Órbita: mira travada no aviso, parede repele, escala limitada a 1,55× e nós com 140/154/168 HP");
} catch (err) {
  fail("Megabosses: " + err.message);
}

try {
  for (const id of ["titan", "prisma", "orbita"]) {
    const g = bootGame({ storage: { "space-survivor-dev-unlock-v1": "1" } });
    g.click("btn-enter");
    g.click("btn-dev");
    g.fire("view-dev", "click", { target: { closest: () => ({ dataset: { devFight: "mega:" + id } }) } });
    g.click("btn-ship-go");
    const k = g.k("k");
    g.frames(340);
    assert.equal(k.getBossState(), "FIGHT");
    const boss = k.getMegaBoss();
    const ship = k.getPlayer();
    ship.iframes = 30;
    const bullet = g.k("spawnPooledBullet");
    // Tiros de teste sobre cada ponto fraco, usando colisão e transições do jogo.
    for (const s of boss.weakSpots) {
      const p = boss.getWeakSpotWorldPos(s);
      bullet(k.getBullets(), p.x, p.y, 0, 0, true, "#fff", 2000);
      g.frames(2);
      assert.equal(s.alive, false, id + " manteve um alvo destruído");
    }
    assert.equal(boss.shieldActive, false, id + " manteve o escudo");
    // Não invalidar índices de balas anteriores ao tiro que matou o chefe.
    const enemyShot = bullet(k.getBullets(), ship.x, ship.y, 0, 0, false, "#ff0", 1000);
    bullet(k.getBullets(), boss.x, boss.y, 0, 0, true, "#fff", 2000);
    ship.iframes = 0;
    g.frames(1);
    assert.equal(k.getBossState(), "OUTRO", id);
    assert.equal(k.getBullets().includes(enemyShot), false);
    assert.equal(ship.hp, ship.maxHp);
    g.frames(132);
    assert.equal(k.getBossState(), "INACTIVE");
    assert.equal(k.getMegaBoss(), null);
    assert.equal(g.k("SurvivalMega.defeatedCount()"), 1);
    assert.equal(k.getSpawningEnabled(), false);
  }
  ok("DEV: vitória nos três megas, último disparo com bala hostil em voo e limpeza da arena");
} catch (err) {
  fail("Destruição do mega: " + err.stack);
}

try {
  const g = soloFlight("lanca");
  const k = g.k("k");
  const ship = k.getPlayer();
  const build = ship.build;
  k.setSpawningEnabled(true);
  k.setWaveTime(21.999);
  g.frames(1);
  assert.equal(k.getState(), "upgrade");
  const elapsed = k.getElapsed();
  g.frames(90);
  assert.equal(k.getElapsed(), elapsed);
  assert.equal(build.choices.length, 3);
  for (let i = 0; i < 2; i++) {
    const previous = build.choices;
    g.click("btn-reroll");
    assert.equal(new Set(build.choices).size, 3);
    assert.ok(build.choices.every(u => !previous.includes(u)));
  }
  const last = build.choices;
  g.click("btn-reroll");
  assert.equal(build.rerolls, 0);
  assert.equal(last, build.choices);
  g.click("btn-skip-upgrade");
  assert.equal(k.getState(), "play");
  assert.equal(g.k("RunUpgrades.summary(k.getPlayer().build)"), "");
  k.setWave(4);
  k.setWaveTime(21.999);
  g.frames(1);
  const selected = build.choices[0].id;
  g.key("Digit1", true);
  g.key("Digit1", false);
  assert.equal(build.levels[selected], 1);
  assert.equal(k.getState(), "play");
  k.gameOver();
  g.click("btn-retry");
  assert.equal(k.getPlayer().build.rerolls, 2);
  assert.ok(Object.values(k.getPlayer().build.levels).every(n => n === 0));
  ok("Melhorias: pausa real, três opções inéditas na troca, limite, recusa, seleção e retry limpo");
} catch (err) {
  fail("Melhorias: " + err.stack);
}

try {
  const g = soloFlight("lanca");
  const k = g.k("k");
  const ship = k.getPlayer();
  const b = ship.build;
  const upgrades = g.k("RunUpgrades");
  ship.hp = 45;
  // Com sorteio determinístico, comprar os dois níveis de cada categoria disponível.
  g.k("(Math.random = () => 0)");
  while (upgrades.offer(b)) {
    assert.ok(upgrades.choose(ship, 0));
    assert.ok(!upgrades.choose(ship, 0));
  }
  assert.equal(ship.maxHp, 70);
  assert.equal(ship.bulletDmg, 15);
  assert.equal(ship.maxSpeed, 340 * 1.24);
  assert.equal(ship.shield, 5);
  assert.ok(Object.values(b.levels).every(n => n === 2));
  assert.equal(ship.hp, 70); // Autorreparo agora também aparece nas duas últimas opções.
  const shots = k.getBullets();
  const bullet = g.k("spawnPooledBullet");
  const near = bullet(shots, ship.x + 120, ship.y, 0, 0, false, "#ff0", 1);
  const far = bullet(shots, ship.x + 420, ship.y, 0, 0, false, "#ff0", 1);
  g.key("KeyQ", true);
  g.key("KeyQ", false);
  g.frames(1);
  assert.ok(!shots.includes(near) && shots.includes(far));
  assert.equal(shots.filter(shot => shot.fromPlayer).length, 20);
  assert.equal(b.pulseLeft, 5);
  b.shots = 3;
  const burst = [];
  upgrades.onShot(ship, burst, 1);
  assert.equal(burst.length, 6);
  ok("Melhorias: limite por categoria, blindagem, dano, escudo, propulsão, leque, drones e alcance do pulso");
} catch (err) {
  fail("Efeitos das melhorias: " + err.stack);
}

try {
  const g = soloFlight("lanca");
  const k = g.k("k");
  const ship = k.getPlayer();
  const b = ship.build;
  const upgrades = g.k("RunUpgrades");
  g.k("(Math.random = () => 0.9999)");
  ship.hp = 60;
  assert.ok(upgrades.offer(b));
  assert.equal(b.choices[1].id, "repair");
  assert.ok(upgrades.choose(ship, 1));
  assert.equal(ship.hp, 70);
  assert.ok(upgrades.onWave(ship, 2));
  assert.equal(ship.hp, 80);
  assert.equal(b.choices[0].id, "titan");
  assert.ok(upgrades.choose(ship, 0));
  g.key("KeyQ", true);
  g.frames(1);
  g.key("KeyQ", false);
  assert.equal(k.getBullets().length, 10);
  assert.ok(k.getBullets().every(s => s.fromPlayer && s.dmg === 16));
  for (let i = 0; i < 3; i++) k.registerComboHit();
  b.shots = 3;
  b.levels.crit = 1;
  g.key("Space", true);
  g.frames(1);
  assert.equal(b.shots, 4);
  assert.equal(k.getBullets().at(-1).dmg, ship.bulletDmg * 1.5);
  ok("Autorreparo imediato e por onda, dez tiros do Anel do Titan e crítico no quarto disparo com combo");
} catch (err) {
  fail("Suporte, anel e crítico: " + err.stack);
}

try {
  const g = soloFlight("lanca");
  const input = g.k("Input");
  input.configure({ fireMode: "toggle", pulseKey: "KeyE" });
  g.key("Space", true);
  g.key("Space", false);
  g.frames(30);
  assert.equal(g.k("k.getPlayer().build.shots"), 3);
  g.key("Space", true);
  g.key("Space", false);
  g.key("KeyQ", true);
  g.frames(30);
  assert.equal(g.k("k.getPlayer().build.shots"), 3);
  assert.equal(g.k("k.getPlayer().build.pulseLeft"), 0);
  g.key("KeyE", true);
  g.frames(1);
  assert.ok(g.k("k.getPlayer().build.pulseLeft") > 0);
  ok("Acessibilidade: tiro alternado liga e desliga, tecla remapeada ativa o pulso");
} catch (err) {
  fail("Acessibilidade: " + err.stack);
}

try {
  const ctx = freshGameContext();
  const { Enemy, EnemyPool } = vm.runInContext("({Enemy,EnemyPool})", ctx);
  const target = { x: 700, y: 300 };
  const shots = [];
  const siege = new Enemy(280, 300, "sniper");
  siege.cool = 0;
  siege.update(0.01, 1000, 800, target, shots);
  assert.equal(shots.length, 0);
  target.y = 500;
  for (let i = 0; i < 79; i++) siege.update(0.01, 1000, 800, target, shots);
  assert.equal(shots.length, 0);
  siege.update(0.02, 1000, 800, target, shots);
  assert.equal(shots.length, 1);
  assert.equal(shots[0].vy, 0);
  const summoner = EnemyPool.obtain(300, 300, "summoner", 1);
  const squad = [summoner];
  summoner.cool = 0.4;
  summoner.update(0.39, 1000, 800, target, shots, null, squad);
  assert.equal(squad.length, 1);
  summoner.update(0.02, 1000, 800, target, shots, null, squad);
  assert.deepEqual(squad.map(s => s.type), ["summoner", "swarm", "swarm"]);
  for (let i = 0; i < 10; i++) {
    summoner.cool = 0;
    summoner.update(0.02, 1000, 800, target, shots, null, squad);
  }
  assert.equal(squad.length, 10);
  ok("Cerco trava a mira por 800 ms e o invocador respeita o aviso e o limite de naves");
} catch (err) {
  fail("Inimigos: " + err.stack);
}

try {
  const g = soloFlight("bastiao");
  const k = g.k("k");
  const save = g.k("Save");
  assert.equal(save.equipPaint("violeta"), false);
  assert.equal(save.equipPaint("inexistente"), false);
  k.setWave(4);
  k.gameOver();
  k.gameOver();
  assert.equal(save.load().career.credits, 4);
  assert.ok(save.equipPaint("aurora"));
  assert.ok(save.equipPaint("original"));
  assert.ok(save.equipPaint("aurora"));
  assert.equal(save.load().career.credits, 1);
  g.click("btn-retry");
  assert.equal(k.getPlayer().pilotColor, "#72ffbf");
  assert.equal(k.getPlayer().maxHp, 300);
  k.setWave(4);
  k.gameOver();
  assert.equal(save.load().career.credits, 3);
  const events = k.getEvents();
  assert.equal(events.filter(e => e.event === "run_ended").length, 2);
  assert.ok(!/pilotId|name|token|run_id|uid/i.test(JSON.stringify(events)));
  assert.ok(!JSON.stringify(save.load()).includes("run_ended"));
  ok("Progresso local: bônus único, compra sem duplicação, pintura sem vantagem e eventos sem identificação");
} catch (err) {
  fail("Progresso local: " + err.stack);
}

try {
  for (const [id, step] of [["lanca", 3], ["bastiao", 4], ["dardo", 6]]) {
    const g = soloFlight(id);
    const k = g.k("k");
    const { Bullet, GameCollide, Save } = g.k("({ Bullet, GameCollide, Save })");
    const ship = k.getPlayer();
    const target = { x: 150, y: 120, r: 10, hp: 2, score: 100 };
    k.getEnemies().push(target);
    for (let i = 1; i <= 2; i++) {
      k.getBullets().push(new Bullet(150, 120, 0, 0, true, "#fff", 16));
      GameCollide.run();
      assert.equal(k.getCombo(), i, id + " deve contar tanto acerto quanto abate uma vez");
      assert.equal(ship.build.kills, i - 1);
      assert.equal(k.getScore() > 0, i === 2);
    }
    k.addScore(100, 10, 10, {});
    assert.equal(k.getCombo(), 2);
    k.spawnBoss("mini_rock");
    const boss = k.getBosses()[0];
    Object.assign(boss, { x: 180, y: 110, hp: 30 });
    for (let i = 3; i <= 26; i++) {
      k.getBullets().push(new Bullet(180, 110, 0, 0, true, "#fff", 16));
      GameCollide.run();
      assert.equal(k.getCombo(), i);
      assert.equal(k.multiplier(), Math.min(5, 1 + Math.floor(i / step)));
    }
    boss.hp = 1;
    k.getBullets().push(new Bullet(180, 110, 0, 0, true, "#fff", 16));
    GameCollide.run();
    assert.equal(ship.build.bosses, 1);
    assert.equal(k.getCombo(), 27);
    assert.equal(k.getSpawningEnabled(), true);
    assert.equal(Save.equipPaint("solar"), false);
    k.gameOver();
    assert.equal(Save.load().career.bestCombo, 27);
    assert.equal(Save.load().career.bestScore, k.getScore());
    assert.equal(Save.equipPaint("solar"), true);
    const stats = k.getEvents().find(e => e.event === "run_ended");
    assert.equal(stats.ship, id);
    assert.equal(stats.bestCombo, 27);
    assert.equal(stats.bosses, 1);
    g.click("btn-retry");
    assert.equal(k.getCombo(), 0);
    assert.equal(k.getPlayer().build.bestCombo, 0);
  }
  ok("Combo real nas três naves, abate único, chefes, limite, desafio Solar e reinício");
} catch (err) {
  fail("Combo por acerto: " + err.stack);
}

try {
  for (const fps of [15, 30, 60, 120]) {
    const g = soloFlight("dardo");
    const k = g.k("k");
    g.frames(1, fps);
    for (let i = 0; i < 6; i++) k.registerComboHit();
    const initial = k.getElapsed();
    g.frames(4 * fps, fps);
    assert.ok(Math.abs(k.getElapsed() - initial - 4) < .01);
    assert.equal(k.getCombo(), 6);
    assert.ok(k.comboFill() > 0 && k.comboFill() < .3);
    g.frames(Math.round(1.4 * fps), fps);
    assert.equal(k.getCombo(), 5);
    g.frames(fps, fps);
    assert.equal(k.getCombo(), 4);
    k.registerComboHit();
    assert.equal(k.comboFill(), 1);
    for (let hit = 0; hit < 95; hit++) k.registerComboHit();
    g.frames(Math.round(5.4 * fps), fps);
    assert.ok(k.getCombo() >= 90 && k.getCombo() < 100, "a série alta deve cair por partes");
    assert.equal(k.multiplier(), 5);
    k.burst(40, 40, "#fff", 1000, 1);
    assert.equal(k.getParticleCount(), 420);
  }
  ok("Relógio e queda gradual da série a 15/30/60/120 FPS");
} catch (err) {
  fail("Relógio do combo: " + err.stack);
}

try {
  const g = soloFlight("lanca");
  const k = g.k("k");
  const ship = k.getPlayer();
  const { GameCombat, RunUpgrades } = g.k("({GameCombat, RunUpgrades})");
  const target = (dx, hp) => ({ x: ship.x + dx, y: ship.y, hp, r: 10, score: 100 });
  k.getEnemies().push(target(130, 1), target(131, 1), target(80, .25));
  k.getBosses().push(target(110, 20));
  const fire = () => RunUpgrades.tick(ship, 0, true, [], [], (p, radius) => GameCombat.pulse(k, p, radius));
  fire();
  fire();
  assert.equal(ship.build.pulses, 1);
  assert.equal(ship.build.kills, 1);
  assert.equal(k.getCombo(), 3);
  assert.equal(k.getEnemies().length, 2);
  assert.equal(k.getEnemies()[0].hp, .75);
  assert.equal(k.getEnemies()[1].hp, 1);
  assert.equal(k.getBosses()[0].hp, 19.75);
  assert.equal(k.getScore(), 106); // O abate foi o 1º acerto do pulso, antes do multiplicador.
  assert.equal(k.multiplier(), 2);
  const spot = { ...target(80, 4), alive: true, hitIframes: 1 };
  const mega = { ...target(80, 10), alive: true, coreHp: 100, weakSpots: [spot],
    getWeakSpotWorldPos: s => s, hullBlocksShot: () => spot.alive };
  const drones = [target(85, 4), target(180, 4)];
  const c = { getEnemies: () => [], getBosses: () => [], getMegaBoss: () => mega,
    getBossState: () => "FIGHT", getBossDrones: () => drones };
  GameCombat.pulse(c, ship, 120, k);
  assert.equal(drones.length, 1);
  assert.equal(spot.hp, 4);
  assert.equal(k.getCombo(), 4);
  spot.hitIframes = 0;
  GameCombat.pulse(c, ship, 120, k);
  assert.equal(spot.alive, false);
  assert.equal(mega.coreHp, 100);
  assert.equal(k.getCombo(), 5);
  GameCombat.pulse(c, ship, 120, k);
  assert.equal(mega.coreHp, 96);
  assert.equal(k.getCombo(), 6);
  ok("Pulso na borda, fora do raio, recarga, pontuação, drones, i-frames e núcleo protegido");
} catch (err) {
  fail("Pulso e dano: " + err.stack);
}

if (process.env.ASTRA_LONG === "1" && process.env.SELF_CHECK_CHILD !== "1") {
  // Estabilidade e transições. Proteção e tiros dirigidos de teste não medem dificuldade.
  const g = bootGame();
  const k = g.k("k");
  let seed = 9127;
  g.ctx.MathRandom = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
  g.k("(Math.random = MathRandom)");
  g.click("btn-enter");
  g.click("btn-survival");
  g.click("btn-ship-go");
  const ship = k.getPlayer();
  ship.iframes = 1400;
  const shoot = g.k("spawnPooledBullet");
  g.key("Space", true);
  const megas = new Set();
  let previous = 0;
  for (let i = 0; i < 30000 && k.getElapsed() < 890; i++) {
    if (k.getState() === "upgrade") {
      g.key("Digit1", true);
      g.key("Digit1", false);
      g.key("Space", true);
    }
    assert.equal(k.getState(), "play");
    if (i % 12 === 0) {
      let target = k.getBosses()[0];
      if (k.getBossState() === "FIGHT") {
        const boss = k.getMegaBoss();
        megas.add(boss.profileId);
        const spot = boss.weakSpots.find(s => s.alive);
        target = spot ? boss.getWeakSpotWorldPos(spot) : boss;
      }
      if (target) shoot(k.getBullets(), target.x, target.y, 0, 0, true, "#fff", 2000);
    }
    g.frames(1, 30);
    assert.ok(k.getWave() === previous || k.getWave() === previous + 1);
    previous = k.getWave();
  }
  assert.ok(k.getElapsed() >= 890);
  assert.deepEqual([...megas], ["titan", "prisma", "orbita"]);
  assert.ok(g.k("SurvivalMega.defeatedCount()") >= 3);
  ship.iframes = ship.shield = 0;
  shoot(k.getBullets(), ship.x, ship.y, 0, 0, false, "#f00", 10000);
  g.frames(5);
  assert.equal(k.getState(), "dead");
  const score = k.getScore();
  g.click("btn-retry");
  assert.equal(k.getWave(), 1);
  assert.equal(k.getElapsed(), 0);
  ok(`Simulação assistida de 890 s a 30 Hz até onda ${previous}, ${score} pontos, três megas, morte e retry`);
}

// T13 (P4): todo script alterado desde a última versão publicada precisa de ?v= novo (e CACHE novo)
try {
  const base = JSON.parse(readText("tests/asset-versions.json"));
  const sha = (txt) => hexSha256(txt.replace(/\r\n/g, "\n"));
  const tags = [...indexHtml.matchAll(/<script\s+[^>]*src="([^"?]+)\?v=(\d+)"/g)].map((m) => ({ file: m[1], v: +m[2] }));
  const allScripts = [...indexHtml.matchAll(/<script\s+[^>]*src="([^"]+)"/g)].map((m) => m[1]);
  const problems = [];
  const unversioned = allScripts.filter((src) => !/\?v=\d+/.test(src));
  if (unversioned.length) problems.push("scripts sem ?v= no index.html: " + unversioned.join(", "));
  const changed = [];
  for (const t of tags) {
    const b = base.files[t.file];
    if (!b) {
      problems.push(t.file + " não está em tests/asset-versions.json");
      continue;
    }
    let source = readText(t.file);
    if (t.file === "js/dev/dev-lab-defaults.js") {
      // DEV-LAB.md permite este único ajuste local. O CI exige o padrão público.
      if (!process.env.CI && !process.env.GITHUB_ACTIONS) {
        source = source.replace(/^window\.__DEV_LAB__ = \{ enabled: true \};$/m, "window.__DEV_LAB__ = { enabled: false };");
      }
      if (vm.runInNewContext(source + "\nwindow.__DEV_LAB__.enabled", { window: {} }) !== false) {
        problems.push("o padrão público da Área DEV precisa ser enabled: false");
      }
    }
    if (sha(source) === b.sha256) continue;
    changed.push(t.file);
    if (!(t.v > b.v)) problems.push(t.file + " mudou desde " + base.base + " mas o ?v= continua " + t.v + " (base " + b.v + ")");
  }
  const cache = +(swSrc.match(/const CACHE = "[^"]*?v(\d+)"/) || [])[1];
  // CACHE: por padrão (release/deploy/CI) script alterado sem CACHE novo FALHA.
  // Commits intermediários de um lote podem pedir só aviso, explicitamente: SELF_CHECK_LOTE=1 node tests/self-check.mjs
  // (o bump do CACHE e a nova linha de base vêm num commit único no fim do lote, que roda sem a variável).
  if (changed.length && !(cache > base.cache)) {
    const msg = "scripts mudaram desde " + base.base + " mas o CACHE do sw.js continua v" + cache;
    if (CACHE_LOTE) console.log("aviso (SELF_CHECK_LOTE=1): " + msg + " (subir no commit final do lote)");
    else problems.push(msg + " (commit intermediário de lote? rode com SELF_CHECK_LOTE=1)");
  }
  if (problems.length) problems.forEach((m) => fail("Cache-bust: " + m));
  else
    ok(
      "Cache-bust: " +
        (changed.length ? changed.length + " script(s) alterado(s) desde " + base.base + " com ?v= novo" : "nenhum script alterado desde " + base.base)
    );
} catch (err) {
  fail("T13 cache-bust: " + (err.message || String(err)));
}

if (failed) {
  console.error("\n" + failed + " falha(s)");
  process.exit(1);
}
console.log("\nself-check: tudo certo");
