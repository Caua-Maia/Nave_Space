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
      const pct = Math.max(0, Math.min(100, (left / cap) * 100));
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
    const byHud = { left: ws[0], top: ws[1], right: ws[2] };
    for (let i = 0; i < ws.length; i++) {
      if (ws[i].hud === "left") byHud.left = ws[i];
      if (ws[i].hud === "top") byHud.top = ws[i];
      if (ws[i].hud === "right") byHud.right = ws[i];
    }
    const slots = [
      [e.wsLeftFill, byHud.left, document.getElementById("ws-left")],
      [e.wsTopFill, byHud.top, document.getElementById("ws-top")],
      [e.wsRightFill, byHud.right, document.getElementById("ws-right")],
    ];
    for (let i = 0; i < slots.length; i++) {
      const fill = slots[i][0];
      const s = slots[i][1];
      const bar = slots[i][2];
      if (fill) setFill(fill, s && s.alive ? s.hp : 0, s ? s.maxHp : 1);
      if (bar) bar.classList.toggle("dead", !(s && s.alive));
    }
    const hp = model ? model.hp : megaBoss.coreHp;
    const hpMax = model ? model.hpMax : megaBoss.maxCoreHp;
    if (e.bossCoreFill) e.bossCoreFill.style.width = `${Math.max(0, (hp / Math.max(1, hpMax)) * 100)}%`;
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

    e.score.textContent = score.toLocaleString("pt-BR");
    const decaying = combo > 0 && comboSinceHit > c.COMBO_IDLE_GRACE && !c.comboLocked();
    e.combo.textContent =
      `x${c.multiplier()}` + (combo > 1 ? `  (${combo})` : "") + (decaying ? " ▾" : "");
    if (e.combo && e.combo.parentElement) {
      e.combo.parentElement.classList.toggle("combo-decay", decaying);
    }
    e.hp.style.width = `${Math.max(0, (player.hp / player.maxHp) * 100)}%`;
    if (e.hpNum) e.hpNum.textContent = `${Math.max(0, Math.ceil(player.hp))}`;
    if (e.shipName) e.shipName.textContent = player.shipName || "LANÇA";
    e.time.textContent = GameUi.formatTime(elapsed);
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
        const vLeft = SurvivalMega.getVulnerableLeft();
        const ph = SurvivalMega.getPhase();
        e.objective.textContent =
          vLeft > 0
            ? `NÚCLEO EXPOSTO ${vLeft.toFixed(1)}s · F${ph}`
            : SurvivalMega.isFinalOpen()
              ? `NÚCLEO EXPOSTO · F${ph}`
              : `FASE ${ph} — destrua os vitals`;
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
      e.wave.textContent = `ONDA ${wave} · T${diffTier}`;
      if (bossState === "WARN" && typeof SurvivalMega !== "undefined") {
        const def = SurvivalMega.def(survivalMegaTypeId);
        e.objective.textContent = `MEGA: ${def.name}`;
      } else if (megaBoss && megaBoss.survivalMode && bossState === "FIGHT") {
        const vLeft = SurvivalMega.getVulnerableLeft();
        const ph = SurvivalMega.getPhase();
        e.objective.textContent =
          vLeft > 0
            ? `NÚCLEO EXPOSTO ${vLeft.toFixed(1)}s · F${ph}`
            : SurvivalMega.isFinalOpen()
              ? `NÚCLEO EXPOSTO · F${ph}`
              : `FASE ${ph} — destrua os vitals`;
      } else {
        const eggObj =
          typeof EasterEggStars !== "undefined" ? EasterEggStars.objectiveOverride() : null;
        e.objective.textContent =
          eggObj ||
          (bosses.length
            ? `BOSS: ${bosses[0].name}`
            : `PRESSÃO ${(1 + wave * 0.045 + elapsed * 0.0055).toFixed(1)} · + cura · surtos`);
      }
    }
    e.pad.textContent = Input.status();
    if (megaBoss && (bossState === "INTRO" || bossState === "FIGHT" || bossState === "OUTRO")) {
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
