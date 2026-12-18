(function () {
  "use strict";
  const Game = (() => {
  /** Flag de modo (js/features.js). Sem o arquivo, tudo desligado. */
  function featureOn(k) {
    return typeof Features !== "undefined" && Features.on(k);
  }

  function devLabUnlocked() {
    return typeof DevAccess !== "undefined" && DevAccess.isUnlocked();
  }
  let canvas, ctx, w, h;
  let state = "menu";
  let last = 0;
  let rafId = 0;
  let menuPollTimer = 0;
  let player;
  let bullets = [];
  let heartShots = [];
  let rocks = [];
  let enemies = [];
  let bosses = [];
  let particles = [];
  let powers = [];
  let stars = [];
  let score = 0;
  let stageScore = 0;
  let stageStartScore = 0;
  let combo = 0;
  let comboTime = 0;
  let wave = 1;
  let waveTime = 0;
  let elapsed = 0;
  let spawnRock = 0;
  let spawnEnemy = 0;
  let spawnHeal = 8;
  let shake = 0;
  let mode = "survival";
  let stageId = 1;
  let bossPhase = false;
  let stageDone = false;
  let pendingStage = 1;
  let scoreSaved = false;
  let lastSaveOk = false;
  let saveInFlight = false;
  let saveCooldownUntil = 0;
  /** Partida aberta no servidor (rpc/start_run). Sem runId a partida não vale para o ranking global. */
  let runId = null;
  let runTicket = 0;
  let startFailReason = "";
  let localSavedSignature = "";
  let lastSaveSignature = "";
  let lastBossWave = 0;
  let surgeTimer = 14;
  let diffTier = 1;
  let survJitter = 1;
  let survJitterSec = -1;
  let selectedShipId = "lanca";
  let pendingMode = "survival";
  let pendingDevFight = { type: "mega", id: "titan" };
  let optionsFrom = "title";
  let remote = null;
  let remoteGoal = null;
  let linkAcc = 0;
  let linkLive = false;
  let linkName = "Piloto";
  let linkShip = "lanca";
  let linkHello = 0;
  let linkPendingCode = "";
  let megaBoss = null;
  let bossDrones = [];
  /** Anéis de choque das explosões em área (só visual). */
  let blastRings = [];
  let bossDroneTimer = 0;
  let bossState = "INACTIVE";
  let bossIntroTimer = 0;
  let bossWarnTimer = 0;
  let survivalMegaTypeId = "titan";
  let comboGraceLeft = 0;
  let comboWasLocked = false;
  let comboSinceHit = 0;
  let hitStopLeft = 0;
  const COMBO_IDLE_GRACE = 3;
  const HIT_STOP_BOSS_MS = 0.048;
  const HIT_STOP_BIG_MS = 0.043;
  let spawningEnabled = true;
  let emillyWasOn = false;
  let worldSeq = 1;
  let els = {};
  let devStats = null;
  let flashTimer;

  function clearFlash() {
    clearTimeout(flashTimer);
    els.flash.style.opacity = "0";
  }

  function showFlash(message, ms) {
    clearTimeout(flashTimer);
    els.flash.textContent = message;
    els.flash.style.opacity = "1";
    flashTimer = setTimeout(clearFlash, ms);
  }
  // Eventos mínimos da aba, sem nome, identificador, armazenamento ou envio.
  const sessionEvents = [];
  function recordEvent(event, detail = {}) {
    if (sessionEvents.length >= 64) sessionEvents.shift();
    sessionEvents.push({ event, ...detail });
  }

  function beginBossStats(boss) {
    const build = player?.build;
    if (build) {
      build.firstBoss ??= elapsed;
      build.bossStart = elapsed;
    }
    recordEvent("boss_started", { boss, wave, mode, seconds: Math.floor(elapsed) });
  }

  function finishFlight(reason) {
    const b = player.build;
    if (!b) return;
    const perMinute = n => elapsed > 0 ? Math.round(n * 60 / elapsed) : 0;
    recordEvent("run_ended", {
      ship: player.shipId, wave, seconds: Math.floor(elapsed), score, reason,
      cause: reason === "death" ? player.lastDamageSource : null,
      firstHitSeconds: b.firstHit == null ? null : Math.round(b.firstHit * 10) / 10,
      kills: b.kills, bosses: b.bosses, pulses: b.pulses, bestCombo: b.bestCombo,
      killsPerMinute: perMinute(b.kills), scorePerMinute: perMinute(score),
      firstBossSeconds: b.firstBoss == null ? null : Math.floor(b.firstBoss),
      upgrades: RunUpgrades.summary(b), rerolls: 2 - b.rerolls, skipped: b.skipped || 0,
    });
  }

  function setDevStats(active) {
    devStats = active && debugKeysAllowed()
      ? { frames: 0, ms: 0, peak: 0, contacts: 0 }
      : null;
    if (!els.devStats) return;
    els.devStats.classList.toggle("hidden", !devStats);
    els.devStats.textContent = devStats ? "FPS …" : "";
  }

  function measureDevFrame(ms, contacts) {
    if (!devStats || !(ms > 0)) return;
    const d = devStats;
    d.frames++;
    d.ms += ms;
    d.peak = Math.max(d.peak, ms);
    d.contacts += contacts;
    if (d.ms < 500) return;
    const actors = 1 + rocks.length + enemies.length + powers.length + bosses.length + bossDrones.length + (megaBoss ? 1 : 0);
    els.devStats.textContent = [
      `${Math.round(1000 * d.frames / d.ms)} FPS · ${(d.ms / d.frames).toFixed(1)} ms · máx ${d.peak.toFixed(1)}`,
      `Ent ${actors} · Balas ${bullets.length + heartShots.length} · Part ${particles.length}`,
      `Colisões/quadro ${(d.contacts / d.frames).toFixed(2)}`,
      `Livres I ${EnemyPool.available()} B ${BulletPool.available()} P ${ParticlePool.available()}`,
    ].join("\n");
    d.frames = d.ms = d.contacts = 0;
  }

  function data() {
    return Save.load();
  }

  function typing() {
    const el = document.activeElement;
    return el && el.tagName === "INPUT";
  }

  function multiplier() {
    const step = comboHitsPerMult(player ? player.shipId : "lanca");
    return Math.min(5, 1 + Math.floor(combo / step));
  }

  function rumble(ms, mag) {
    if (document.body.dataset.vibrate === "0") return;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) {
      if (p && p.vibrationActuator) {
        p.vibrationActuator
          .playEffect("dual-rumble", {
            duration: ms,
            strongMagnitude: mag,
            weakMagnitude: mag * 0.6,
          })
          .catch(() => {});
      }
    }
    if (typeof Settings !== "undefined") Settings.pulse(ms);
  }

  function burst(x, y, color, n, speed) {
    const limit = window.GameReducedMotion ? 120 : 420;
    const count = Math.min(n, limit - particles.length);
    for (let i = 0; i < count; i++) {
      particles.push(ParticlePool.obtain(x, y, color, speed));
    }
  }

  function cutBullet(i) {
    const b = bullets[i];
    if (b && typeof BulletPool !== "undefined") BulletPool.release(b);
    bullets.splice(i, 1);
  }

  function drainBullets(list) {
    if (!list || !list.length) return;
    for (let i = 0; i < list.length; i++) {
      if (typeof BulletPool !== "undefined") BulletPool.release(list[i]);
    }
    list.length = 0;
  }

  function drainEnemies(list) {
    if (!list || !list.length) return;
    for (let i = 0; i < list.length; i++) {
      if (typeof EnemyPool !== "undefined") EnemyPool.release(list[i]);
    }
    list.length = 0;
  }

  function releaseEnemyAt(i) {
    if (i < 0 || i >= enemies.length) return;
    const en = enemies[i];
    if (en && typeof EnemyPool !== "undefined") EnemyPool.release(en);
    enemies.splice(i, 1);
  }

  function pruneLive(list, keep, release) {
    let n = 0;
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      if (keep(it)) list[n++] = it;
      else if (release) release(it);
    }
    list.length = n;
  }

  function makeStars() {
    stars = [];
    for (let i = 0; i < 90; i++) {
      stars.push({
        x: Math.random() * w,
        y: Math.random() * h,
        z: rand(0.2, 1.2),
        s: rand(0.6, 2.2),
      });
    }
  }

  function loopFrozen() {
    return state === "pause" || state === "upgrade" || state === "dead" || state === "clear" || state === "win";
  }

  function overlayOpen() {
    return GameUi.overlayOpen();
  }

  function gameplayFireAllowed() {
    return GameUi.gameplayFireAllowed();
  }

  function syncMenuPointer() {
    GameUi.syncMenuPointer();
  }

  function bindUiShield() {
    GameUi.bindUiShield();
  }

  function showView(name) {
    GameUi.showView(name);
  }

  function hideOverlay() {
    GameUi.hideOverlay();
  }

  function purgeSurvivalSession() {
    GameUi.purgeSurvivalSession();
  }

  function syncCoopButton() {
    GameUi.syncCoopButton();
  }

  function syncPauseSave() {
    GameUi.syncPauseSave();
  }

  function refreshTitle() {
    GameUi.refreshTitle();
  }

  function formatTime(t) {
    return GameUi.formatTime(t);
  }

  function fx(v) {
    return v / Math.max(1, w);
  }
  function ux(f) {
    return f * w;
  }
  function fy(v) {
    return v / Math.max(1, h);
  }
  function uy(f) {
    return f * h;
  }

  function isRunId(v) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(String(v || ""));
  }

  /** Fora da Sobrevivência (DEV, História) não há partida no servidor; resposta atrasada de start_run é descartada. */
  function dropRun() {
    runTicket += 1;
    runId = null;
  }

  /** Abre a partida no servidor sem travar o início; a resposta só vale se ainda for a mesma partida. */
  function requestRun() {
    dropRun();
    startFailReason = "";
    if (mode !== "survival" || typeof Cloud === "undefined" || typeof Cloud.startRun !== "function") return;
    const ticket = runTicket;
    Cloud.startRun(data().shipId)
      .then((id) => {
        if (ticket !== runTicket || mode !== "survival") return;
        if (isRunId(id)) runId = id;
        else startFailReason = (typeof Cloud.startReason === "function" && Cloud.startReason()) || "network";
      })
      .catch(() => {
        if (ticket === runTicket) startFailReason = "network";
      });
  }

  function buildSessionSnapshot() {
    return {
      v: 2,
      cw: w,
      ch: h,
      mode,
      runId,
      stageId,
      score,
      stageScore,
      stageStartScore,
      combo,
      comboTime,
      comboSinceHit,
      comboGraceLeft,
      comboWasLocked,
      wave,
      elapsed,
      bossPhase,
      stageDone,
      lastBossWave,
      spawnRock,
      spawnEnemy,
      spawnHeal,
      surgeTimer,
      diffTier,
      player: {
        shipId: player.shipId,
        x: fx(player.x),
        y: fy(player.y),
        vx: player.vx,
        vy: player.vy,
        hp: player.hp,
        aim: player.aim,
        rapid: player.rapid,
        shield: player.shield,
        multi: player.multi,
        cool: player.cool,
        iframes: player.iframes,
      },
      rocks: rocks.map((r) => ({
        x: fx(r.x),
        y: fy(r.y),
        size: r.size,
        vx: r.vx,
        vy: r.vy,
        hp: r.hp,
        rot: r.rot,
        spin: r.spin,
      })),
      enemies: enemies.map((e) => ({
        x: fx(e.x),
        y: fy(e.y),
        type: e.type,
        hp: e.hp,
        angle: e.angle,
        cool: e.cool,
        speed: e.speed,
      })),
      bosses: bosses.map((b) => ({
        x: fx(b.x),
        y: fy(b.y),
        kind: b.kind,
        hp: b.hp,
        angle: b.angle,
        cool: b.cool,
        t: b.t,
      })),
      bullets: bullets.map((b) => ({
        x: fx(b.x),
        y: fy(b.y),
        vx: b.vx,
        vy: b.vy,
        fromPlayer: b.fromPlayer,
        color: b.color,
        dmg: b.dmg,
        life: b.life,
        r: b.r,
      })),
      powers: powers.map((p) => ({ x: fx(p.x), y: fy(p.y), type: p.type, life: p.life })),
    };
  }

  function applySessionSnapshot(s) {
    drainBullets(bullets);
    drainEnemies(enemies);
    mode = s.mode;
    runTicket += 1;
    runId = isRunId(s.runId) ? s.runId : null;
    stageId = s.stageId;
    score = s.score;
    stageScore = s.stageScore;
    stageStartScore = s.stageStartScore;
    combo = s.combo;
    comboTime = s.comboTime;
    comboSinceHit = s.comboSinceHit || 0;
    comboGraceLeft = s.comboGraceLeft || 0;
    comboWasLocked = !!s.comboWasLocked;
    wave = s.wave;
    elapsed = s.elapsed;
    bossPhase = s.bossPhase;
    stageDone = s.stageDone;
    lastBossWave = s.lastBossWave;
    spawnRock = s.spawnRock;
    spawnEnemy = s.spawnEnemy;
    spawnHeal = s.spawnHeal;
    surgeTimer = s.surgeTimer ?? 14;
    diffTier = s.diffTier ?? 1;

    player = new Player(ux(s.player.x), uy(s.player.y), s.player.shipId);
    Object.assign(player, {
      vx: s.player.vx,
      vy: s.player.vy,
      hp: s.player.hp,
      aim: s.player.aim,
      rapid: s.player.rapid,
      shield: s.player.shield,
      multi: s.player.multi,
      cool: s.player.cool,
      iframes: s.player.iframes,
    });

    rocks = s.rocks.map((r) => {
      const a = new Asteroid(ux(r.x), uy(r.y), r.size, r.vx, r.vy);
      a.hp = r.hp;
      a.rot = r.rot;
      a.spin = r.spin;
      return a;
    });
    enemies = s.enemies.map((e) => {
      const en = spawnPooledEnemy(null, ux(e.x), uy(e.y), e.type, e.scale || 1);
      en.hp = e.hp;
      en.angle = e.angle;
      en.cool = e.cool;
      en.speed = e.speed;
      return en;
    });
    bosses = s.bosses.map((b) => {
      const boss = new Boss(ux(b.x), uy(b.y), b.kind);
      boss.hp = b.hp;
      boss.angle = b.angle;
      boss.cool = b.cool;
      boss.t = b.t;
      return boss;
    });
    bullets = s.bullets.map((b) => {
      const ang = Math.atan2(b.vy, b.vx);
      const spd = Math.hypot(b.vx, b.vy);
      const bullet = spawnPooledBullet(null, ux(b.x), uy(b.y), ang, spd, b.fromPlayer, b.color, b.dmg);
      bullet.life = b.life;
      bullet.r = b.r;
      return bullet;
    });
    powers = s.powers.map((p) => {
      const pu = new PowerUp(ux(p.x), uy(p.y), p.type);
      pu.life = p.life;
      return pu;
    });
    particles = [];
  }

  function saveRunSession() {
    if (mode === "link" || mode === "survival" || mode === "devlab") return false;
    if (state !== "play" && state !== "pause") return false;
    commitName(els.pilotName.value || data().name);
    Save.saveSession(buildSessionSnapshot());
    if (mode === "story") {
      persistStory({ nextStage: stageId, campaignScore: score });
    }
    refreshTitle();
    return true;
  }

  function continueSavedRun() {
    const s = data().session;
    if (!s) return;
    try {
      AudioFx.resume();
      applySessionSnapshot(s);
      if (typeof EasterEggStars !== "undefined") {
        EasterEggStars.reset();
        if (mode === "survival") EasterEggStars.onWave(wave, w, h, { likeSurvival });
      }
      state = "play";
      hideOverlay();
      els.hud.classList.remove("hidden");
    } catch (err) {
      console.error(err);
      Save.clearSession();
      refreshTitle();
      alert("Save corrompido — removido. Escolha História ou Sobrevivência.");
      goMenu();
    }
  }

  function boardRowKey(row) {
    const pid = String(row.pilotId || "")
      .trim()
      .toLowerCase();
    if (pid) return "id:" + pid;
    const name = String(row.name || "ANÔNIMO")
      .trim()
      .slice(0, 16)
      .toLowerCase();
    return "name:" + name;
  }

  function dedupeLocalBoard(list) {
    const best = new Map();
    (list || []).forEach((row) => {
      if (!row || typeof row !== "object") return;
      const name = String(row.name || "ANÔNIMO").slice(0, 16);
      const key = boardRowKey(row);
      const entry = {
        pilotId: row.pilotId || "",
        name,
        score: Number.isSafeInteger(row.score) ? Math.max(0, row.score) : 0,
        extra: row.extra || "",
        shipId: row.shipId,
      };
      const cur = best.get(key);
      if (!cur || entry.score > cur.score) best.set(key, entry);
    });
    return Array.from(best.values())
      .sort((a, b) => b.score - a.score)
      .slice(0, 10);
  }

  function shipRankLabel(id) {
    const spec = shipById(id);
    return spec && spec.name ? spec.name : "";
  }

  function fillRanks() {
    GameUi.fillRanks();
  }

  function linkHost() {
    return featureOn("online") && mode === "link" && typeof Net !== "undefined" && Net.role() === "host";
  }

  function linkGuest() {
    return featureOn("online") && mode === "link" && typeof Net !== "undefined" && Net.role() !== "host";
  }

  function likeSurvival() {
    return mode === "survival" || mode === "devlab" || linkHost();
  }

  /** Atalhos de debug (Shift/Alt/Ctrl+F8) só no modo DEV desbloqueado; nunca em partidas que valem ranking. */
  function debugKeysAllowed() {
    return likeDevLab() && devLabUnlocked();
  }

  /** Segunda barreira (além do gate do Input): o loop só obedece aos atalhos se debugKeysAllowed(). */
  function handleDebugMegaKeys(input) {
    if (!debugKeysAllowed() || megaEncounterActive()) return;
    if (input.debugMegaOrbita) announceSurvivalMega("orbita");
    else if (input.debugMegaPrisma) announceSurvivalMega("prisma");
    else if (input.debugMegaBoss) {
      const tid = typeof SurvivalMega !== "undefined" ? SurvivalMega.pickType(SurvivalMega.defeatedCount()) : "titan";
      announceSurvivalMega(tid);
    }
  }

  function likeDevLab() {
    return mode === "devlab";
  }

  function pilotTarget(ent) {
    if (mode === "link" && remote) {
      return dist2(ent, remote) < dist2(ent, player) ? remote : player;
    }
    return player;
  }

  function q3(n) {
    return Math.round(Number(n) * 1000) / 1000;
  }

  function markId(ent) {
    if (!ent.nid) ent.nid = worldSeq++;
    return ent.nid;
  }

  function megaEncounterActive() {
    if (bossState === "WARN") return true;
    return megaBoss && (bossState === "INTRO" || bossState === "FIGHT" || bossState === "OUTRO");
  }

  function emillyLove() {
    return typeof EasterEggStars !== "undefined" && EasterEggStars.isEmillyBuffActive();
  }

  function comboLocked() {
    return megaEncounterActive() || comboGraceLeft > 0 || emillyLove();
  }

  function comboTimerMax() {
    let base = typeof SurvivalMega !== "undefined" ? SurvivalMega.COMBO_TIMER_MAX : 2.1;
    if (player && player.shipId === "lanca") {
      base += shipPerks("lanca").comboTimerExtra || 0;
    }
    return base;
  }

  function tickSurvivalShipPerks(dt) {
    if (!likeSurvival() || !player || state !== "play") return;
    const perks = shipPerks(player.shipId);
    if (perks.scoreSurvivalInterval && perks.scoreSurvivalPoints) {
      player.survivalScoreAcc = (player.survivalScoreAcc || 0) + dt;
      if (player.survivalScoreAcc >= perks.scoreSurvivalInterval) {
        player.survivalScoreAcc -= perks.scoreSurvivalInterval;
        score += perks.scoreSurvivalPoints;
        stageScore += perks.scoreSurvivalPoints;
      }
    }
  }

  function bumpHitStop(sec) {
    hitStopLeft = Math.max(hitStopLeft, sec);
  }

  function updateCombo(dt) {
    const locked = comboLocked();
    if (locked) {
      if (combo > 0) comboTime = comboTimerMax();
      if (!megaEncounterActive() && comboGraceLeft > 0) comboGraceLeft -= dt;
      comboWasLocked = true;
      return;
    }
    if (comboWasLocked) {
      comboTime = comboTimerMax();
      comboSinceHit = 0;
      comboWasLocked = false;
    }
    if (combo <= 0) {
      comboTime = 0;
      comboSinceHit = 0;
      return;
    }
    comboSinceHit += dt;
    if (comboSinceHit <= COMBO_IDLE_GRACE) {
      comboTime = comboTimerMax();
      return;
    }
    comboTime -= dt;
    if (comboTime <= 0) {
      // O excedente acima do ×5 conta no recorde, sem manter o bônus por minutos.
      const excess = combo - 4 * comboHitsPerMult(player.shipId);
      combo -= Math.max(1, Math.floor(excess / 8));
      comboSinceHit = COMBO_IDLE_GRACE;
      comboTime = combo > 0 ? comboTimerMax() * 0.4 : 0;
    }
  }

  function caps() {
    const bossHere = bosses.length > 0 || (megaBoss && bossState === "FIGHT");
    if (likeSurvival()) {
      const d = survivalDifficulty();
      return {
        rockMax: bossHere ? Math.max(4, d.rockMax - 3) : d.rockMax,
        enemyMax: bossHere ? Math.max(2, d.enemyMax - 2) : d.enemyMax,
      };
    }
    const rockMax = bossHere ? 6 : Math.min(12, 6 + Math.floor(wave / 3));
    const enemyMax = bossHere ? 3 : Math.min(7, 3 + Math.floor(wave / 4));
    return { rockMax, enemyMax };
  }

  function survivalDifficulty() {
    const jitter = survJitter;
    const scale = 1 + wave * 0.045 + elapsed * 0.0055;
    diffTier = Math.floor(scale);
    return {
      scale,
      jitter,
      rockRate: Math.max(0.28, 2.35 - wave * 0.022 - elapsed * 0.0018) * jitter,
      enemyRate: Math.max(0.42, 6.1 - wave * 0.026 - elapsed * 0.0022) * jitter,
      rockMax: Math.min(22, 6 + Math.floor(wave * 0.14 + elapsed / 45)),
      enemyMax: Math.min(16, 4 + Math.floor(wave * 0.11 + elapsed / 55)),
      rockSpeed: 38 + wave * 3.2 + elapsed * 0.09,
      shooterChance: Math.min(0.78, 0.22 + wave * 0.005 + elapsed * 0.0009),
      healInterval: Math.max(8, 18 - wave * 0.06),
    };
  }

  function restoreAddsAfterClassicBoss() {
    if (megaEncounterActive()) return;
    spawningEnabled = !likeDevLab();
  }

  function spawnBoss(kind) {
    if (likeSurvival()) {
      rocks.length = 0;
      drainEnemies(enemies);
      for (let i = bullets.length - 1; i >= 0; i--) {
        const eb = bullets[i];
        if (eb.fromPlayer) continue;
        burst(eb.x, eb.y, "#9aa4c0", 3, 90);
        cutBullet(i);
      }
      spawningEnabled = false;
    }
    const p = spawnEdge(w, h, 90);
    bosses.push(new Boss(p.x, p.y, kind));
    beginBossStats(kind);
    AudioFx.boss();
    rumble(220, 0.45);
    showFlash(bosses[0].name, 700);
  }

  function dropHeal(x, y) {
    if (powers.filter((p) => p.type === "heal").length >= 2) return;
    powers.push(new PowerUp(x, y, "heal"));
  }

  function resetArena() {
    clearFlash();
    player = new Player(w * 0.5, h * 0.5, selectedShipId);
    drainBullets(bullets);
    bullets = [];
    heartShots = [];
    emillyWasOn = false;
    rocks = [];
    drainEnemies(enemies);
    enemies = [];
    bosses = [];
    particles = [];
    powers = [];
    combo = 0;
    comboTime = 0;
    comboSinceHit = 0;
    hitStopLeft = 0;
    stageScore = 0;
    wave = 1;
    elapsed = 0;
    spawnRock = 0.5;
    spawnEnemy = mode === "survival" ? 4 : 5;
    spawnHeal = 9;
    shake = 0;
    bossPhase = false;
    stageDone = false;
    surgeTimer = 14;
    diffTier = 1;
    survJitter = 0.88 + Math.random() * 0.28;
    survJitterSec = Math.floor(elapsed);
    megaBoss = null;
    bossDrones = [];
    blastRings = [];
    bossDroneTimer = 0;
    bossState = "INACTIVE";
    bossIntroTimer = 0;
    bossWarnTimer = 0;
    comboGraceLeft = 0;
    comboWasLocked = false;
    survivalMegaTypeId = "titan";
    if (typeof SurvivalMega !== "undefined") SurvivalMega.resetRun();
    spawningEnabled = !likeDevLab();
    if (typeof EasterEggStars !== "undefined") EasterEggStars.reset();
    AudioFx.bossWarningStop();
    AudioFx.beamLaserStop();
    if (els.bossHudMega) els.bossHudMega.classList.add("hidden");
    if (mode === "link" && !linkHost()) return;
    if (likeDevLab()) return;
    const n = mode === "story" ? 3 : 4;
    for (let i = 0; i < n; i++) {
      if (mode === "survival") {
        // O primeiro alvo fica no eixo de tiro inicial. Os demais cruzam a arena sem cercar a nave.
        if (i === 0) {
          const target = new Asteroid(player.x + Math.min(270, w * 0.32), player.y, 1, -21, 0);
          target.starter = true;
          rocks.push(target);
        } else {
          const x = [0, 0.15, 0.72, 0.26][i] * w;
          const y = [0, 0.62, 0.22, 0.88][i] * h;
          rocks.push(new Asteroid(x, y, i === 2 ? 3 : 2, i === 2 ? -30 : 22, i === 1 ? 32 : -20));
        }
      } else {
        const p = spawnEdge(w, h, 80);
        rocks.push(new Asteroid(p.x, p.y, 2 + (Math.random() < 0.5 ? 1 : 0)));
      }
    }
  }

  function startSurvival() {
    AudioFx.resume();
    commitName(els.pilotName.value);
    purgeSurvivalSession();
    // Só a sessão do próprio Sobrevivência: a partida salva da História (se houver) fica intacta.
    Save.clearSession("survival");
    mode = "survival";
    waveTime = 0;
    score = 0;
    stageStartScore = 0;
    lastBossWave = 0;
    resetArena();
    RunUpgrades.start(player);
    recordEvent("run_started", { ship: player.shipId });
    requestRun();
    setPilotSlot(player, "");
    const paint = Save.paints.find(p => p.id === data().career.paint);
    if (paint?.color) player.pilotColor = paint.color;
    if (els.btnSaveScore) els.btnSaveScore.classList.remove("hidden");
    if (els.overNameRow) els.overNameRow.classList.remove("hidden");
    state = "play";
    hideOverlay();
    els.hud.classList.remove("hidden");
    refreshTitle();
  }

  function parseDevFight(spec) {
    const parts = String(spec || "").split(":");
    const type = parts[0] === "mega" ? "mega" : "boss";
    const id = parts[1] || (type === "mega" ? "titan" : "mini_rock");
    const names = {
      titan: "TITAN HEXAGONAL",
      prisma: "PRISMA",
      orbita: "ÓRBITA",
      mini_rock: "FRAGMENTO-ALFA",
      mini_hunter: "INTERCEPTADOR",
      cruiser: "CRUZADOR",
      core: "NÚCLEO",
    };
    return { type, id, label: names[id] || id.toUpperCase() };
  }

  function openDevLab() {
    if (!devLabUnlocked()) return;
    AudioFx.resume();
    commitName(els.pilotName.value);
    state = "menu";
    showView("dev");
  }

  function pickDevFight(spec) {
    if (!devLabUnlocked()) return;
    pendingDevFight = parseDevFight(spec);
    openHangar("devlab");
  }

  function startDevLab() {
    if (!devLabUnlocked()) {
      goMenu();
      return;
    }
    AudioFx.resume();
    commitName(els.pilotName.value);
    mode = "devlab";
    dropRun();
    score = 0;
    stageStartScore = 0;
    lastBossWave = 9999;
    resetArena();
    setDevStats(true);
    last = 0;
    setPilotSlot(player, "");
    wave = 12;
    elapsed = 0;
    spawningEnabled = false;
    rocks.length = 0;
    drainEnemies(enemies);
    bosses.length = 0;
    if (els.btnSaveScore) els.btnSaveScore.classList.add("hidden");
    if (els.overNameRow) els.overNameRow.classList.add("hidden");
    state = "play";
    hideOverlay();
    els.hud.classList.remove("hidden");
    refreshTitle();
    const fight = pendingDevFight || parseDevFight("mega:titan");
    recordEvent("dev_fight_started", { boss: fight.id, ship: player.shipId });
    if (fight.type === "mega") announceSurvivalMega(fight.id);
    else spawnBoss(fight.id);
  }

  function openStoryBrief() {
    AudioFx.resume();
    commitName(els.pilotName.value);
    const s = data();
    pendingStage = Math.min(s.story.nextStage || 1, Story.stages.length);
    if (s.story.cleared >= Story.stages.length) pendingStage = 1;
    const st = Story.get(pendingStage);
    els.briefKicker.textContent = `FASE ${st.id} / ${Story.stages.length}`;
    els.briefTitle.textContent = st.title;
    els.briefText.textContent = st.briefing;
    if (st.type === "score") els.briefGoal.textContent = `Objetivo: ${st.target.toLocaleString("pt-BR")} pontos`;
    else if (st.type === "survive_boss") els.briefGoal.textContent = `Objetivo: sobreviver ${st.duration}s e derrotar o semi-boss`;
    else els.briefGoal.textContent = "Objetivo: derrotar o boss";
    showView("brief");
  }

  function startStoryStage(id) {
    Save.clearSession();
    mode = "story";
    dropRun();
    stageId = id;
    const s = data();
    score = s.story.campaignScore || 0;
    stageStartScore = score;
    lastBossWave = 0;
    resetArena();
    setPilotSlot(player, "");
    if (Story.get(id).type === "boss") spawnEnemy = 2.5;
    state = "play";
    hideOverlay();
    els.hud.classList.remove("hidden");
  }

  function persistStory(partial) {
    const s = data();
    Save.saveStory({ ...s.story, ...partial });
    if (typeof Cloud !== "undefined") Cloud.sync();
    refreshTitle();
  }

  function typedNameInvalid(value) {
    const raw = String(value == null ? "" : value).replace(/\s+/g, " ").trim();
    return raw.length > 0 && !Save.normalizeName(value);
  }

  function showNameHint(on) {
    const text = on ? cloudRankFailText("name_invalid") : "";
    if (els.nameHint) {
      els.nameHint.textContent = text;
      if (els.nameHint.classList) els.nameHint.classList.toggle("hidden", !on);
    }
    if (on && state === "dead" && els.saveMsg) els.saveMsg.textContent = text;
    if (on && state === "win" && els.winMsg) els.winMsg.textContent = text;
  }

  function commitName(value) {
    const invalid = typedNameInvalid(value);
    const name = Save.setName(value);
    if (typeof Cloud !== "undefined") Cloud.sync();
    if (els.pilotName) els.pilotName.value = name;
    if (els.overName && !els.overName.value) els.overName.value = name;
    if (els.winName && !els.winName.value) els.winName.value = name;
    refreshTitle();
    showNameHint(invalid);
    return name;
  }

  function openLayoutEdit() {
    if (state === "play") state = "pause";
    optionsFrom = state === "pause" ? "pause" : "title";
    els.overlay.classList.add("hidden");
    syncMenuPointer();
    Settings.beginEdit(() => {
      if (optionsFrom === "pause") showView("pause");
      else showView("title");
    });
  }

  function openOptions() {
    optionsFrom = state === "pause" ? "pause" : "title";
    Settings.fillForm();
    Settings.prepareTransfer(optionsFrom === "title");
    showView("options");
  }

  function closeOptions() {
    if (optionsFrom === "pause") showView("pause");
    else goMenu();
  }

  function enterHangar() {
    recordEvent("menu_enter");
    Save.setOptions({ introSeen: true });
    state = "menu";
    refreshTitle();
    showView("title");
  }

  function hangupLink() {
    linkLive = false;
    remote = null;
    remoteGoal = null;
    linkPendingCode = "";
    clearInterval(linkHello);
    linkHello = 0;
    document.body.classList.remove("link-role-host", "link-role-guest");
    if (els.viewLink) els.viewLink.classList.remove("hosting");
    if (typeof Net !== "undefined" && Net.role()) Net.leave();
    if (mode === "link") mode = "survival";
  }

  function goMenu() {
    clearFlash();
    if (mode === "survival" && state === "pause") finishFlight("menu");
    recordEvent("menu_enter");
    setDevStats(false);
    hangupLink();
    state = "menu";
    finishMegaBossCleanup();
    els.hud.classList.add("hidden");
    refreshTitle();
    showView("title");
  }

  function saveRunSignature(name) {
    const n = String(name || "")
      .trim()
      .toLowerCase();
    const sc = Math.floor(Number(score) || 0);
    if (state === "win") return `campaign|${sc}|${n}`;
    if (mode === "story") return `story_over|${stageId}|${sc}|${n}`;
    return `survival|${wave}|${sc}|${n}`;
  }

  /** Texto para cada recusa do submit_score (cliente_e_testes.md §1.1). */
  function cloudRankFailText(reason) {
    switch (reason) {
      case "run_invalid":
      case "run_used":
        return "Essa partida já foi enviada ou não vale para o ranking.";
      case "run_expired":
        return "A partida ficou aberta tempo demais (mais de 12 h) e não vale para o ranking.";
      case "rate_limit":
        return "Muitos envios seguidos; tente em alguns minutos.";
      case "name_invalid":
        return "Use 1 a 16 letras, números, espaço, ponto, hífen ou _.";
      case "too_fast":
      case "time_mismatch":
      case "wave_implausible":
      case "score_implausible":
      case "input_invalid":
        return "Envio recusado por pontuação incompatível com esta partida.";
      case "no_run":
        if (startFailReason === "rate_limit" || startFailReason === "busy") {
          return "Muitas partidas seguidas; esta não vale para o ranking.";
        }
        if (startFailReason === "rejected" || startFailReason === "auth") {
          return "Nuvem recusou o envio.";
        }
        return "Esta partida não vale para o ranking global (sem conexão no início).";
      case "rejected":
        return "Nuvem recusou o envio.";
      default:
        return "Nuvem indisponível — tente de novo depois.";
    }
  }

  /**
   * Grava no ranking local e, só na Sobrevivência com partida aberta no servidor, envia por Cloud.submitRun.
   * Resolve { where, ok, final, reason }. História/campanha fica só neste aparelho.
   */
  function publishRankEntry(msgEl, kind, entry, signature) {
    const who = entry.name || "ANÔNIMO";
    if (!signature || signature !== localSavedSignature) {
      Save.pushBoard(kind, entry);
      localSavedSignature = signature || "";
    }
    const localText = Save.isPersistent() ? `Registro de ${who} salvo neste aparelho.` : `Registro de ${who} disponível apenas nesta aba.`;
    if (kind !== "survival" || typeof Cloud === "undefined" || typeof Cloud.submitRun !== "function") {
      if (msgEl) msgEl.textContent = localText;
      return Promise.resolve({ where: "local", ok: false, final: true });
    }
    const sentRun = runId;
    const ticket = runTicket;
    const saveState = state;
    if (!sentRun) {
      if (msgEl) msgEl.textContent = `${localText} ${cloudRankFailText("no_run")}`;
      return Promise.resolve({ where: "local", ok: false, final: true });
    }
    if (msgEl) msgEl.textContent = "Salvando no ranking…";
    return Cloud.submitRun(sentRun, {
      name: entry.name,
      score: entry.score,
      wave: entry.wave,
      playSeconds: entry.playSeconds,
    })
      .catch(() => ({ ok: false, reason: "network", final: false }))
      .then((result) => {
        if (result.final && runId === sentRun) runId = null;
        const samePlay = ticket === runTicket && state === saveState;
        const text = result.ok
          ? Save.isPersistent() ? `Registro de ${result.name || who} salvo local e enviado ao ranking global.` : "Enviado ao ranking global. Registro local temporário."
          : `${localText} ${cloudRankFailText(result.reason)}`;
        if (samePlay && msgEl) msgEl.textContent = text;
        return { where: result.ok ? "cloud" : "local-fallback", ok: !!result.ok, final: !!result.final, reason: result.reason, stale: !samePlay };
      });
  }

  function gameOver() {
    if (state === "dead") return;
    setDevStats(false);
    finishMegaBossCleanup();
    state = "dead";
    Save.clearSession(mode);
    refreshTitle();
    AudioFx.lose();
    rumble(280, 0.7);
    scoreSaved = false;
    lastSaveOk = false;
    saveInFlight = false;
    saveCooldownUntil = 0;
    lastSaveSignature = "";
    els.saveMsg.textContent = "";
    const s = data();
    els.overName.value = s.name;
    if (mode === "link") {
      els.overText.textContent = `Dois pilotos · score ${score.toLocaleString("pt-BR")} · onda ${wave} · ${formatTime(elapsed)}`;
    } else if (mode === "story") {
      persistStory({ nextStage: stageId, campaignScore: stageStartScore });
      els.overText.textContent = `Fase ${stageId} · score da run ${score.toLocaleString("pt-BR")} · ao tentar de novo você volta ao início desta fase`;
    } else if (likeDevLab()) {
      const who = pendingDevFight && pendingDevFight.label ? pendingDevFight.label : "alvo";
      els.overText.textContent = `Lab DEV · ${who} · ${player.shipName || selectedShipId} · ${formatTime(elapsed)} · ranking desligado`;
    } else {
      els.overText.textContent = `Score ${score.toLocaleString("pt-BR")} · onda ${wave} · ${formatTime(elapsed)}`;
    }
    if (player.hp <= 0 && player.lastDamageSource) els.overText.textContent += ` · Causa: ${player.lastDamageSource}`;
    els.btnFlightReport.classList.toggle("hidden", mode !== "survival");
    els.overStats.textContent = "";
    els.overBuild.textContent = player.build ? RunUpgrades.summary(player.build) : "";
    els.overReward.textContent = "";
    if (mode === "survival") {
      recordEvent("player_died", { wave, cause: player.lastDamageSource });
      finishFlight("death");
      const b = player.build;
      const reward = Save.rewardFlight(wave, SurvivalMega.defeatedCount(), score, b.bestCombo);
      const best = reward.previous.toLocaleString("pt-BR");
      const record = score > reward.previous ? "Novo recorde! Anterior " + best : "Recorde local " + best;
      els.overStats.textContent = record + " · Melhor série " + b.bestCombo + " · Abates " + b.kills + " · Chefes " + b.bosses;
      els.overReward.textContent = reward.earned
        ? `+${creditLabel(reward.earned)}${reward.bonus ? " · objetivo da onda 4 concluído" : ""} · saldo ${reward.credits}`
        : "Chegue à onda 2 para ganhar 1 crédito de pintura.";
      els.overReward.textContent += " · " + reward.goal;
      if (!Save.isPersistent()) els.overReward.textContent += " · Progresso só nesta aba";
    }
    if (els.btnSaveScore) els.btnSaveScore.classList.toggle("hidden", mode === "link" || likeDevLab());
    if (els.overNameRow) els.overNameRow.classList.toggle("hidden", mode === "link" || likeDevLab());
    els.hud.classList.add("hidden");
    showView("over");
  }

  function completeStage() {
    if (stageDone) return;
    stageDone = true;
    state = "clear";
    AudioFx.win();
    const next = stageId + 1;
    persistStory({
      nextStage: Math.min(next, Story.stages.length),
      campaignScore: score,
      cleared: Math.max(data().story.cleared, stageId),
    });
    if (stageId >= Story.stages.length) {
      state = "win";
      scoreSaved = false;
      lastSaveSignature = "";
      els.winMsg.textContent = "";
      els.winName.value = data().name;
      els.winText.textContent = `Campanha concluída · ${score.toLocaleString("pt-BR")} pontos`;
      els.hud.classList.add("hidden");
      showView("win");
      return;
    }
    els.clearText.textContent = `Fase ${stageId} ok. Score da campanha: ${score.toLocaleString("pt-BR")}. Próxima: ${Story.get(next).title}`;
    els.hud.classList.add("hidden");
    showView("clear");
  }

  function pauseToggle() {
    if (state === "play") {
      els.pauseBuild.textContent = player.build ? RunUpgrades.summary(player.build) : "";
      AudioFx.bossWarningStop();
      AudioFx.beamLaserStop();
      state = "pause";
      syncPauseSave();
      showView("pause");
    } else if (state === "pause") {
      if (bossState === "WARN" || bossState === "INTRO") AudioFx.bossWarningStart();
      if (megaBoss && ["BEAM_FIRE", "SWEEP_FIRE"].includes(megaBoss.currentPattern)) AudioFx.beamLaser();
      state = "play";
      hideOverlay();
    }
  }

  function registerComboHit() {
    combo += 1;
    if (player?.build) {
      player.build.firstHit ??= elapsed;
      player.build.bestCombo = Math.max(player.build.bestCombo, combo);
    }
    comboSinceHit = 0;
    comboTime = comboTimerMax();
  }

  function addScore(base, x, y, tags) {
    tags = tags || {};
    const build = player?.build;
    if (tags.enemy && build) build.kills++;
    if (tags.boss) {
      if (build) build.bosses++;
      recordEvent("boss_defeated", {
        boss: tags.kind || megaBoss?.profileId, wave, mode,
        seconds: build?.bossStart == null ? null : Math.round(elapsed - build.bossStart),
      });
    }
    let pts = base;
    const sid = tags.shipId || (player && player.shipId) || "lanca";
    const perks = shipPerks(sid);
    if (tags.vital && perks.scoreVitalMul) pts *= perks.scoreVitalMul;
    if (tags.boss && perks.scoreBossMul) pts *= perks.scoreBossMul;
    if (tags.enemy && perks.scoreFarmMul) pts *= perks.scoreFarmMul;
    const gained = Math.floor(pts * multiplier());
    score += gained;
    stageScore += gained;
    if (tags.starter) {
      powers.push(new PowerUp(x, y, "rapid"));
      return;
    }
    const low = player && player.hp < player.maxHp * 0.62;
    if (low && Math.random() < 0.2) dropHeal(x, y);
    else if (Math.random() < 0.09) powers.push(new PowerUp(x, y, pick(["rapid", "shield", "multi"])));
  }

  const combatHooks = { burst, addScore, registerComboHit, onCoreDown: triggerMegaBossDefeat };

  function damageEnemiesInPulse(ship, radius) {
    GameCombat.pulse(GameBridge.k, ship, radius, combatHooks);
  }

  function maybeSpawnSurvivalBoss() {
    if (likeDevLab()) return;
    if (!likeSurvival()) return;
    if (megaEncounterActive()) return;
    if (wave < 3) return;
    if (wave === lastBossWave) return;
    // Mega antes do boss clássico: um clássico vivo não pode fazer a onda do mega ser pulada
    // (a onda só é avaliada uma vez). announceSurvivalMega já limpa os bosses clássicos.
    if (typeof SurvivalMega !== "undefined") {
      if (wave >= SurvivalMega.MIN_WAVE && wave % SurvivalMega.WAVE_INTERVAL === 0) {
        lastBossWave = wave;
        announceSurvivalMega();
        return;
      }
    }
    if (bosses.length) return;
    const atBoss = wave % 8 === 0;
    const atMini = wave % 4 === 0;
    const chaos = wave > 20 && Math.random() < 0.12;
    if (!atBoss && !atMini && !chaos) return;
    lastBossWave = wave;
    let kind = "mini_rock";
    if (atBoss) {
      if (wave >= 48) kind = "core";
      else if (wave >= 24) kind = "cruiser";
      else kind = "mini_hunter";
    } else if (wave >= 12) kind = Math.random() < 0.55 ? "mini_hunter" : "mini_rock";
    if (chaos && wave >= 30) kind = Math.random() < 0.35 ? "cruiser" : kind;
    spawnBoss(kind);
  }

  function survivalSurge() {
    const d = survivalDifficulty();
    const n = Math.min(d.enemyMax + 2 - enemies.length, 2 + Math.floor(Math.random() * 3) + Math.floor(wave / 15));
    if (n <= 0) return;
    for (let i = 0; i < n; i++) {
      const p = spawnEdge(w, h, 8);
      const type = pickEnemyType(d.scale);
      spawnPooledEnemy(enemies, p.x, p.y, type, d.scale);
    }
    showFlash("SURTO!", 500);
  }

  function clearRocksNoScore() {
    rocks.forEach((r) => burst(r.x, r.y, "#ffb347", 8, 150));
    rocks = [];
  }

  function materializeMegaEntity() {
    if (megaBoss && megaBoss.survivalMode) return megaBoss;
    if (megaBoss) return megaBoss;
    const cycle = typeof SurvivalMega !== "undefined" ? SurvivalMega.defeatedCount() : 0;
    if (typeof SurvivalMega !== "undefined" && survivalMegaTypeId) {
      megaBoss = SurvivalMega.createInstance(survivalMegaTypeId, w * 0.5, -100, cycle, w, h, wave);
    } else {
      megaBoss = new MegaBoss(w * 0.5, -100);
      if (typeof SurvivalMega !== "undefined") SurvivalMega.scaleBoss(megaBoss, 0, mode === "story" ? 18 : wave);
    }
    megaBoss.introStartY = megaBoss.introStartY != null ? megaBoss.introStartY : -100;
    if (megaBoss.targetAnchorY == null) megaBoss.targetAnchorY = h * 0.22;
    bossDroneTimer = 0;
    bossDrones = [];
    if (els.bossHud) els.bossHud.classList.add("hidden");
    if (els.bossHudMega) els.bossHudMega.classList.remove("hidden");
    updateMegaBossHud();
    return megaBoss;
  }

  function announceSurvivalMega(forceTypeId) {
    if (!likeSurvival() || megaEncounterActive()) return;
    const cycle = typeof SurvivalMega !== "undefined" ? SurvivalMega.defeatedCount() : 0;
    survivalMegaTypeId =
      forceTypeId || (typeof SurvivalMega !== "undefined" ? SurvivalMega.pickType(cycle) : "titan");
    if (typeof SurvivalMega !== "undefined") SurvivalMega.startEncounter();
    rocks.length = 0;
    drainEnemies(enemies);
    // Boss clássico vivo sai de cena sem pontuar, com um "warp-out" para o jogador ver para onde ele foi.
    bosses.forEach((b) => {
      burst(b.x, b.y, b.color || "#ffffff", 36, 360);
      burst(b.x, b.y, "#ffffff", 18, 200);
      blastRings.push(new BlastRing(b.x, b.y, (b.r || 40) * 2, b.color || "#ffffff", 0.55));
    });
    // Balas inimigas em voo (inclusive as do clássico que saiu) somem com um puff: o WARN começa limpo.
    for (let i = bullets.length - 1; i >= 0; i--) {
      const eb = bullets[i];
      if (eb.fromPlayer) continue;
      burst(eb.x, eb.y, "#9aa4c0", 3, 90);
      cutBullet(i);
    }
    bosses.length = 0;
    if (els.bossHud) els.bossHud.classList.add("hidden");
    spawningEnabled = false;
    megaBoss = null;
    bossState = "WARN";
    bossWarnTimer = typeof SurvivalMega !== "undefined" ? SurvivalMega.WARN_SEC : 2.5;
    comboGraceLeft = 0;
    if (combo > 0) comboTime = comboTimerMax();
    const label =
      typeof SurvivalMega !== "undefined" ? SurvivalMega.def(survivalMegaTypeId).name : "MEGA BOSS";
    showFlash(`ALERTA — ${label}`, 900);
    AudioFx.bossWarningStart();
    rumble(120, 0.35);
    if (els.bossHudMega) els.bossHudMega.classList.add("hidden");
  }

  function spawnMegaBoss() {
    rocks.length = 0;
    drainEnemies(enemies);
    spawningEnabled = false;
    materializeMegaEntity();
    bossState = "INTRO";
    bossIntroTimer = 3;
    AudioFx.bossWarningStart();
  }

  function beginMegaBossEncounter() {
    if (megaBoss) return;
    spawnMegaBoss();
  }

  function triggerMegaBossDefeat() {
    if (!megaBoss || bossState !== "FIGHT") return;
    megaBoss.alive = false;
    if (typeof megaBoss.setFsm === "function") megaBoss.setFsm(BossFSM.DEFEATED);
    bossState = "OUTRO";
    bossIntroTimer = 2;
    addScore(megaBoss.score, megaBoss.x, megaBoss.y, { boss: true, shipId: player.shipId });
    bumpHitStop(HIT_STOP_BOSS_MS);
    burst(megaBoss.x, megaBoss.y, "#6688ff", 36, 280);
    AudioFx.explode(4);
    rumble(280, 0.75);
    if (megaBoss.survivalMode && typeof SurvivalMega !== "undefined") {
      SurvivalMega.onVictory();
      comboGraceLeft = SurvivalMega.COMBO_GRACE;
      comboTime = comboTimerMax();
      shake = Math.max(shake, 14);
      if (player.hp < player.maxHp) dropHeal(megaBoss.x, megaBoss.y);
      else if (Math.random() < 0.55) powers.push(new PowerUp(megaBoss.x, megaBoss.y, "shield"));
    }
    // O tiro vencedor ainda está sendo processado. Preserve os índices até o fim de collide().
    for (const shot of bullets) {
      if (shot.fromPlayer) continue;
      shot.life = 0;
      shot.ghost = true;
    }
    bossDrones.length = 0;
    AudioFx.beamLaserStop();
    AudioFx.bossWarningStop();
  }

  function finishMegaBossCleanup() {
    AudioFx.beamLaserStop();
    AudioFx.bossWarningStop();
    megaBoss = null;
    bossDrones = [];
    bossState = "INACTIVE";
    bossIntroTimer = 0;
    spawningEnabled = !likeDevLab();
    if (els.bossHudMega) els.bossHudMega.classList.add("hidden");
  }

  function tickMegaBossEncounter(dt) {
    if (bossState === "WARN") {
      bossWarnTimer -= dt;
      if (bossWarnTimer <= 0) {
        AudioFx.bossWarningStop();
        materializeMegaEntity();
        bossState = "INTRO";
        bossIntroTimer = 3;
        AudioFx.bossWarningStart();
      }
      return;
    }
    if (!megaBoss) return;
    if (bossState === "INTRO") {
      megaBoss.updateIntro(dt, w, h, player);
      bossIntroTimer -= dt;
      if (bossIntroTimer <= 0) {
        AudioFx.bossWarningStop();
        AudioFx.boss();
        rumble(200, 0.5);
        bossState = "FIGHT";
        beginBossStats(survivalMegaTypeId);
        megaBoss.introLerp = 1;
        megaBoss.y = megaBoss.targetAnchorY != null ? megaBoss.targetAnchorY : h * 0.22;
        if (typeof megaBoss.onFightStart === "function") megaBoss.onFightStart();
        else {
          megaBoss.currentPattern = "IDLE";
          megaBoss.patternTimer = 0.4;
        }
        bossDroneTimer = 11;
      }
    } else if (bossState === "FIGHT") {
      if (megaBoss.survivalMode && typeof SurvivalMega !== "undefined") {
        const previousPhase = SurvivalMega.getPhase();
        SurvivalMega.tickPhase(dt, megaBoss);
        if (previousPhase !== SurvivalMega.getPhase()) AudioFx.phase();
        if (megaBoss.survivalPhase != null) megaBoss.survivalPhase = SurvivalMega.getPhase();
      }
      megaBoss.updateFight(dt, w, h, player, bullets, remote);
      tickVitalIframes(megaBoss.weakSpots || megaBoss.subCores, dt);
      if (typeof megaBoss.applyHazards === "function") megaBoss.applyHazards(dt, w, h, player, remote);
      else megaBoss.applyBeamDamage(dt, w, player, remote);
      const firing =
        megaBoss.currentPattern === "BEAM_FIRE" ||
        megaBoss.currentPattern === "SWEEP_FIRE";
      if (firing) shake = Math.max(shake, megaBoss.profileId === "prisma" ? 6 : 8);
      spawnMegaBossDrones(dt);
    } else if (bossState === "OUTRO") {
      bossIntroTimer -= dt;
      if (bossIntroTimer <= 0) {
        finishMegaBossCleanup();
        if (mode === "story" && stageId === 8) completeStage();
      }
    }
  }

  function spawnMegaBossDrones(dt) {
    if (megaBoss && (megaBoss.profileId === "prisma" || megaBoss.profileId === "orbita")) return;
    bossDroneTimer -= dt;
    if (bossDroneTimer > 0) return;
    bossDroneTimer = 16;
    bossDrones.push(new BossDrone(-50, rand(100, h - 100), "repair", megaBoss));
    bossDrones.push(new BossDrone(w + 50, rand(100, h - 100), "kamikaze", { x: player.x, y: player.y }));
  }

  function updateMegaBossHud() {
    GameHud.updateMegaBossHud();
  }

  function megaBossPlayerBulletHit(i, b) {
    if (!megaBoss || !megaBoss.alive || bossState !== "FIGHT" || !b.fromPlayer || b.ghost) return false;
    if (GameCombat.megaBullet(megaBoss, b, combatHooks)) {
      cutBullet(i);
      return true;
    }
    for (let d = bossDrones.length - 1; d >= 0; d--) {
      const dr = bossDrones[d];
      if (circleHitsBullet(b, dr.x, dr.y, dr.r)) {
        GameCombat.hitDrone(bossDrones, d, b, combatHooks);
        cutBullet(i);
        return true;
      }
    }
    return false;
  }

  function spawnWaveStuff(dt) {
    GameSpawn.wave(dt);
  }

  function shotMultiMode(ship) {
    if (!(ship.multi > 0)) return 0;
    if (ship.shipId === "dardo") return 1;
    if (ship.shipId === "lanca") return 2;
    if (ship.shipId === "bastiao") return 3;
    return 0;
  }

  function shotAnglesFor(ship, aim, dualBack) {
    if (dualBack) return [aim, aim + Math.PI];
    if (ship.multi > 0 && ship.shipId === "dardo") return shotAnglesDardoMulti(aim);
    if (ship.multi > 0 && ship.shipId === "lanca") return shotAnglesLancaMulti(aim);
    if (ship.multi > 0 && ship.shipId === "bastiao") return shotAnglesBastiaoMulti(aim);
    if (ship.shipId === "dardo") {
      const deg = Number(ship.aimJitterDeg) || 0;
      const jitter = deg ? ((Math.random() * 2 - 1) * deg * Math.PI) / 180 : 0;
      return [aim + jitter];
    }
    if (ship.shipId === "bastiao") {
      return [aim, aim];
    }
    let n = ship.shots;
    const spread = ship.spread || 0.18;
    const out = [];
    for (let i = 0; i < n; i++) {
      out.push(aim + (n === 1 ? 0 : (i - (n - 1) / 2) * spread));
    }
    return out;
  }

  function anglesFromShotMsg(msg, ship, aim) {
    const mode = msg.multiMode | 0;
    if (msg.dual && mode !== 1) return [aim, aim + Math.PI];
    if (mode === 1) return shotAnglesDardoMulti(aim);
    if (mode === 2) return shotAnglesLancaMulti(aim);
    if (mode === 3) return shotAnglesBastiaoMulti(aim);
    if (ship.shipId === "bastiao" && (msg.n | 0) === 2 && mode === 0) return [aim, aim];
    const n = Math.max(1, Math.min(8, msg.n | 0));
    if (n > 1) {
      const spread = Number(msg.spread) || 0;
      const out = [];
      for (let i = 0; i < n; i++) out.push(aim + (i - (n - 1) / 2) * spread);
      return out;
    }
    return [aim];
  }

  function bulletDmgForShip(ship, baseDmg, angleIndex, angleCount) {
    let dmg = baseDmg;
    if (ship.multi > 0 && ship.shipId === "lanca" && angleCount >= 7) {
      if (angleIndex === 1) dmg = Math.round(baseDmg * 1.2);
      else if (angleIndex >= 3) dmg = Math.max(1, Math.round(baseDmg * 0.88));
    }
    if (ship.multi > 0 && ship.shipId === "bastiao" && angleCount >= 8 && angleIndex >= 2) {
      dmg = Math.max(1, Math.round(baseDmg * 0.58));
    }
    if (ship.multi > 0 && ship.shipId === "dardo" && angleCount === 4) {
      dmg = Math.max(1, Math.round(baseDmg * 0.7));
    }
    return dmg;
  }

  function lancaHomingTarget(b) {
    let best = null;
    let bestD2 = 1e18;
    for (let e = 0; e < enemies.length; e++) {
      const en = enemies[e];
      const d2 = dist2(b, en);
      if (d2 < bestD2) {
        bestD2 = d2;
        best = en;
      }
    }
    if (!best) {
      for (let r = 0; r < rocks.length; r++) {
        const rock = rocks[r];
        const d2 = dist2(b, rock);
        if (d2 < bestD2) {
          bestD2 = d2;
          best = rock;
        }
      }
    }
    return best;
  }

  function steerLancaHomingBullets(dt) {
    for (let i = 0; i < bullets.length; i++) {
      const b = bullets[i];
      if (!b.fromPlayer || !b.lancaDuplicated || b.lancaHomingLeft <= 0) continue;
      b.lancaHomingLeft -= dt;
      const spd = b.lancaSpeed || Math.hypot(b.vx, b.vy) || 640;
      const best = lancaHomingTarget(b);
      if (best) {
        const dx = best.x - b.x;
        const dy = best.y - b.y;
        const want = Math.atan2(dy, dx);
        let cur = Math.atan2(b.vy, b.vx);
        let da = want - cur;
        while (da > Math.PI) da -= TAU;
        while (da < -Math.PI) da += TAU;
        const turn = Math.min(Math.abs(da), 18 * dt) * (da < 0 ? -1 : 1);
        cur += turn;
        b.vx = Math.cos(cur) * spd;
        b.vy = Math.sin(cur) * spd;
      }
    }
  }

  function lancaDuplicateOnHit(b, hitEnemy) {
    if (hitEnemy) markId(hitEnemy);
    const spd = Math.hypot(b.vx, b.vy) || b.lancaSpeed || 640;
    const ang = Math.atan2(b.vy, b.vx);
    const dup = spawnPooledBullet(bullets, b.x, b.y, ang, spd, true, b.color, 0);
    dup.ghost = true;
    dup.shipId = "lanca";
    dup.life = 0.42;
    dup.r = b.r * 1.08;
    b.lancaFromShip = false;
    b.lancaDuplicated = true;
    b.lancaHomingLeft = LANCA_CHAIN_HOMING_SEC;
    b.lancaSpeed = spd;
    b.lancaHomingNid = 0;
    if (hitEnemy) {
      b.lancaIgnoreNid = hitEnemy.nid;
      b.lancaIgnoreT = 0.28;
    } else {
      b.lancaIgnoreNid = 0;
      b.lancaIgnoreT = 0;
    }
    b.life = Math.max(b.life, 2.85);
    b.r = Math.max(b.r, 3.6);
    b.pierce = 0;
    burst(b.x, b.y, "#4de8ff", 12, 240);
    burst(b.x, b.y, "#ffffff", 4, 160);
  }

  function spawnBulletsFor(ship, x, y, aim, owner, msg) {
    const tint = ship.pilotColor || ship.color;
    const build = ship.build;
    let critical = 1;
    if (build) {
      build.shots++;
      if (combo >= 3 && build.shots % 4 === 0) critical += build.levels.crit * 0.5;
    }
    const baseDmg = (ship.bulletDmg || 10) * critical;
    const withMulti = msg ? (msg.multiMode | 0) > 0 : ship.multi > 0;
    const angles = msg ? anglesFromShotMsg(msg, ship, aim) : shotAnglesFor(ship, aim);
    const pe = shipPerks(ship.shipId);
    angles.forEach((a, idx) => {
      const dmg = bulletDmgForShip(ship, baseDmg, idx, angles.length);
      let sx = x;
      let sy = y;
      const bastiaoTwin =
        ship.shipId === "bastiao" &&
        ((angles.length === 2 && Math.abs(angles[0] - angles[1]) < 1e-6) ||
          (withMulti && angles.length >= 8 && idx < 2));
      if (bastiaoTwin) {
        const lane = idx === 0 ? -7 : 7;
        sx += Math.cos(a + Math.PI / 2) * lane;
        sy += Math.sin(a + Math.PI / 2) * lane;
      } else {
        sx += Math.cos(a) * 18;
        sy += Math.sin(a) * 18;
      }
      const b = spawnPooledBullet(bullets, sx, sy, a, ship.bulletSpeed, true, critical > 1 ? "#fff48b" : tint, dmg);
      b.shipId = ship.shipId;
      if (ship.shipId === "dardo") b.r = 2.2;
      if (ship.shipId === "bastiao") b.r = withMulti && angles.length > 3 ? 3.6 : 4.2;
      if (ship.shipId === "lanca") {
        const mainLancaShot = !withMulti || idx === 1;
        if (mainLancaShot) {
          if (pe.pierceRocks) b.pierce = pe.pierceRocks;
          b.lancaFromShip = true;
          b.lancaSpeed = ship.bulletSpeed;
          b.r = 3.5;
        }
      }
      if (mode === "link") b.owner = owner;
    });
    if (build) RunUpgrades.onShot(ship, bullets, critical);
    if (critical > 1) AudioFx.critical();
    if (mode !== "link") return;
    return {
      t: "shot",
      x: w ? x / w : 0.5,
      y: h ? y / h : 0.5,
      aim,
      n: angles.length,
      spread: ship.spread || 0,
      speed: ship.bulletSpeed,
      shipId: ship.shipId,
      dual: ship.multi > 0 && ship.shipId === "dardo" ? 1 : 0,
      multiMode: msg ? msg.multiMode | 0 : shotMultiMode(ship),
    };
  }

  function tryShoot(input) {
    if (!gameplayFireAllowed()) return;
    let aimX = 0;
    let aimY = 0;
    let want = false;
    // Input e TouchControls já aplicaram a zona morta nos vetores.
    const padAimDead = 0.02;
    if (input.pad && (input.pad.right.mag > padAimDead || input.pad.r2 > 0.12)) {
      if (input.pad.right.mag > padAimDead) {
        aimX = input.pad.right.x;
        aimY = input.pad.right.y;
      } else {
        aimX = Math.cos(player.aim);
        aimY = Math.sin(player.aim);
      }
      want = input.pad.shoot;
    } else if (input.touch && input.touch.mode) {
      if (input.touch.right.mag > 0) {
        aimX = input.touch.right.x;
        aimY = input.touch.right.y;
      } else {
        aimX = Math.cos(player.aim);
        aimY = Math.sin(player.aim);
      }
      want = input.touch.shoot;
    } else {
      if (input.mouse.inside) {
        aimX = input.mouse.x - player.x;
        aimY = input.mouse.y - player.y;
      }
      want = input.kbShoot;
    }
    if (aimX || aimY) player.aim = Math.atan2(aimY, aimX);
    if (!want || player.cool > 1e-8) return;
    const rateMs = player.fireRateMs > 0 ? player.fireRateMs : Math.round((player.gap || 0.2) * 1000);
    let gap = rateMs / 1000;
    if (player.build) gap *= 1 - player.build.levels.rate * 0.12;
    if (player.rapid > 0) {
      const rapidScale = shipPerks(player.shipId).rapidGapScale;
      gap = gap * (rapidScale > 0 ? rapidScale : 0.82);
    }
    player.cool += gap;
    player.muzzle = 0.065;
    const owner = mode === "link" && Net.role() === "guest" ? 1 : 0;
    const shotMsg = spawnBulletsFor(player, player.x, player.y, player.aim, owner);
    AudioFx.shoot(player.shipId);
    return shotMsg;
  }

  function spawnRemoteShot(msg) {
    if (!remote || !w || !h) return;
    const spec = shipById(msg.shipId || remote.shipId);
    const x = Number(msg.x) * w;
    const y = Number(msg.y) * h;
    const aim = Number(msg.aim) || 0;
    remote.shipId = spec.id;
    remote.bulletSpeed = Number(msg.speed) || spec.bulletSpeed;
    remote.bulletDmg = spec.bulletDmg || 10;
    spawnBulletsFor(remote, x, y, aim, 1, msg);
  }

  function easeRemote(dt) {
    if (!remote || !remoteGoal) return;
    const k = Math.min(1, dt * 14);
    let dx = remoteGoal.x - remote.x;
    let dy = remoteGoal.y - remote.y;
    if (dx > w * 0.5) dx -= w;
    if (dx < -w * 0.5) dx += w;
    if (dy > h * 0.5) dy -= h;
    if (dy < -h * 0.5) dy += h;
    remote.x += dx * k;
    remote.y += dy * k;
    wrap(remote, w, h, remote.r);
    let da = remoteGoal.aim - remote.aim;
    while (da > Math.PI) da -= Math.PI * 2;
    while (da < -Math.PI) da += Math.PI * 2;
    remote.aim += da * k;
  }

  function packWorld() {
    const take = (list, max) => (list.length > max ? list.slice(0, max) : list);
    return {
      t: "world",
      wave,
      score,
      elapsed: q3(elapsed),
      tier: diffTier,
      ghp: remote ? Math.ceil(remote.hp) : 100,
      rapid: remote ? q3(remote.rapid) : 0,
      shield: remote ? q3(remote.shield) : 0,
      multi: remote ? q3(remote.multi) : 0,
      rocks: take(rocks, 24).map((r) => [markId(r), q3(r.x / w), q3(r.y / h), r.size, q3(r.rot), r.hp]),
      enemies: take(enemies, 18).map((e) => [
        markId(e),
        q3(e.x / w),
        q3(e.y / h),
        e.type,
        q3(e.scale),
        q3(e.angle),
        e.hp,
        q3(e.r),
      ]),
      bosses: bosses.slice(0, 2).map((b) => [
        markId(b),
        q3(b.x / w),
        q3(b.y / h),
        b.kind,
        q3(b.angle),
        b.hp,
        b.maxHp,
        q3(b.t),
      ]),
      bullets: take(
        bullets.filter((b) => !b.ghost),
        64
      ).map((b) => [
        q3(b.x / w),
        q3(b.y / h),
        q3(b.vx / w),
        q3(b.vy / h),
        b.fromPlayer ? 1 : 0,
        b.owner === 1 ? 1 : 0,
        q3(b.r),
        b.color,
        q3(b.life),
      ]),
      powers: take(powers, 6).map((p) => [q3(p.x / w), q3(p.y / h), p.type, q3(p.life)]),
    };
  }

  function pullPos(ent, x, y) {
    ent.tx = x * w;
    ent.ty = y * h;
  }

  function easeList(list, dt) {
    const k = Math.min(1, dt * 12);
    list.forEach((ent) => {
      if (ent.tx == null) return;
      let dx = ent.tx - ent.x;
      let dy = ent.ty - ent.y;
      if (dx > w * 0.5) dx -= w;
      if (dx < -w * 0.5) dx += w;
      if (dy > h * 0.5) dy -= h;
      if (dy < -h * 0.5) dy += h;
      ent.x += dx * k;
      ent.y += dy * k;
    });
  }

  function syncKind(list, rows, make, patch, onRemove) {
    const keep = new Set();
    rows.forEach((row) => {
      const id = row[0];
      keep.add(id);
      let ent = list.find((item) => item.nid === id);
      if (!ent) {
        ent = make(row);
        ent.nid = id;
        list.push(ent);
      }
      patch(ent, row);
    });
    for (let i = list.length - 1; i >= 0; i--) {
      if (!keep.has(list[i].nid)) {
        if (onRemove) onRemove(list[i]);
        list.splice(i, 1);
      }
    }
  }

  function applyWorld(msg) {
    if (!linkGuest() || !w || !h) return;
    score = msg.score || 0;
    wave = msg.wave || wave;
    elapsed = Number(msg.elapsed) || elapsed;
    diffTier = msg.tier || diffTier;
    if (typeof msg.ghp === "number" && player) {
      if (msg.ghp < player.hp) {
        AudioFx.hit();
        shake = 8;
        rumble(100, 0.4);
      }
      player.hp = msg.ghp;
      player.rapid = Number(msg.rapid) || 0;
      player.shield = Number(msg.shield) || 0;
      player.multi = Number(msg.multi) || 0;
    }
    syncKind(
      rocks,
      msg.rocks || [],
      (row) => new Asteroid(row[1] * w, row[2] * h, row[3]),
      (ent, row) => {
        pullPos(ent, row[1], row[2]);
        ent.size = row[3];
        ent.r = ent.size === 3 ? 42 : ent.size === 2 ? 26 : 14;
        ent.rot = row[4];
        ent.hp = row[5];
      }
    );
    syncKind(
      enemies,
      msg.enemies || [],
      (row) => spawnPooledEnemy(null, row[1] * w, row[2] * h, row[3], row[4]),
      (ent, row) => {
        pullPos(ent, row[1], row[2]);
        ent.type = row[3];
        ent.scale = row[4];
        ent.angle = row[5];
        ent.hp = row[6];
        ent.r = row[7];
        ent.color = enemyTierColor(ent.scale);
      },
      (ent) => {
        if (typeof EnemyPool !== "undefined") EnemyPool.release(ent);
      }
    );
    syncKind(
      bosses,
      msg.bosses || [],
      (row) => new Boss(row[1] * w, row[2] * h, row[3]),
      (ent, row) => {
        pullPos(ent, row[1], row[2]);
        ent.kind = row[3];
        ent.angle = row[4];
        ent.hp = row[5];
        ent.maxHp = row[6];
        ent.t = row[7];
      }
    );
    const mine = bullets.filter((b) => b.owner === 1);
    for (let bi = 0; bi < bullets.length; bi++) {
      const b = bullets[bi];
      if (b.owner !== 1 && typeof BulletPool !== "undefined") BulletPool.release(b);
    }
    bullets = (msg.bullets || [])
      .filter((row) => row[5] !== 1)
      .map((row) => {
        const angle = Math.atan2(row[3] * h, row[2] * w);
        const speed = Math.hypot(row[2] * w, row[3] * h);
        const b = spawnPooledBullet(null, row[0] * w, row[1] * h, angle, speed || 1, row[4] === 1, row[7], 16);
        b.vx = row[2] * w;
        b.vy = row[3] * h;
        b.r = row[6];
        b.life = row[8];
        b.owner = 0;
        return b;
      })
      .concat(mine);
    powers = (msg.powers || []).map((row) => {
      const p = new PowerUp(row[0] * w, row[1] * h, row[2]);
      p.life = row[3];
      pullPos(p, row[0], row[1]);
      return p;
    });
  }

  function rememberPilot() {
    if (typeof GameLink !== "undefined") GameLink.rememberPilot();
  }

  function pilotHello() {
    if (typeof GameLink !== "undefined") GameLink.pilotHello();
  }

  function attachMate() {
    if (typeof GameLink !== "undefined") GameLink.attachMate();
  }

  function startHelloPulse(inLobby) {
    if (typeof GameLink !== "undefined") GameLink.startHelloPulse(inLobby);
  }

  /** Subtítulo do hangar. Sobrevivência e DEV ficam no core; as salas do online delegam ao GameLink (se carregado). */
  function syncShipSubtitle() {
    if ((pendingMode === "link-host" || pendingMode === "link-guest") && typeof GameLink !== "undefined") {
      GameLink.syncShipSubtitle();
      return;
    }
    if (!els.shipSubtitle) return;
    if (pendingMode === "devlab") {
      const label = pendingDevFight && pendingDevFight.label ? pendingDevFight.label : "o alvo";
      els.shipSubtitle.textContent = `Lab DEV · ${label}. Teste Lança, Dardo e Bastião neste confronto.`;
    } else {
      els.shipSubtitle.textContent = "Escolha entre alcance, agilidade e proteção.";
    }
  }

  function refreshLinkLobby() {
    if (typeof GameLink !== "undefined") GameLink.refreshLinkLobby();
  }

  function openLinkLobby() {
    if (typeof GameLink !== "undefined") GameLink.openLinkLobby();
  }

  function hostStartLink() {
    if (typeof GameLink !== "undefined") GameLink.hostStartLink();
  }

  function leaveLinkLobby() {
    if (typeof GameLink !== "undefined") GameLink.leaveLinkLobby();
  }

  function startLinkArena() {
    if (typeof GameLink !== "undefined") GameLink.startLinkArena();
  }

  function openLink() {
    if (typeof GameLink !== "undefined") GameLink.openLink();
  }

  function createRoom() {
    if (typeof GameLink !== "undefined") GameLink.createRoom();
  }

  function enterRoom() {
    if (typeof GameLink !== "undefined") GameLink.enterRoom();
  }

  function onNet(type, msg) {
    if (typeof GameLink !== "undefined") GameLink.onNet(type, msg);
  }

  function strike(ship, dmg, source) {
    if (!ship || ship.hp <= 0) return;
    const local = ship === player;
    const perks = shipPerks(ship.shipId);
    if (perks.hullDmgMul) dmg *= perks.hullDmgMul;
    if (perks.incomingDmgMul) dmg *= perks.incomingDmgMul;
    const hit = ship.hurt(dmg);
    if (hit.shield) {
      burst(ship.x, ship.y, "#4de8ff", 14, 200);
      burst(ship.x, ship.y, "#b8ffff", 10, 260);
      burst(ship.x + rand(-8, 8), ship.y + rand(-8, 8), "#ffffff", 6, 320);
      if (local) {
        AudioFx.shieldHit();
        shake = Math.max(shake, 8);
        rumble(70, 0.32);
      }
      return;
    }
    if (!hit.hull) return;
    ship.lastDamageSource = source || "Impacto";
    if (local && ship.shipId === "bastiao" && combo > 0 && perks.comboGuardCd && ship.comboGuardReady <= 0) {
      ship.comboGuardReady = perks.comboGuardCd;
      comboSinceHit = 0;
      comboTime = comboTimerMax();
    }
    burst(ship.x, ship.y, "#ff536b", 10, 190);
    if (local) {
      AudioFx.hit();
      shake = Math.max(shake, 11);
      rumble(120, 0.55);
    }
  }

  /** Tira da cena os drones gastos: reparo entregue cura; kamikaze que terminou o aviso explode em área; o que expirou só apaga. */
  function resolveSpentDrones() {
    for (let di = bossDrones.length - 1; di >= 0; di--) {
      const dr = bossDrones[di];
      if (!dr.spent) continue;
      if (dr.kind === "repair" && dr.delivered) {
        burst(dr.x, dr.y, "#7dff9a", 16, 240);
        AudioFx.heal();
      } else if (dr.kind === "kamikaze" && dr.detonated) {
        burst(dr.x, dr.y, "#ff3355", 22, 300);
        burst(dr.x, dr.y, "#ffd27a", 10, 180);
        AudioFx.explode(2);
        blastRings.push(new BlastRing(dr.x, dr.y, KAMIKAZE_BLAST_R));
        const ships = linkHost() && remote ? [player, remote] : [player];
        ships.forEach((ship) => {
          if (dr.blastHits(ship)) strike(ship, KAMIKAZE_BLAST_DMG, "Explosão de drone");
        });
      } else if (dr.kind === "kamikaze") {
        burst(dr.x, dr.y, "#8a5560", 6, 110);
      }
      bossDrones.splice(di, 1);
    }
  }

  function grantPower(ship, power) {
    if (power.type === "rapid") {
      ship.rapid = 6;
      ship.rapidMax = 6;
    }
    if (power.type === "shield") {
      const sec = 8 + (shipPerks(ship.shipId).shieldBonus || 0);
      ship.shield = sec;
      ship.shieldMax = sec;
    }
    if (power.type === "multi") {
      ship.multi = 7;
      ship.multiMax = 7;
      if (ship === player) {
        shake = Math.max(shake, 13);
        rumble(100, 0.5);
      }
    }
    if (power.type === "heal") ship.heal(36);
  }

  function collide() {
    const contacts = GameCollide.run();
    if (bossState === "OUTRO") pruneLive(bullets, (b) => b.life > 0, BulletPool.release);
    return contacts;
  }

  let upgradeAxisHeld = false;

  function openUpgrade() {
    state = "upgrade";
    upgradeAxisHeld = true;
    RunUpgrades.render(player, wave);
    showView("upgrade");
    document.querySelector("[data-upgrade]")?.focus();
    AudioFx.power();
  }

  function resolveUpgrade(index) {
    if (state !== "upgrade") return;
    const upgrade = player.build.choices[index];
    const options = player.build.choices.map(u => u.id).join(",");
    if (!RunUpgrades.choose(player, index)) return;
    if (upgrade) {
      recordEvent("upgrade_selected", { wave, upgrade: upgrade.id, options });
      AudioFx.phase();
    } else {
      player.build.skipped = (player.build.skipped || 0) + 1;
      recordEvent("upgrade_skipped", { wave, options });
    }
    state = "play";
    hideOverlay();
    hud();
  }

  function rerollUpgrades() {
    if (state !== "upgrade" || !RunUpgrades.offer(player.build, true)) return;
    RunUpgrades.render(player, wave);
    document.querySelector("[data-upgrade]")?.focus();
    AudioFx.power();
  }

  function handleOverlayInput(input) {
    if (state === "pause" && document.body.classList.contains("hud-edit")) return;
    if (state === "pause" && !document.getElementById("view-options").classList.contains("hidden")) {
      if (input.pausePressed) closeOptions();
      return;
    }
    if (state === "upgrade") {
      const axis = Math.abs(input.move.x) > 0.5 ? input.move.x : input.move.y;
      if (Math.abs(axis) < 0.3) upgradeAxisHeld = false;
      if (Math.abs(axis) > 0.55 && !upgradeAxisHeld) {
        const buttons = Array.from(document.querySelectorAll("#view-upgrade button:not(:disabled)"));
        const pos = buttons.indexOf(document.activeElement);
        buttons[(pos + Math.sign(axis) + buttons.length) % buttons.length]?.focus();
        upgradeAxisHeld = true;
      }
      if (input.confirmPressed && document.activeElement?.closest?.("#view-upgrade")) document.activeElement.click();
      return;
    }
    if ((state === "dead" || state === "clear" || state === "win") && input.confirmPressed && !typing()) {
      if (state === "dead") document.getElementById("btn-retry").click();
      else if (state === "clear" && els.btnNext) els.btnNext.click();
    }
    if (input.pausePressed && !typing()) {
      if (state === "play" || state === "pause") pauseToggle();
    }
    if (state === "pause" && input.confirmPressed && !typing()) pauseToggle();
  }

  function update(dt, input) {
    if (state === "menu" || state === "brief" || state === "ranks" || state === "ships" || state === "link" || state === "link-lobby") return;
    handleOverlayInput(input);
    if (state !== "play") return;

    elapsed += dt;
    if (likeSurvival()) {
      const sec = Math.floor(elapsed);
      if (sec !== survJitterSec) {
        survJitterSec = sec;
        survJitter = 0.88 + Math.random() * 0.28;
      }
    }
    updateCombo(dt);
    const multiplierBefore = multiplier();
    tickSurvivalShipPerks(dt);

    handleDebugMegaKeys(input);

    player.update(dt, input, w, h);
    if (player.build && (input.move.x || input.move.y)) player.build.moved = true;
    if (typeof EasterEggStars !== "undefined") {
      EasterEggStars.update(dt, { likeSurvival, wave, player, w, h });
    }
    const love = emillyLove();
    if (love && !emillyWasOn) {
      for (let i = bullets.length - 1; i >= 0; i--) {
        if (!bullets[i].fromPlayer) cutBullet(i);
      }
    }
    emillyWasOn = love;
    const shot = tryShoot(input);
    if (player.build) {
      RunUpgrades.tick(player, dt, input.pulsePressed, bullets, blastRings, damageEnemiesInPulse);
    }
    if (mode === "link") {
      easeRemote(dt);
      linkAcc += dt;
      if (linkAcc >= 0.05) {
        linkAcc = 0;
        Net.send({
          t: "ship",
          x: player.x / w,
          y: player.y / h,
          aim: player.aim,
          shipId: player.shipId,
        });
        if (linkHost()) Net.send(packWorld());
      }
      if (shot) Net.send(shot);
      if (linkGuest()) {
        easeList(rocks, dt);
        easeList(enemies, dt);
        easeList(bosses, dt);
        easeList(powers, dt);
        bullets.forEach((b) => b.update(dt, w, h));
        pruneLive(
          bullets,
          (b) => b.life > 0 && b.x > -40 && b.x < w + 40 && b.y > -40 && b.y < h + 40,
          (b) => BulletPool.release(b)
        );
        powers = powers.filter((p) => p.life > 0);
        shake *= Math.pow(0.88, dt * 60);
        if (player.hp <= 0) {
          Net.send({ t: "down" });
          gameOver();
        }
        return;
      }
    }
    const previousWave = wave;
    if (mode !== "link" || linkHost()) spawnWaveStuff(dt);

    rocks.forEach((r) => r.update(dt, w, h));
    enemies.forEach((e) => e.update(dt, w, h, pilotTarget(e), bullets, love ? heartShots : null, enemies));
    bosses.forEach((b) => b.update(dt, w, h, pilotTarget(b), bullets));
    const beforeMega = bullets.length;
    tickMegaBossEncounter(dt);
    if (megaBoss && bullets.length > beforeMega) {
      for (let i = beforeMega; i < bullets.length; i++) bullets[i].source = "Disparo de " + megaBoss.name;
    }
    bossDrones.forEach((d) => d.update(dt, w, h, player, megaBoss));
    resolveSpentDrones();
    blastRings.forEach((r) => r.update(dt));
    pruneLive(blastRings, (r) => !r.done);
    steerLancaHomingBullets(dt);
    bullets.forEach((b) => b.update(dt, w, h));
    heartShots.forEach((h) => h.update(dt));
    particles.forEach((p) => p.update(dt));
    powers.forEach((p) => p.update(dt));

    pruneLive(
      bullets,
      (b) => b.life > 0 && b.x > -40 && b.x < w + 40 && b.y > -40 && b.y < h + 40,
      (b) => BulletPool.release(b)
    );
    pruneLive(particles, (p) => p.life > 0, (p) => ParticlePool.release(p));
    pruneLive(heartShots, (shot) => shot.life > 0 && shot.x > -80 && shot.x < w + 80 && shot.y > -80 && shot.y < h + 80);
    pruneLive(powers, (p) => p.life > 0);

    const contacts = collide();
    if (multiplier() > multiplierBefore) AudioFx.combo();
    shake *= Math.pow(0.88, dt * 60);
    if (player.hp <= 0 || (linkHost() && remote && remote.hp <= 0)) {
      if (mode === "link") Net.send({ t: "down" });
      gameOver();
    } else if (player.build && previousWave !== wave && RunUpgrades.onWave(player, wave)) {
      openUpgrade();
    }
    return contacts;
  }

  function hud() {
    GameHud.paint();
  }

  function draw() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#05070f";
    ctx.fillRect(0, 0, w, h);
    const amplitude = window.GameReducedMotion ? 0 : Math.min(6, shake * 0.55);
    const sx = amplitude ? rand(-amplitude, amplitude) : 0;
    const sy = amplitude ? rand(-amplitude, amplitude) : 0;
    ctx.translate(sx, sy);

    const starSpd =
      typeof EasterEggStars !== "undefined" ? EasterEggStars.starfieldSpeed() : 1;
    const starStep = window.GameReducedMotion ? 0 : starSpd * 0.016;
    for (const st of stars) {
      ctx.fillStyle = `rgba(200,220,255,${0.25 + st.z * 0.5})`;
      ctx.fillRect(st.x, st.y, st.s, st.s);
      st.y += st.z * 12 * starStep;
      if (st.y > h) st.y = 0;
    }
    if (typeof EasterEggStars !== "undefined") EasterEggStars.drawCollectibles(ctx);

    rocks.forEach((r) => r.draw(ctx));
    enemies.forEach((e) => e.draw(ctx));
    bosses.forEach((b) => b.draw(ctx));
    if (megaBoss && (bossState === "INTRO" || bossState === "FIGHT" || bossState === "OUTRO")) megaBoss.draw(ctx, w, h);
    bossDrones.forEach((d) => d.draw(ctx));
    blastRings.forEach((r) => r.draw(ctx));
    powers.forEach((p) => p.draw(ctx));
    bullets.forEach((b) => b.draw(ctx));
    heartShots.forEach((h) => h.draw(ctx));
    particles.forEach((p) => p.draw(ctx));
    if (remote && mode === "link" && (state === "play" || state === "pause")) {
      remote.draw(ctx);
      ctx.save();
      ctx.fillStyle = "#d7f6ff";
      ctx.font = "13px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(remote.pilotName || "Piloto", remote.x, remote.y - remote.r - 16);
      ctx.restore();
    }
    if (player && state !== "menu" && state !== "link-lobby") {
      if (player.build) RunUpgrades.drawDrones(ctx, player);
      player.draw(ctx);
      ctx.save();
      ctx.strokeStyle = "rgba(77,232,255,0.25)";
      ctx.beginPath();
      ctx.moveTo(player.x, player.y);
      ctx.lineTo(player.x + Math.cos(player.aim) * 36, player.y + Math.sin(player.aim) * 36);
      ctx.stroke();
      ctx.restore();
    }
    if (typeof EasterEggStars !== "undefined") EasterEggStars.drawCelebration(ctx, w, h);
  }

  function stopMenuPoll() {
    if (!menuPollTimer) return;
    clearInterval(menuPollTimer);
    menuPollTimer = 0;
  }

  function pollFrozenInput() {
    const input = Input.snapshot();
    if (state === "menu" && els.menuPad) els.menuPad.textContent = Input.status();
    handleOverlayInput(input);
    if (!loopFrozen()) armLoop();
  }

  function armLoop() {
    if (loopFrozen()) {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      last = 0;
      draw();
      if (!menuPollTimer) menuPollTimer = setInterval(pollFrozenInput, 16);
      return;
    }
    stopMenuPoll();
    if (!rafId) rafId = requestAnimationFrame(loop);
  }

  function loop(t) {
    rafId = requestAnimationFrame(loop);
    if (loopFrozen()) {
      cancelAnimationFrame(rafId);
      rafId = 0;
      armLoop();
      return;
    }
    const rawMs = last ? t - last : 0;
    const dt = rawMs > 0 ? Math.min(0.1, rawMs / 1000) : 1 / 60;
    last = t;
    if (hitStopLeft > 0) {
      hitStopLeft = Math.max(0, hitStopLeft - dt);
      if (devStats) measureDevFrame(rawMs, 0);
      draw();
      return;
    }
    if (state === "menu" && els.menuPad) els.menuPad.textContent = Input.status();
    // Recupera quadros lentos sem repetir bordas de entrada nem avançar telas pausadas.
    const steps = state === "play" ? Math.ceil(dt * 30) : 1;
    let contacts = 0;
    for (let i = 0; i < steps; i++) {
      contacts += update(dt / steps, Input.snapshot()) || 0;
      if (state !== "play" || hitStopLeft > 0) break;
    }
    if (state === "play" || state === "upgrade") hud();
    if (devStats && state === "play") measureDevFrame(rawMs, contacts);
    draw();
    if (loopFrozen()) {
      cancelAnimationFrame(rafId);
      rafId = 0;
      armLoop();
    }
  }

  function readViewport() {
    const vv = window.visualViewport;
    if (!vv) {
      return { top: 0, left: 0, width: window.innerWidth, height: window.innerHeight };
    }
    return { top: vv.offsetTop, left: vv.offsetLeft, width: vv.width, height: vv.height };
  }

  function resize() {
    const box = readViewport();
    const root = document.documentElement;
    root.style.setProperty("--vv-top", box.top + "px");
    root.style.setProperty("--vv-left", box.left + "px");
    root.style.setProperty("--vv-width", box.width + "px");
    root.style.setProperty("--vv-height", box.height + "px");
    if (typeof Platform !== "undefined") Platform.sync();
    const handheld = typeof Platform !== "undefined" ? Platform.isMobile() : TouchControls.isTouchDevice();
    document.body.classList.toggle("short-screen", !!handheld && box.height < 430);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    window.GameDpr = dpr;
    if (typeof matchMedia === "function" && !window._kamiReduceMq) {
      window._kamiReduceMq = matchMedia("(prefers-reduced-motion: reduce)");
      const syncReduce = () => {
        window.GameReducedMotion = document.body.dataset.reduceMotion === "1" || !!window._kamiReduceMq.matches;
      };
      syncReduce();
      if (window._kamiReduceMq.addEventListener) window._kamiReduceMq.addEventListener("change", syncReduce);
      else if (window._kamiReduceMq.addListener) window._kamiReduceMq.addListener(syncReduce);
    }
    const nw = Math.max(1, Math.floor(box.width * dpr));
    const nh = Math.max(1, Math.floor(box.height * dpr));
    if (w === nw && h === nh && canvas.width === nw && canvas.height === nh) return;
    if (w && h && player && mode !== "link" && ["play", "pause", "upgrade", "options"].includes(state)) {
      // Mantém o enquadramento ao girar o celular, inclusive durante uma escolha.
      const sx = nw / w, sy = nh / h;
      for (const group of [[player], bullets, heartShots, rocks, enemies, powers, bosses, bossDrones,
        particles, blastRings, megaBoss ? [megaBoss] : []]) {
        for (const obj of group) {
          obj.x *= sx;
          obj.y *= sy;
        }
      }
      for (const b of bullets) {
        b.px = b.x;
        b.py = b.y;
      }
      for (const drone of bossDrones) {
        if (drone.kind !== "kamikaze") continue;
        drone.lockedX *= sx;
        drone.lockedY *= sy;
      }
      if (megaBoss && megaBoss.targetAnchorY != null) megaBoss.targetAnchorY *= sy;
    }
    w = nw;
    h = nh;
    canvas.width = w;
    canvas.height = h;
    makeStars();
    if (player && state === "menu") {
      player.x = w / 2;
      player.y = h / 2;
    }
  }

  function shipMark(id) {
    const marks = {
      lanca: "32,10 46,50 32,40 18,50",
      dardo: "32,8 41,32 32,56 23,32",
      bastiao: "32,12 49,22 49,42 32,52 15,42 15,22",
    };
    const points = marks[id] || marks.lanca;
    return `<svg class="geo geo-${id}" viewBox="0 0 64 64" width="64" height="64" aria-hidden="true">
      <polygon points="${points}" />
    </svg>`;
  }

  function paintShips() {
    els.shipGrid.innerHTML = SHIP_ROSTER.map((ship) => {
      const on = ship.id === selectedShipId ? " selected" : "";
      return `<button type="button" class="ship-card${on}" data-ship="${ship.id}" aria-pressed="${!!on}">
        ${shipMark(ship.id)}
        <strong>${ship.name}</strong>
        <p>${shipBlurb(ship)}</p>
      </button>`;
    }).join("");
  }

  function creditLabel(n) {
    return n + (n === 1 ? " crédito" : " créditos");
  }

  function paintShop() {
    const c = data().career;
    const selected = Save.paints.find(p => p.id === c.paint);
    els.paintTitle.textContent = `Pintura ${selected.name} · ${creditLabel(c.credits)}`;
    els.paintGoal.textContent = "Ganhe 1 crédito nas ondas 2 e 4 e 2 por megaboss. O saldo é local." +
      (c.bestWave < 4 ? " Bônus de 2 na primeira vez que chegar à onda 4." : "");
    els.paints.innerHTML = Save.paints.map(p => {
      const owned = c.owned.includes(p.id);
      const label = c.paint === p.id ? "✓ " + p.name : owned ? p.name
        : p.hits ? p.name + " · série " + c.bestCombo + "/" + p.hits : `Comprar ${p.name} · ${p.cost}`;
      return `<button type="button" style="--paint:${p.color || "#d3ecff"}" data-paint="${p.id}"
        aria-pressed="${c.paint === p.id}" ${!owned && (p.hits || c.credits < p.cost) ? "disabled" : ""}>${label}</button>`;
    }).join("");
  }

  function openHangar(modeName) {
    AudioFx.resume();
    commitName(els.pilotName.value);
    pendingMode = modeName;
    selectedShipId = data().shipId || "lanca";
    state = "ships";
    syncShipSubtitle();
    els.paintShop.open = false;
    els.paintShop.classList.toggle("hidden", modeName !== "survival");
    if (modeName === "survival") paintShop();
    paintShips();
    showView("ships");
  }

  function confirmShip() {
    selectedShipId = Save.setShip(selectedShipId);
    recordEvent("ship_selected", { ship: selectedShipId, mode: pendingMode });
    if (typeof Cloud !== "undefined") Cloud.sync();
    if (pendingMode === "story") {
      state = "brief";
      openStoryBrief();
      return;
    }
    if (pendingMode === "link-host") {
      linkShip = selectedShipId;
      linkName = commitName(els.pilotName.value) || "Piloto";
      if (els.viewLink) els.viewLink.classList.add("hosting");
      const room = Net.makeCode();
      els.linkRoom.textContent = room;
      Net.host(room);
      els.linkStatus.textContent = "Abrindo sala…";
      openLinkLobby();
      return;
    }
    if (pendingMode === "link-guest") {
      linkShip = selectedShipId;
      linkName = commitName(els.pilotName.value) || "Piloto";
      els.linkRoom.textContent = linkPendingCode;
      Net.join(linkPendingCode);
      els.linkStatus.textContent = "Entrando na sala…";
      openLinkLobby();
      return;
    }
    if (pendingMode === "devlab") {
      startDevLab();
      return;
    }
    startSurvival();
  }

  /** addEventListener com null-guard: elemento fora do DOM (modo desligado) não derruba o boot. */
  function listen(el, ev, fn) {
    if (el) el.addEventListener(ev, fn);
  }

  function bind() {
    bindUiShield();
    listen(els.pulse, "click", Input.triggerPulse);
    listen(document.getElementById("upgrade-cards"), "click", (event) => {
      const card = event.target.closest("[data-upgrade]");
      if (card) resolveUpgrade(Number(card.dataset.upgrade));
    });
    listen(document.getElementById("btn-reroll"), "click", rerollUpgrades);
    listen(document.getElementById("btn-skip-upgrade"), "click", () => resolveUpgrade(-1));
    window.addEventListener("keydown", (event) => {
      if (state !== "upgrade" || event.repeat) return;
      if (/^Digit[123]$/.test(event.code)) resolveUpgrade(Number(event.code.slice(-1)) - 1);
      else if (event.code === "KeyR") rerollUpgrades();
    });
    listen(els.btnLink, "click", openLink);
    listen(els.btnLinkHost, "click", createRoom);
    listen(els.btnLinkJoin, "click", enterRoom);
    listen(els.btnLinkBack, "click", goMenu);
    listen(els.btnLinkStart, "click", hostStartLink);
    listen(els.btnLinkLobbyBack, "click", leaveLinkLobby);
    listen(els.linkCode, "input", () => {
      els.linkCode.value = els.linkCode.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4);
    });
    listen(els.btnStory, "click", () => openHangar("story"));
    listen(els.btnSurvival, "click", () => openHangar("survival"));
    if (els.btnDev) listen(els.btnDev, "click", openDevLab);
    if (els.btnDevBack) listen(els.btnDevBack, "click", goMenu);
    if (els.viewDev) {
      listen(els.viewDev, "click", (ev) => {
        const btn = ev.target.closest("[data-dev-fight]");
        if (!btn) return;
        pickDevFight(btn.dataset.devFight);
      });
    }
    listen(els.btnShipGo, "click", confirmShip);
    listen(els.paints, "click", (event) => {
      const btn = event.target.closest("[data-paint]");
      if (btn && Save.equipPaint(btn.dataset.paint)) {
        paintShop();
        AudioFx.power();
      }
    });
    listen(els.btnShipBack, "click", () => {
      if (pendingMode === "link-host" || pendingMode === "link-guest") {
        pendingMode = "survival";
        state = "link";
        showView("link");
        return;
      }
      if (pendingMode === "devlab") {
        openDevLab();
        return;
      }
      goMenu();
    });
    listen(els.shipGrid, "click", (ev) => {
      const card = ev.target.closest("[data-ship]");
      if (!card) return;
      selectedShipId = card.dataset.ship;
      paintShips();
    });
    listen(els.btnContinue, "click", continueSavedRun);
    listen(els.btnEnter, "click", enterHangar);
    listen(els.btnHelp, "click", () => {
      if (typeof HelpControls !== "undefined") HelpControls.apply();
      state = "help";
      showView("help");
    });
    listen(els.btnHelpBack, "click", goMenu);
    window.addEventListener("gamepadconnected", () => {
      if (state === "help" && typeof HelpControls !== "undefined") HelpControls.apply();
    });
    listen(els.btnOptions, "click", openOptions);
    listen(els.btnPauseOptions, "click", openOptions);
    listen(els.btnOptBack, "click", closeOptions);
    listen(els.btnOptLayout, "click", openLayoutEdit);
    listen(els.btnOptReset, "click", () => Settings.reset());
    const optView = document.getElementById("view-options");
    if (optView) optView.addEventListener("change", () => syncCoopButton());
    const btnOptTestTouch = document.getElementById("btn-opt-test-touch");
    if (els.btnOptTest) listen(els.btnOptTest, "click", () => Settings.test());
    if (btnOptTestTouch) btnOptTestTouch.addEventListener("click", () => Settings.test());
    listen(els.btnRanks, "click", () => {
      fillRanks();
      state = "ranks";
      showView("ranks");
    });
    listen(els.btnRanksBack, "click", goMenu);
    listen(els.btnBriefGo, "click", () => startStoryStage(pendingStage));
    listen(els.btnBriefBack, "click", goMenu);
    listen(els.btnResume, "click", pauseToggle);
    listen(els.btnPauseSave, "click", () => {
      if (saveRunSession()) showFlash("SALVO", 500);
    });
    listen(els.btnPauseMenu, "click", () => {
      saveRunSession();
      goMenu();
    });
    listen(els.btnSaveScore, "click", () => {
      if (mode === "link" || likeDevLab()) return;
      if (saveInFlight) {
        if (els.saveMsg) els.saveMsg.textContent = "Ainda enviando… aguarde.";
        return;
      }
      if (saveCooldownUntil && Date.now() < saveCooldownUntil) {
        if (els.saveMsg) els.saveMsg.textContent = "Aguarde uns segundos e tente de novo.";
        return;
      }
      const typed = els.overName.value;
      if (typedNameInvalid(typed)) {
        commitName(typed);
        return;
      }
      const name = commitName(typed);
      const shipId = data().shipId;
      const sig = saveRunSignature(name);
      if (scoreSaved && sig === lastSaveSignature) {
        els.saveMsg.textContent = lastSaveOk ? "Esta partida já foi enviada." : "Esta partida não pode mais ser enviada.";
        return;
      }
      const kind = mode === "story" ? "story" : "survival";
      const extra = mode === "story" ? `fase ${stageId}` : `onda ${wave}`;
      lastSaveSignature = sig;
      const ticket = runTicket;
      saveInFlight = true;
      publishRankEntry(
        els.saveMsg,
        kind,
        {
          name,
          score,
          extra,
          shipId,
          wave,
          playSeconds: Math.floor(elapsed),
        },
        sig
      ).then((r) => {
        if (ticket !== runTicket) return;
        saveInFlight = false;
        if (r && r.ok) {
          scoreSaved = true;
          lastSaveOk = true;
        } else if (r && r.final) {
          scoreSaved = true;
          lastSaveOk = false;
        } else {
          scoreSaved = false;
          if (r && r.reason === "rate_limit") saveCooldownUntil = Date.now() + 4000;
        }
      });
    });
    listen(els.btnFlightReport, "click", () => {
      if (mode !== "survival" || state !== "dead") return;
      const start = sessionEvents.map(e => e.event).lastIndexOf("run_started");
      const events = sessionEvents.slice(Math.max(0, start));
      const report = { version: 1, scoreRules: 2, partial: start < 0, events };
      GameUi.downloadJson("astra-voo.json", JSON.stringify(report, null, 2));
    });
    listen(els.btnRetry, "click", () => {
      if (mode === "story") startStoryStage(stageId);
      else if (likeDevLab()) startDevLab();
      else startSurvival();
    });
    listen(els.btnOverMenu, "click", goMenu);
    listen(els.btnNext, "click", () => startStoryStage(stageId + 1));
    listen(els.btnClearMenu, "click", goMenu);
    listen(els.btnWinSave, "click", () => {
      const typed = els.winName.value;
      if (typedNameInvalid(typed)) {
        commitName(typed);
        return;
      }
      const name = commitName(typed);
      const sig = saveRunSignature(name);
      if (scoreSaved && sig === lastSaveSignature) {
        els.winMsg.textContent = lastSaveOk ? "Esta campanha já foi enviada." : "Esta campanha não pode mais ser enviada.";
        return;
      }
      scoreSaved = true;
      lastSaveSignature = sig;
      const shipId = data().shipId;
      publishRankEntry(
        els.winMsg,
        "story",
        {
          name,
          score,
          extra: "campanha",
          shipId,
          playSeconds: Math.floor(elapsed),
        },
        sig
      );
    });
    listen(els.btnWinMenu, "click", goMenu);
    listen(els.pilotName, "change", () => commitName(els.pilotName.value));
  }

  function wireGameBridge() {
    GameBridge.patch({
      getEvents: () => sessionEvents.map(e => ({ ...e })),
      getEls: () => els,
      getCanvas: () => canvas,
      getState: () => state,
      setState: (v) => {
        state = v;
      },
      getRunId: () => runId,
      setRunId: (v) => {
        runId = isRunId(v) ? v : null;
      },
      buildSessionSnapshot,
      applySessionSnapshot,
      getMode: () => mode,
      setMode: (v) => {
        mode = v;
      },
      getW: () => w,
      getH: () => h,
      getPlayer: () => player,
      setPlayer: (p) => {
        player = p;
      },
      getRemote: () => remote,
      setRemote: (r) => {
        remote = r;
      },
      getRemoteGoal: () => remoteGoal,
      setRemoteGoal: (g) => {
        remoteGoal = g;
      },
      getBullets: () => bullets,
      getRocks: () => rocks,
      getEnemies: () => enemies,
      getParticleCount: () => particles.length,
      getBosses: () => bosses,
      getPowers: () => powers,
      getBossDrones: () => bossDrones,
      getMegaBoss: () => megaBoss,
      getBossState: () => bossState,
      getBossPhase: () => bossPhase,
      setBossPhase: (v) => {
        bossPhase = v;
      },
      getScore: () => score,
      setScore: (v) => {
        score = v;
      },
      getStageScore: () => stageScore,
      getStageId: () => stageId,
      getElapsed: () => elapsed,
      getWave: () => wave,
      getWaveTime: () => waveTime,
      setWaveTime: (seconds) => { waveTime = seconds; },
      setWave: (v) => {
        wave = v;
      },
      getDiffTier: () => diffTier,
      getCombo: () => combo,
      getComboSinceHit: () => comboSinceHit,
      comboFill: () => {
        if (!combo) return 0;
        if (comboLocked()) return 1;
        const remaining = Math.max(0, COMBO_IDLE_GRACE - comboSinceHit) + comboTime;
        return Math.min(1, remaining / (COMBO_IDLE_GRACE + comboTimerMax()));
      },
      getSpawningEnabled: () => spawningEnabled,
      getSpawnRock: () => spawnRock,
      setSpawnRock: (v) => {
        spawnRock = v;
      },
      getSpawnEnemy: () => spawnEnemy,
      setSpawnEnemy: (v) => {
        spawnEnemy = v;
      },
      getSpawnHeal: () => spawnHeal,
      setSpawnHeal: (v) => {
        spawnHeal = v;
      },
      getSurgeTimer: () => surgeTimer,
      setSurgeTimer: (v) => {
        surgeTimer = v;
      },
      getLinkLive: () => linkLive,
      setLinkLive: (v) => {
        linkLive = v;
      },
      getLinkName: () => linkName,
      setLinkName: (v) => {
        linkName = v;
      },
      getLinkShip: () => linkShip,
      setLinkShip: (v) => {
        linkShip = v;
      },
      getLinkAcc: () => linkAcc,
      setLinkAcc: (v) => {
        linkAcc = v;
      },
      getPendingMode: () => pendingMode,
      setPendingMode: (v) => {
        pendingMode = v;
      },
      getPendingDevFight: () => pendingDevFight,
      getSelectedShipId: () => selectedShipId,
      setSelectedShipId: (v) => {
        selectedShipId = v;
      },
      getLinkPendingCode: () => linkPendingCode,
      setLinkPendingCode: (v) => {
        linkPendingCode = v;
      },
      setStageStartScore: (v) => {
        stageStartScore = v;
      },
      getSurvivalMegaTypeId: () => survivalMegaTypeId,
      COMBO_IDLE_GRACE,
      HIT_STOP_BIG_MS,
      HIT_STOP_BOSS_MS,
      data,
      devLabUnlocked,
      dedupeLocalBoard,
      shipRankLabel,
      armLoop,
      caps,
      linkHost,
      linkGuest,
      likeSurvival,
      likeDevLab,
      emillyLove,
      megaEncounterActive,
      spawnBoss,
      restoreAddsAfterClassicBoss,
      setSpawningEnabled: (v) => {
        spawningEnabled = !!v;
      },
      comboLocked,
      multiplier,
      survivalDifficulty,
      strike,
      resolveSpentDrones,
      grantPower,
      addScore,
      registerComboHit,
      cutBullet,
      releaseEnemyAt,
      completeStage,
      megaBossPlayerBulletHit,
      lancaDuplicateOnHit,
      burst,
      rumble,
      bumpHitStop,
      bumpShake: (n) => {
        shake = Math.max(shake, n);
      },
      dropHeal,
      spawnBoss,
      beginMegaBossEncounter,
      maybeSpawnSurvivalBoss,
      survivalSurge,
      commitName,
      hangupLink,
      resetArena,
      gameOver,
      applyWorld,
      spawnRemoteShot,
      paintShips,
      setPilotSlot,
      clearLinkHello: () => {
        clearInterval(linkHello);
        linkHello = 0;
      },
      setLinkHello: (id) => {
        linkHello = id;
      },
    });
  }

  function init() {
    canvas = document.getElementById("game");
    ctx = canvas.getContext("2d");
    if (typeof Features !== "undefined") Features.prune(document);
    els = GameUi.collectElements();
    GameUi.install({
      getEls: () => els,
      getCanvas: () => canvas,
      getState: () => state,
      getMode: () => mode,
      armLoop,
      data,
      devLabUnlocked,
      dedupeLocalBoard,
      shipRankLabel,
    });
    wireGameBridge();

    Input.attach(canvas);
    Input.setDebugGate(debugKeysAllowed);
    Settings.bind();
    recordEvent("game_boot");
    if (Platform.isMobile()) recordEvent("mobile_session_started");
    selectedShipId = data().shipId || "lanca";
    resize();
    player = new Player(w / 2, h / 2, selectedShipId);
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && state === "play" && mode !== "link") pauseToggle();
    });
    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", resize);
      window.visualViewport.addEventListener("scroll", resize);
    }
    bind();
    const afterDevGate = () => {
      refreshTitle();
      syncCoopButton();
    };
    if (typeof DevAccess !== "undefined") {
      DevAccess.consumeUrlUnlock().then(afterDevGate);
    }
    if (typeof EasterEggStars !== "undefined") {
      EasterEggStars.bind({
        burst(x, y, color, n, speed) {
          burst(x, y, color, n, speed);
        },
        flash(msg, ms) {
          if (els.flash) showFlash(msg, ms || 900);
        },
      });
    }
    if (featureOn("online") && typeof Net !== "undefined") Net.on(onNet);
    refreshTitle();
    purgeSurvivalSession();
    if (typeof Cloud !== "undefined") {
      if (featureOn("online") && typeof Net !== "undefined") Cloud.watchCoop(() => syncCoopButton());
      const pending = typeof Cloud.flushPending === "function" ? Cloud.flushPending() : Promise.resolve([]);
      Cloud.pull()
        .then(() => refreshTitle())
        .then(() => pending)
        .then((results) => {
          if (!results || !results.length || !els.storySave) return;
          const okN = results.filter((r) => r && r.ok).length;
          const extra =
            okN === results.length
              ? "Um resultado pendente foi enviado ao ranking."
              : okN === 0
                ? "Não foi possível reenviar um resultado pendente."
                : "Alguns resultados pendentes foram reenviados.";
          const cur = String(els.storySave.textContent || "");
          els.storySave.textContent = cur ? cur + " " + extra : extra;
        })
        .catch(() => {});
    }
    syncCoopButton();
    syncPauseSave();
    if (data().options.introSeen) {
      recordEvent("menu_enter");
      state = "menu";
      showView("title");
    } else {
      state = "splash";
      showView("splash");
    }
    syncMenuPointer();
    armLoop();
  }

  return { init };
})();

  const boot = () => Game.init();
  window.SpaceSurvivor = Object.freeze({ start: boot });
})();
