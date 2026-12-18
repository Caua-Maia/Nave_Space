const GameHud = (() => {
  const BUFF_ROWS = [
    { key: "rapid", label: "R", color: "#4de8ff", cur: "rapid", max: "rapidMax" },
    { key: "shield", label: "E", color: "#7cffb2", cur: "shield", max: "shieldMax" },
    { key: "multi", label: "T", color: "#ffe566", cur: "multi", max: "multiMax" },
  ];

  function paintBuffTimers(player) {
    const e = els();
    const box = e.buffTimers;
    if (!box || !player) return;
    let any = false;
    let html = "";
    BUFF_ROWS.forEach((row) => {
      const left = player[row.cur] || 0;
      if (left <= 0.05) return;
      any = true;
      const cap = Math.max(left, player[row.max] || left, 0.01);
      const pct = Math.round(Math.max(0, Math.min(100, (left / cap) * 100)));
      html +=
        '<div class="buff-chip" data-buff="' +
        row.key +
        '">' +
        '<span class="buff-tag" style="color:' +
        row.color +
        '">' +
        row.label +
        "</span>" +
        '<div class="buff-track"><div class="buff-fill" style="width:' +
        pct +
        "%;background:" +
        row.color +
        '"></div></div>' +
        '<span class="buff-sec">' +
        left.toFixed(1) +
        "s</span></div>";
    });
    if (box.dataset.display === html) return;
    box.dataset.display = html;
    box.innerHTML = html;
    box.classList.toggle("hidden", !any);
  }

  function els() {
    return GameBridge.k.getEls();
  }

  function updateMegaBossHud() {
    const c = GameBridge.k;
    const megaBoss = c.getMegaBoss();
    const e = els();
    if (!megaBoss || !e.bossHudMega) return;
    const model = typeof megaBoss.hudModel === "function" ? megaBoss.hudModel() : null;
    const ws = (model && model.cores) || megaBoss.weakSpots || megaBoss.subCores || [];
    const setFill = (el, cur, max) => {
      if (!el) return;
      el.style.width = `${Math.max(0, Math.min(100, (cur / Math.max(1, max)) * 100))}%`;
    };
    // Mantém as três barras originais e reutiliza as cinco extras da Órbita.
    const row = e.wsLeftFill?.parentElement?.parentElement;
    if (row && row.children) {
      for (let i = row.children.length; i < ws.length; i++) {
        const bar = document.createElement("div");
        bar.className = "ws-bar";
        const fill = document.createElement("div");
        fill.className = "fill";
        bar.appendChild(fill);
        row.appendChild(bar);
      }
      for (let i = 0; i < row.children.length; i++) {
        const bar = row.children[i];
        const s = ws[i];
        bar.hidden = !s;
        if (!s) continue;
        setFill(bar.firstElementChild, s.alive ? s.hp : 0, s.maxHp);
        bar.classList.toggle("dead", !s.alive);
      }
    }
    const hp = model ? model.hp : megaBoss.coreHp;
    const hpMax = model ? model.hpMax : megaBoss.maxCoreHp;
    setFill(e.bossCoreFill, hp, hpMax);
  }

  function megaObjective(boss) {
    const ph = SurvivalMega.getPhase();
    const left = Math.max(SurvivalMega.getVulnerableLeft(), boss.staggerLeft || 0);
    if (left > 0) return `F${ph} · ATIRE NO NÚCLEO · ${left.toFixed(1)}s`;
    if (SurvivalMega.isFinalOpen()) return `F${ph} · ATIRE NO NÚCLEO`;
    if (boss.profileId === "orbita" && !boss.hazardsArmed()) {
      return `ANEL ATIVA EM ${(boss.armingTime - boss.fightT).toFixed(1)}s`;
    }
    const targets = boss.profileId === "orbita" ? "NÓS" : boss.profileId === "prisma" ? "CANHÕES" : "REATORES";
    const spots = boss.weakSpots;
    let alive = 0;
    for (const spot of spots) if (spot.alive) alive++;
    return `ESCUDO ATIVO · DESTRUA ${targets} ${alive}/${spots.length}`;
  }

  function paint() {
    const c = GameBridge.k;
    const e = els();
    const player = c.getPlayer();
  const score = c.getScore();
  const combo = c.getCombo();
  const comboSinceHit = c.getComboSinceHit();
  const mode = c.getMode();
  const stageId = c.getStageId();
  const elapsed = c.getElapsed();
  const wave = c.getWave();
  const diffTier = c.getDiffTier();
  const bossPhase = c.getBossPhase();
  const bosses = c.getBosses();
  const megaBoss = c.getMegaBoss();
  const bossState = c.getBossState();
  const remote = c.getRemote();
  const pendingDevFight = c.getPendingDevFight();
  const survivalMegaTypeId = c.getSurvivalMegaTypeId();

    const points = score.toLocaleString("pt-BR");
    if (e.score.textContent !== points) e.score.textContent = points;
    const decaying = combo > 0 && comboSinceHit > c.COMBO_IDLE_GRACE && !c.comboLocked();
    const hits = combo + (combo === 1 ? " ACERTO" : " ACERTOS");
    if (e.comboHits.textContent !== hits) e.comboHits.textContent = hits;
    const mult = c.multiplier();
    if (e.combo.textContent !== "×" + mult) {
      e.combo.textContent = "×" + mult;
      e.combo.classList.toggle("combo-peak", mult === 5);
    }
    e.combo.style.backgroundSize = Math.round(c.comboFill() * 100) + "% 3px";
    if (e.combo && e.combo.parentElement) {
      e.combo.parentElement.classList.toggle("combo-decay", decaying);
    }
    e.hp.style.width = `${Math.max(0, (player.hp / player.maxHp) * 100)}%`;
    if (e.hpNum) e.hpNum.textContent = `${Math.max(0, Math.ceil(player.hp))}`;
    if (e.shipName) e.shipName.textContent = player.shipName || "LANÇA";
    const time = GameUi.formatTime(elapsed);
    if (e.time.textContent !== time) e.time.textContent = time;
    e.pulse.classList.toggle("hidden", !player.build);
    if (player.build) {
      const left = Math.ceil(player.build.pulseLeft);
      e.pulse.disabled = left > 0;
      const mobile = Platform.isMobile();
      e.pulse.textContent = left ? `PULSO ${left}s` : mobile ? "PULSO" : `PULSO · ${Input.pulseLabel()} / L2`;
    }
    if (mode === "story") {
      const st = Story.get(stageId);
      e.wave.textContent = `FASE ${st.id} · ${st.title}`;
      e.objective.textContent = Story.objectiveText(st, {
        score: c.getStageScore(),
        elapsed,
        bossPhase,
        bossAlive: bosses.length > 0 || c.megaEncounterActive(),
        bossName: (bosses[0] && bosses[0].name) || (megaBoss && megaBoss.name),
      });
    } else if (c.likeDevLab()) {
      const fight = pendingDevFight || { label: "DEV" };
      e.wave.textContent = `DEV · ${player.shipName || "NAVE"}`;
      if (bossState === "WARN" && typeof SurvivalMega !== "undefined") {
        const def = SurvivalMega.def(survivalMegaTypeId);
        e.objective.textContent = `MEGA: ${def.name}`;
      } else if (megaBoss && megaBoss.survivalMode && bossState === "FIGHT") {
        e.objective.textContent = megaObjective(megaBoss);
      } else {
        e.objective.textContent = bosses.length
          ? `BOSS: ${bosses[0].name}`
          : c.megaEncounterActive()
            ? fight.label
            : `${fight.label} · arena limpa`;
      }
    } else if (mode === "link") {
      e.wave.textContent = `ONDA ${wave} · T${diffTier}`;
      const mate = remote && remote.pilotName ? remote.pilotName : "PARCEIRO";
      e.objective.textContent = bosses.length
        ? `${mate} · BOSS: ${bosses[0].name}`
        : `${mate} · SOBREVIVÊNCIA`;
    } else {
      const remaining = Math.ceil(GameSpawn.waveLength(wave) - c.getWaveTime());
      e.wave.textContent = bosses.length || c.megaEncounterActive() ? `ONDA ${wave}` : `ONDA ${wave} · ${remaining}s`;
      if (bossState === "WARN" && typeof SurvivalMega !== "undefined") {
        const def = SurvivalMega.def(survivalMegaTypeId);
        e.objective.textContent = `MEGA: ${def.name}`;
      } else if (megaBoss && megaBoss.survivalMode && bossState === "FIGHT") {
        e.objective.textContent = megaObjective(megaBoss);
      } else {
        const eggObj =
          typeof EasterEggStars !== "undefined" ? EasterEggStars.objectiveOverride() : null;
        if (eggObj) e.objective.textContent = eggObj;
        else if (bosses.length) e.objective.textContent = `DERROTE ${bosses[0].name}`;
        else if (remaining <= 3) e.objective.textContent = "PREPARE-SE PARA A PRÓXIMA ONDA";
        else if (elapsed < 10 && player.build && !player.build.moved) e.objective.textContent = "MOVA A NAVE PARA DESVIAR";
        else if (elapsed < 15 && player.build && !player.build.shots) e.objective.textContent = "MIRE E ATIRE NAS ROCHAS";
        else if (elapsed < 20 && c.getPowers().some((p) => p.type === "rapid")) e.objective.textContent = "COLETE R · TIRO RÁPIDO";
        else if (elapsed < 8 && c.getRocks().some(r => r.starter)) e.objective.textContent = "DESTRUA A ROCHA PEQUENA";
        else if (elapsed < 16) e.objective.textContent = "DESVIE DOS TIROS COM ANEL";
        else if (elapsed < 32 && !player.build?.pulses) e.objective.textContent = "PULSO · LIMPA TIROS E CAUSA DANO";
        else if (elapsed < 42) e.objective.textContent = "ACERTOS EM SÉRIE · ATÉ ×5 PONTOS";
        else if (elapsed < 55) e.objective.textContent = "+ CURA · E ESCUDO · T RAJADA";
        else e.objective.textContent = wave % 4 === 3 ? "CHEFE NA PRÓXIMA ONDA" : "SOBREVIVA";
      }
    }
    e.pad.textContent = mode === "survival" && elapsed < 10 ? Input.flightHint() : "";
    if (megaBoss && (bossState === "INTRO" || bossState === "FIGHT" || bossState === "OUTRO")) {
      if (bossState === "INTRO" && megaBoss.profileId === "orbita") e.objective.textContent = "SAIA DO ANEL";
      if (bossState === "OUTRO") e.objective.textContent = `${megaBoss.name} DERROTADO`;
      if (e.bossHud) e.bossHud.classList.add("hidden");
      if (e.bossHudMega) e.bossHudMega.classList.remove("hidden");
      if (e.bossMegaTitle) {
        const sub = megaBoss.displaySubtitle ? ` — ${megaBoss.displaySubtitle.toUpperCase()}` : "";
        e.bossMegaTitle.textContent = `${megaBoss.name || "MEGA"}${sub}`;
      }
      updateMegaBossHud();
    } else if (bosses[0]) {
      if (e.bossHud) e.bossHud.classList.remove("hidden");
      e.bossName.textContent = bosses[0].name;
      if (e.bossHp) e.bossHp.style.width = `${Math.max(0, (bosses[0].hp / bosses[0].maxHp) * 100)}%`;
      if (e.bossHudMega) e.bossHudMega.classList.add("hidden");
    } else {
      if (e.bossHud) e.bossHud.classList.add("hidden");
      if (e.bossHudMega) e.bossHudMega.classList.add("hidden");
    }
    paintBuffTimers(player);
  }

  return { paint, updateMegaBossHud };
})();
