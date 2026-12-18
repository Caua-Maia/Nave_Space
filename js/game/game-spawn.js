const GameSpawn = (() => {
  function waveLength(wave) {
    return Math.max(14, 22 - Math.floor(wave / 12));
  }

  function tickStory() {
    const c = GameBridge.k;
    const stageId = c.getStageId();
    const stageScore = c.getStageScore();
    const elapsed = c.getElapsed();
    const bosses = c.getBosses();
    const megaBoss = c.getMegaBoss();
    const bossPhase = c.getBossPhase();
    const st = Story.get(stageId);
    if (st.type === "score" && stageScore >= st.target) c.completeStage();
    if (st.type === "survive_boss") {
      if (!bossPhase && elapsed >= st.duration) {
        c.setBossPhase(true);
        c.spawnBoss(st.boss);
      }
    }
    if (st.type === "boss" && elapsed > 2.2 && !bosses.length && !megaBoss && !bossPhase) {
      c.setBossPhase(true);
      if (st.boss === "mega") c.beginMegaBossEncounter();
      else c.spawnBoss(st.boss);
    }
  }

  function wave(dt) {
    const c = GameBridge.k;
    const spawningEnabled = c.getSpawningEnabled();
    const player = c.getPlayer();
    const remote = c.getRemote();
    const w = c.getW();
    const h = c.getH();
    const mode = c.getMode();
    const elapsed = c.getElapsed();
    const wave = c.getWave();
    const rocks = c.getRocks();
    const enemies = c.getEnemies();
    let spawnRock = c.getSpawnRock();
    let spawnEnemy = c.getSpawnEnemy();
    let spawnHeal = c.getSpawnHeal();
    let surgeTimer = c.getSurgeTimer();

    if (!spawningEnabled) {
      spawnHeal -= dt;
      const needy = player.hp < player.maxHp || (c.linkHost() && remote && remote.hp < remote.maxHp);
      if (spawnHeal <= 0 && needy && !c.megaEncounterActive() && !c.likeDevLab()) {
        const surv = c.likeSurvival() ? c.survivalDifficulty() : null;
        const healWait = surv ? surv.healInterval : player.hp < 40 ? 11 : 17;
        spawnHeal = healWait + rand(0, 4);
        if (wave < 25 || Math.random() < 0.65) {
          const p = spawnEdge(w, h, 60);
          c.dropHeal(Math.max(80, Math.min(w - 80, p.x)), Math.max(80, Math.min(h - 80, p.y)));
        }
      }
      if (mode === "story") tickStory();
      c.setSpawnHeal(spawnHeal);
      c.setSpawnRock(spawnRock);
      c.setSpawnEnemy(spawnEnemy);
      return;
    }
    spawnRock -= dt;
    spawnEnemy -= dt;
    spawnHeal -= dt;
    const { rockMax, enemyMax } = c.caps();
    const surv = c.likeSurvival() ? c.survivalDifficulty() : null;
    const rockRate = surv ? surv.rockRate : Math.max(1.15, 2.4 - elapsed * 0.012);
    const enemyRate = surv ? surv.enemyRate : Math.max(2.1, 6.2 - elapsed * 0.018);
    const survival = mode === "survival";
    const waveLen = c.likeSurvival() ? waveLength(wave) : 22;
    const waveTime = survival ? c.getWaveTime() + dt : 0;
    const breather = survival && waveTime >= waveLen - 3;
    if (!breather && spawnRock <= 0 && rocks.length < rockMax) {
      spawnRock = rockRate * (0.92 + Math.random() * 0.16);
      const p = spawnEdge(w, h, 12);
      const bigRock =
        (mode === "survival" || c.linkHost()) && wave > 8 && Math.random() < 0.35 + wave * 0.002;
      const size = bigRock ? 3 : Math.random() < 0.45 ? 3 : Math.random() < 0.75 ? 2 : 1;
      const toward = Math.atan2(player.y - p.y, player.x - p.x) + rand(-0.55, 0.55);
      const spd = surv ? surv.rockSpeed * (0.9 + Math.random() * 0.25) : 36 + Math.min(wave, 12) * 5;
      rocks.push(new Asteroid(p.x, p.y, size, Math.cos(toward) * spd, Math.sin(toward) * spd));
    }
    const love = c.emillyLove();
    const enemyCap = love ? Math.min(22, enemyMax + 10) : enemyMax;
    const enemyWait = love ? Math.min(enemyRate, 0.48) : enemyRate;
    const enemyStart = survival ? 4 : mode === "story" && Story.get(c.getStageId()).type === "boss" ? 1.2 : 7;
    if ((love || (!breather && elapsed > enemyStart)) && spawnEnemy <= 0 && enemies.length < enemyCap) {
      spawnEnemy = enemyWait * (0.9 + Math.random() * 0.2);
      const p = spawnEdge(w, h, 8);
      let type = survival && !love && elapsed < 14
        ? elapsed < 8 ? "chaser" : "shooter"
        : pickEnemyType(surv ? surv.scale : 1 + elapsed * 0.012);
      if (survival && !love && waveTime < 7 && wave >= 5 && wave % 4 === 1 &&
          !enemies.some(e => e.type === "summoner")) type = "summoner";
      if (survival && !love && elapsed < 8) {
        p.x = player.x > w * 0.5 ? 0 : w;
        p.y = h * 0.42;
      }
      spawnPooledEnemy(enemies, p.x, p.y, type, surv ? surv.scale : 1);
    }
    const needy = player.hp < player.maxHp || (c.linkHost() && remote && remote.hp < remote.maxHp);
    if (spawnHeal <= 0 && needy) {
      const healWait = surv ? surv.healInterval : player.hp < 40 ? 11 : 17;
      spawnHeal = healWait + rand(0, 4);
      if (wave < 25 || Math.random() < 0.65) {
        const p = spawnEdge(w, h, 60);
        c.dropHeal(Math.max(80, Math.min(w - 80, p.x)), Math.max(80, Math.min(h - 80, p.y)));
      }
    }

    if (c.likeSurvival() && !breather && !c.megaEncounterActive()) {
      surgeTimer -= dt;
      if (surgeTimer <= 0) {
        surgeTimer = Math.max(8, 22 - wave * 0.08 - c.getDiffTier() * 0.15) * (0.75 + Math.random() * 0.5);
        c.setSurgeTimer(surgeTimer);
        if (wave >= 5) c.survivalSurge();
      }
    }

    const newWave = survival ? wave + (waveTime >= waveLen ? 1 : 0) : 1 + Math.floor(elapsed / waveLen);
    if (survival) c.setWaveTime(newWave === wave ? waveTime : waveTime - waveLen);
    if (newWave !== wave) {
      c.setWave(newWave);
      if (c.likeSurvival()) {
        c.maybeSpawnSurvivalBoss();
        if (typeof EasterEggStars !== "undefined") {
          EasterEggStars.onWave(newWave, w, h, { likeSurvival: c.likeSurvival });
        }
      }
    }

    if (mode === "story") tickStory();
    c.setSpawnRock(spawnRock);
    c.setSpawnEnemy(spawnEnemy);
    c.setSpawnHeal(spawnHeal);
    c.setSurgeTimer(surgeTimer);
  }

  return { wave, tickStory, waveLength };
})();
