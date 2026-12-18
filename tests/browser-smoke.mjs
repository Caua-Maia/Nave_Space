// Node 20+ e playwright-core. Use SMOKE_BROWSER=msedge para testar o Edge.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright-core");
const channel = process.env.SMOKE_BROWSER || "chrome";
const artifacts = process.env.SMOKE_ARTIFACTS;
const base = process.env.SMOKE_BASE === "/" ? "/" : "/Nave_Space/";
const packaged = process.env.SMOKE_ROOT;
const root = packaged ? pathToFileURL(resolve(packaged) + sep) : new URL("../", import.meta.url);
const cacheName = (await readFile(new URL("sw.js", root), "utf8")).match(/const CACHE = "([^"]+)"/)[1];
const version = +cacheName.split("-v").at(-1);
const oldName = "space-survivor-v" + (version - 1);
let legacy = false;
const errors = [];
const types = { html: "text/html", js: "text/javascript", css: "text/css", png: "image/png", json: "application/json" };
const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  const file = path.startsWith(base) && (path.slice(base.length) || "index.html");
  try {
    if (!/^(index\.html|feedback\.html|manifest\.json|sw\.js|(?:js|css|icons)\/[\w/-]+\.(js|css|png))$/.test(file)) throw Error();
    // O PC do desenvolvedor pode ter o lab ligado. O workflow valida o arquivo real antes de publicar.
    let content = await readFile(new URL(file, root));
    if (legacy && file === "index.html") {
      content = content.toString().replace("sw.js?v=" + version, "sw.js?v=" + (version - 1));
    }
    if (legacy && file === "sw.js") content = content.toString().replace(cacheName, oldName);
    if (!packaged && file === "js/dev/dev-lab-defaults.js") {
      content = content.toString().replace(/enabled:\s*true/, "enabled: false");
    }
    res.writeHead(200, {
      "Content-Type": types[file.split(".").at(-1)],
      "Content-Security-Policy": "connect-src 'self'",
    });
    res.end(content);
  } catch {
    errors.push(`404 ${path}`);
    res.writeHead(404).end();
  }
});

async function capture(page, name) {
  if (artifacts) await page.screenshot({ path: join(artifacts, name + ".png") });
}

async function pause(page) {
  await page.keyboard.press("Escape");
  await page.locator("#view-pause").waitFor();
  assert.equal(await page.evaluate(() => GameBridge.k.getState()), "pause");
}

async function start(page, ship) {
  assert.equal(await page.locator("#ship-grid [data-ship]").count(), 3);
  await page.locator(`[data-ship="${ship}"]`).click();
  await page.locator("#btn-ship-go").click();
  await page.locator("#hud").waitFor();
  await page.waitForFunction(() => GameBridge.k.getElapsed() > 0);
  assert.equal(await page.evaluate(() => GameBridge.k.getPlayer().shipId), ship);
}

async function upgrades(page, mobile = false) {
  // Avança somente o relógio da onda. O loop real abre, pausa e retoma o jogo.
  await page.evaluate(() => GameBridge.k.setWaveTime(21.999));
  const cards = page.locator("[data-upgrade]");
  await page.locator("#view-upgrade").waitFor();
  assert.equal(await cards.count(), 3);
  const before = await page.locator(".upgrade-card strong").allTextContents();
  assert.equal(new Set(before).size, 3);
  const time = await page.evaluate(() => GameBridge.k.getElapsed());
  await capture(page, mobile ? "upgrade-mobile" : "upgrade");
  await page.locator("#btn-reroll").click();
  const after = await page.locator(".upgrade-card strong").allTextContents();
  assert.ok(after.every(name => !before.includes(name)));
  assert.equal(await page.evaluate(() => GameBridge.k.getElapsed()), time);
  if (mobile) await cards.first().tap();
  else await page.keyboard.press("1");
  await page.waitForFunction(t => GameBridge.k.getElapsed() > t, time);
  assert.equal(await page.evaluate(() => Object.values(GameBridge.k.getPlayer().build.levels).reduce((a,b) => a+b)), 1);
  // A mesma sequência mata alvos sem disparar de novo. O painel deve reagir de imediato.
  await page.evaluate(() => {
    const k = GameBridge.k, p = k.getPlayer();
    for (let i = 0; i < 6; i++) {
      const a = Math.PI * (i + .5) / 3;
      const en = spawnPooledEnemy(k.getEnemies(), p.x + 95 * Math.cos(a), p.y + 95 * Math.sin(a), "chaser", 1);
      en.hp = .25;
      en.speed = 0;
    }
  });
  if (mobile) await page.locator("#pulse").tap();
  else await page.keyboard.press("q");
  await page.waitForFunction(() => GameBridge.k.getPlayer().build.pulseLeft > 0);
  await page.waitForFunction(() => GameBridge.k.getPlayer().build.kills >= 6);
  assert.equal(await page.locator("#combo-hits").innerText(), "6 ACERTOS");
  assert.equal(await page.locator("#combo").innerText(), mobile ? "×3" : "×2");
  await capture(page, mobile ? "pulse-mobile" : "pulse");
  console.log("ok melhorias • pausa, três opções, troca, escolha e pulso", mobile ? "por toque" : "por teclado");
}

async function desktop(page) {
  assert.equal(await page.locator("#btn-dev").isVisible(), false);
  await page.locator("#btn-options").click();
  await page.locator("#opt-reduce").check();
  await page.locator("#opt-contrast").check();
  await page.locator("#opt-hud").selectOption("115");
  await page.locator("#opt-text").selectOption("115");
  await page.locator("#opt-fire").selectOption("toggle");
  await page.locator("#opt-pulse").selectOption("KeyE");
  await page.locator("#btn-opt-back").click();
  await page.reload();
  await page.locator("#view-title").waitFor();
  assert.deepEqual(await page.evaluate(() => [
    window.GameReducedMotion, document.body.dataset.contrast, Save.load().options.hudScale,
    Save.load().options.textScale, Save.load().options.fireMode, Input.pulseLabel()
  ]), [true, "1", 115, 115, "toggle", "E"]);
  await page.locator("#btn-help").click();
  assert.equal(await page.locator("#help-pulse").innerText(), "E");
  await page.locator("#btn-help-back").click();
  await page.locator("#btn-options").click();
  await capture(page, "options");
  await page.locator("#btn-opt-reset").click();
  await page.locator("#btn-opt-back").click();
  assert.equal(await page.evaluate(() => Input.pulseLabel()), "Q");
  console.log("ok opções • persistência, contraste, movimento reduzido, escalas, disparo e tecla do pulso");
  await page.locator("#pilot-name").fill("Teste local");
  await page.locator("#btn-survival").click();
  await page.locator("#paint-title").click();
  assert.equal(await page.locator("[data-paint=aurora]").isDisabled(), true);
  await page.locator("#paint-title").click();
  await capture(page, "hangar");
  await start(page, "dardo");
  assert.equal(await page.locator("#dev-stats").isVisible(), false);
  await page.keyboard.down("d");
  await page.mouse.move(960, 360);
  await page.keyboard.down("Space");
  await page.waitForFunction(() => GameBridge.k.getPlayer().x > GameBridge.k.getW() / 2
    && GameBridge.k.getBullets().some(b => b.fromPlayer && b.vx > 0));
  await page.keyboard.up("Space");
  await page.keyboard.up("d");
  await capture(page, "survival");
  await upgrades(page);
  await pause(page);
  const time = await page.evaluate(() => GameBridge.k.getElapsed());
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await page.evaluate(() => GameBridge.k.getElapsed()), time);
  await page.locator("#btn-resume").click();
  await page.waitForFunction(t => GameBridge.k.getElapsed() > t, time);

  // Colisão determinística, sem pular o processamento de dano ou chamar gameOver().
  await page.evaluate(() => {
    const k = GameBridge.k;
    const p = k.getPlayer();
    Object.assign(p, { hp: 1, iframes: 0, shield: 0, vx: 0, vy: 0 });
    spawnPooledBullet(k.getBullets(), p.x, p.y, 0, 1, false, "#ffb347", 16);
  });
  await page.locator("#view-over").waitFor();
  assert.match(await page.locator("#over-text").textContent(), /Causa: Disparo inimigo/);
  assert.match(await page.locator("#over-reward").textContent(), /^\+1 crédito ·/);
  await capture(page, "game-over");
  const [report] = await Promise.all([page.waitForEvent("download"), page.locator("#btn-flight-report").click()]);
  const reportText = await readFile(await report.path(), "utf8");
  assert.doesNotMatch(reportText, /Teste local|name|token|pilotId|run_id|uid/i);
  const logs = JSON.parse(reportText).events;
  assert.equal(logs[0].event, "run_started");
  assert.equal(logs.at(-1).event, "run_ended");
  assert.equal(logs.at(-1).pulses, 1);
  assert.equal(logs.at(-1).cause, "Disparo inimigo");
  const [feedback] = await Promise.all([page.waitForEvent("popup"), page.locator("a.feedback-link").click()]);
  await feedback.waitForLoadState();
  assert.equal(await feedback.locator("textarea").count(), 7);
  await feedback.locator("textarea").first().fill("Teste de voo");
  const [download] = await Promise.all([feedback.waitForEvent("download"), feedback.locator("button").click()]);
  assert.match(await readFile(await download.path(), "utf8"), /Teste de voo/);
  await feedback.close();
  console.log("ok feedback • sete perguntas e arquivo local");
  await page.locator("#btn-save-score").click();
  await page.locator("#btn-retry").click();
  await page.waitForFunction(() => GameBridge.k.getState() === "play" && GameBridge.k.getElapsed() > 0);
  assert.equal(await page.evaluate(() => GameBridge.k.getPlayer().hp === GameBridge.k.getPlayer().maxHp), true);
  assert.equal(await page.evaluate(() => RunUpgrades.summary(GameBridge.k.getPlayer().build)), "");
  await pause(page);
  await page.locator("#btn-pause-menu").click();
  await page.reload();
  await page.locator("#view-title").waitFor();
  assert.equal(await page.locator("#pilot-name").inputValue(), "Teste local");
  assert.equal(await page.evaluate(() => Save.load().shipId), "dardo");
  assert.equal(await page.evaluate(() => Save.load().career.credits), 1);
  await page.locator("#btn-options").click();
  await page.locator("#hangar-transfer summary").click();
  const [copy] = await Promise.all([page.waitForEvent("download"), page.locator("#btn-export-hangar").click()]);
  const raw = await readFile(await copy.path(), "utf8");
  assert.doesNotMatch(raw, /pilotId|Teste local|token|uid|Board|bestScore/);
  const upload = text => page.locator("#hangar-file").setInputFiles({
    name: "hangar.json", mimeType: "application/json", buffer: Buffer.from(text)
  });
  await upload("{");
  await page.locator("#hangar-status").filter({ hasText: "inválida" }).waitFor();
  assert.equal(await page.locator("#btn-restore-hangar").isVisible(), false);
  const id = await page.evaluate(() => {
    Save.setShip("bastiao");
    Save.setOptions({ pulseKey: "KeyE" });
    return Save.getPilotId();
  });
  await upload(raw);
  await page.locator("#btn-restore-hangar").waitFor();
  assert.equal(await page.evaluate(() => Save.load().shipId), "bastiao");
  await page.locator("#btn-restore-hangar").click();
  assert.deepEqual(await page.evaluate(() => [
    Save.getPilotId(), Save.load().shipId, Save.load().career.credits, Input.pulseLabel()
  ]), [id, "dardo", 1, "Q"]);
  await page.locator("#btn-opt-back").click();
  console.log("ok hangar • download, rejeição de arquivo inválido, prévia, confirmação e identidade preservada");
  await page.locator("#btn-ranks").click();
  await page.locator("#rank-survival li").filter({ hasText: "Teste local" }).waitFor();
  console.log("ok desktop • hangar, movimento, tiro, pausa, colisão fatal, retry, save e ranking local");
}

async function bosses(page) {
  for (const [id, ship] of [["titan", "lanca"], ["prisma", "dardo"], ["orbita", "bastiao"]]) {
    await page.locator("#btn-dev").click();
    await page.locator(`[data-dev-fight="mega:${id}"]`).click();
    await start(page, ship);
    assert.equal(await page.evaluate(() => GameBridge.k.getMode()), "devlab");
    assert.equal(await page.evaluate(() => GameBridge.k.getRunId()), null);
    if (id === "orbita") {
      await page.keyboard.down("d");
      await page.waitForFunction(() => GameBridge.k.getPlayer().x > 960);
      await page.keyboard.up("d");
    }
    await page.waitForFunction(() => GameBridge.k.getBossState() === "FIGHT", null, { timeout: 30000 });
    assert.equal(await page.evaluate(() => GameBridge.k.getMegaBoss()?.profileId), id);
    await page.locator("#boss-hud-mega").waitFor();
    const fightStart = await page.evaluate(() => GameBridge.k.getElapsed());
    await page.mouse.move(640, id === "orbita" ? 346 : 100);
    await page.mouse.down();
    await page.waitForFunction(t => GameBridge.k.getElapsed() > t + 1.25, fightStart);
    await page.mouse.up();
    const stats = page.locator("#dev-stats").filter({ hasText: /\d+\s*FPS/i });
    await stats.waitFor();
    console.log("ok DEV", id, ship, (await stats.innerText()).replace(/\s+/g, " "));
    await capture(page, id);
    await pause(page);
    await page.locator("#btn-pause-menu").click();
    assert.equal(await page.locator("#dev-stats").isVisible(), false);
  }
}

async function mobile(page) {
  await page.locator("#btn-survival").tap();
  await start(page, "lanca");
  assert.equal(await page.evaluate(() => Platform.isMobile()), true);
  const stick = await page.locator('[data-stick="right"]').boundingBox();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart", touchPoints: [{ x: stick.x + stick.width / 2, y: stick.y + stick.height * 0.1 }],
  });
  await page.waitForFunction(() => GameBridge.k.getBullets().some(b => b.fromPlayer && b.vy < 0));
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await capture(page, "mobile");
  await upgrades(page, true);
  await page.locator("#touch-pause").tap();
  await page.locator("#view-pause").waitFor();
  const relativePosition = () => {
    const k = GameBridge.k;
    return [k.getPlayer().x / k.getW(), k.getPlayer().y / k.getH()];
  };
  const before = await page.evaluate(relativePosition);
  await page.setViewportSize({width: 844, height: 390});
  await page.waitForFunction(() => GameBridge.k.getW() === 1688 && GameBridge.k.getH() === 780);
  const after = await page.evaluate(relativePosition);
  assert.ok(before.every((v, i) => Math.abs(after[i] - v) < 0.001), "posição relativa após rotação");
  await page.locator("#btn-resume").tap();
  await page.waitForFunction(() => GameBridge.k.getState() === "play");
  await capture(page, "mobile-landscape");
  await page.locator("#touch-pause").tap();
  await page.locator("#view-pause").waitFor();
  console.log("ok mobile • 390×844 e 844×390, DPR 2, tiro, pausa, rotação e retomada por toque");
  if (process.env.SMOKE_STRESS === "1") await mobileLoad(page);
}

// Cenário artificial e opcional. Mede os intervalos de animação sem alterar o jogo distribuído.
async function mobileLoad(page) {
  await page.locator("#btn-resume").tap();
  const sample = await page.evaluate(async () => {
    const k = GameBridge.k, w = k.getW(), h = k.getH();
    const enemies = k.getEnemies(), shots = k.getBullets();
    k.setSpawningEnabled(false);
    k.getPlayer().iframes = 60;
    const frame = () => new Promise(requestAnimationFrame);
    const start = await frame();
    let last = start, burstAt = 0, seq = 0, peak = 0;
    const durations = [];
    do {
      while (enemies.length < 20) {
        const a = seq++ * 2.4;
        spawnPooledEnemy(enemies, w * (0.5 + Math.sin(a) * 0.42), h * (0.5 + Math.cos(a) * 0.42),
          ["block", "orbit", "shooter", "chaser"][seq % 4], 3);
      }
      while (shots.length < 160) {
        const x = 32 + (seq * 173) % (w - 64);
        const y = 32 + (seq * 97) % (h - 64);
        const friendly = seq % 4 === 0;
        spawnPooledBullet(shots, x, y, seq++ * 2.4, 230, friendly, friendly ? "#4de8ff" : "#ff804d", 5);
      }
      if (last >= burstAt) {
        k.burst(w / 2, h / 2, "#ffe566", 48, 280);
        burstAt = last + 150;
      }
      peak = Math.max(peak, shots.length);
      const now = await frame();
      durations.push(now - last);
      last = now;
      if (k.getState() !== "play") throw Error("A simulação saiu da partida");
    } while (last - start < 8000);
    durations.sort((a, b) => a - b);
    return {
      frames: durations.length, fps: +(durations.length * 1000 / (last - start)).toFixed(1),
      p95ms: +durations[Math.ceil(durations.length * .95) - 1].toFixed(1), maxMs: +durations.at(-1).toFixed(1),
      peakShots: peak, gameSeconds: +k.getElapsed().toFixed(2)
    };
  });
  assert.ok(sample.frames > 1 && sample.peakShots >= 160 && sample.gameSeconds > 1);
  console.log("ok carga móvel emulada • 8 s, 20 inimigos, 160+ projéteis e rajadas de partículas", sample);
  await capture(page, "mobile-load");
}

async function updateWorker(page, url) {
  // Mesmo protocolo de instalação, cache e URL de registro da versão anterior.
  legacy = true;
  try {
    await page.goto(url, { waitUntil: "networkidle" });
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    assert.ok(await page.evaluate(name => caches.has(name), oldName));
    await page.evaluate(() => Save.setOptions({ pulseKey: "KeyE" }));
  } finally {
    legacy = false;
  }
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForFunction(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting);
  assert.ok(await page.evaluate(name => caches.has(name), oldName));
  const context = page.context();
  await page.close();
  const next = await context.newPage();
  await next.goto(url, { waitUntil: "networkidle" });
  await next.waitForFunction(async ([oldCache, cache]) =>
    await caches.has(cache) && !await caches.has(oldCache), [oldName, cacheName]);
  await context.setOffline(true);
  assert.ok((await next.reload()).fromServiceWorker());
  assert.equal(await next.evaluate(() => Save.load().options.pulseKey), "KeyE");
  await next.locator("#btn-enter").click();
  await next.locator("#btn-survival").click();
  await start(next, "bastiao");
  assert.equal(await next.evaluate(() => typeof GameCombat.pulse), "function");
  console.log("ok atualização simulada •", oldName, "→", cacheName, "com preferências e recarga offline");
}

async function offline(page, url) {
  // A primeira recarga já deve funcionar offline, sem aquecer URLs ?v= pelo SW.
  let navigations = 0;
  page.on("request", req => { if (req.isNavigationRequest()) navigations++; });
  await page.goto(url, { waitUntil: "networkidle" });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  const script = await page.evaluate(async () => (await navigator.serviceWorker.ready).active.scriptURL);
  assert.equal(navigations, 1, "SW não deve recarregar a aba no primeiro boot");
  await page.context().setOffline(true);
  const response = await page.reload();
  assert.ok(response.fromServiceWorker(), "HTML offline deve vir do service worker");
  await page.locator("#btn-enter").click();
  await page.locator("#btn-survival").click();
  await start(page, "lanca");
  console.log("ok offline • boot e sobrevivência apenas com precache do SW", script.split("/").at(-1));
}

const browser = await chromium.launch({ channel, headless: true });
try {
  console.log(channel, browser.version(), process.env.SMOKE_PREVIEW === "1" ? "• pacote sem nuvem" : "• Supabase simulado sem conexão");
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${server.address().port}${base}`;
  for (const test of [desktop, bosses, mobile, offline, updateWorker]) {
    const context = await browser.newContext(test === mobile
      ? { isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 }
      : { viewport: { width: 1280, height: 720 } });
    if (process.env.SMOKE_PREVIEW === "1") {
      context.on("request", req => {
        if (/^https?:/.test(req.url()) && !req.url().startsWith(url)) errors.push("Acesso externo no pacote de teste");
      });
    }
    await context.addInitScript(({ dev, preview }) => {
      if (dev) localStorage.setItem("space-survivor-dev-unlock-v1", "1");
      if (preview) return;
      const fetch = window.fetch;
      window.fetch = (url, ...args) => new URL(url, location.href).hostname.endsWith(".supabase.co")
        ? Promise.reject(new TypeError("Supabase offline (smoke)"))
        : fetch(url, ...args);
    }, { dev: test === bosses, preview: process.env.SMOKE_PREVIEW === "1" });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    page.on("pageerror", e => errors.push(e.stack || e.message));
    page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
    page.on("dialog", d => { errors.push(d.message()); d.dismiss(); });
    page.on("response", r => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
    try {
      if (test !== offline && test !== updateWorker) {
        await page.goto(url, { waitUntil: "networkidle" });
        await page.locator("#btn-enter").click();
        await page.locator("#view-title").waitFor();
      }
      await test(page, url);
      assert.deepEqual(errors, []);
    } catch (error) {
      await capture(page, "failure-" + test.name).catch(() => {});
      console.error(test.name, error, errors.splice(0));
      process.exitCode = 1;
    } finally {
      await context.close();
    }
  }
  if (!process.exitCode) console.log("ok smoke • sem exceções, erros de console ou 404");
} finally {
  await browser.close();
  server.close();
}
