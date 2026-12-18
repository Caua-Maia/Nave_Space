const GameUi = (() => {
  let api = null;

  function install(a) {
    api = a;
  }

  function els() {
    return api.getEls();
  }

  function overlayOpen() {
    const e = els();
    return !!(e.overlay && !e.overlay.classList.contains("hidden"));
  }

  function gameplayFireAllowed() {
    return api.getState() === "play" && !overlayOpen();
  }

  function syncMenuPointer() {
    const canvas = api.getCanvas();
    const e = els();
    if (!canvas || !e.overlay) return;
    const menuOpen = overlayOpen();
    const st = api.getState();
    canvas.style.pointerEvents = menuOpen || st !== "play" ? "none" : "auto";
    if (typeof Input !== "undefined" && Input.setFireAllowed) {
      Input.setFireAllowed(gameplayFireAllowed());
    }
    if (menuOpen && typeof Input !== "undefined" && Input.clearPointerFire) Input.clearPointerFire();
    if (typeof TouchControls !== "undefined") {
      TouchControls.setVisible(!menuOpen && st === "play");
    }
    api.armLoop();
  }

  function bindUiShield() {
    const e = els();
    if (!e.overlay) return;
    e.overlay.addEventListener(
      "pointerdown",
      () => {
        if (typeof Input !== "undefined" && Input.clearPointerFire) Input.clearPointerFire();
      },
      true
    );
  }

  function showView(name) {
    document.querySelectorAll(".panel").forEach((p) => {
      p.classList.toggle("hidden", p.dataset.view !== name);
    });
    els().overlay.classList.remove("hidden");
    syncMenuPointer();
  }

  function hideOverlay() {
    els().overlay.classList.add("hidden");
    syncMenuPointer();
  }

  /** Tag da conta = a do ranking global: sha256('nave-tag:'+uid) da sessão anônima (calculada 1x por uid). */
  const ownTag = { uid: "", tag: "", busy: "" };

  function pilotTagOf() {
    const uid = typeof Auth !== "undefined" ? Auth.uid() : "";
    if (!uid) return "";
    if (ownTag.uid === uid) return ownTag.tag;
    if (ownTag.busy !== uid) {
      ownTag.busy = uid;
      Auth.tagOf(uid).then((tag) => {
        if (ownTag.busy !== uid) return;
        ownTag.uid = uid;
        ownTag.tag = tag || "";
        ownTag.busy = "";
        if (tag) refreshTitle();
      });
    }
    return "";
  }

  function pilotIdHint(s) {
    const tag = pilotTagOf(s);
    return tag ? ` · conta #${tag}` : "";
  }

  /** "Conta #XXXX criada." (ou "Conta criada." sem tag) para o piloto que ainda não tem nome. */
  function newAccountText(s) {
    const uid = typeof Auth !== "undefined" ? Auth.uid() : "";
    if (!uid) return "";
    const tag = pilotTagOf(s);
    return tag ? `Conta #${tag} criada.` : "Conta criada.";
  }

  function purgeSurvivalSession() {
    const sess = api.data().session;
    if (sess && sess.mode === "survival") Save.clearSession("survival");
  }

  function syncCoopButton() {
    const e = els();
    if (!e.btnLink) return;
    const online = typeof Features !== "undefined" && Features.on("online");
    const show = online && api.data().options.showCoop === true;
    e.btnLink.classList.toggle("hidden", !show);
    if (!show) return;
    const label = document.getElementById("btn-link-label");
    const ready = typeof Cloud !== "undefined" ? Cloud.coopReady() : false;
    const checking = typeof Cloud !== "undefined" && Cloud.coopReady() === null;
    if (checking) {
      e.btnLink.disabled = true;
      e.btnLink.classList.remove("coop-locked");
      if (label) label.textContent = "DOIS PILOTOS";
      return;
    }
    if (!ready) {
      e.btnLink.disabled = true;
      e.btnLink.classList.add("coop-locked");
      if (label) label.textContent = "SERVIDOR INDISPONÍVEL";
    } else {
      e.btnLink.disabled = false;
      e.btnLink.classList.remove("coop-locked");
      if (label) label.textContent = "DOIS PILOTOS";
    }
  }

  function syncPauseSave() {
    const e = els();
    if (!e.btnPauseSave) return;
    const canSave = api.getMode() === "story";
    e.btnPauseSave.classList.toggle("hidden", !canSave);
    e.btnPauseSave.disabled = !canSave;
  }

  /** Fases da história, ou 0 com a flag story desligada ou sem story.js carregado. */
  function storyStageCount() {
    if (typeof Features === "undefined" || !Features.on("story")) return 0;
    return typeof Story !== "undefined" && Story.stages ? Story.stages.length : 0;
  }

  function refreshTitle() {
    const e = els();
    const s = api.data();
    if (e.pilotName) e.pilotName.value = s.name;
    const idHint = pilotIdHint(s);
    let sess = s.session;
    if (sess && sess.mode === "survival") {
      Save.clearSession("survival");
      sess = null;
    }
    syncCoopButton();
    if (e.btnDev) e.btnDev.classList.toggle("hidden", !api.devLabUnlocked());
    const stages = storyStageCount();
    const story = stages > 0;
    if (e.btnContinue) e.btnContinue.classList.toggle("hidden", !(story && sess && sess.mode === "story"));
    if (!e.storySave) return;
    if (!Save.isPersistent()) {
      e.storySave.textContent = "Armazenamento indisponível. O progresso local ficará só nesta aba.";
      return;
    }
    if (!story) {
      if (s.name) e.storySave.textContent = `${s.name}${idHint}`;
      else if (typeof Auth === "undefined" || !Auth.uid()) e.storySave.textContent = "Jogando offline. Digite um nome para entrar no ranking quando a conexão voltar.";
      else e.storySave.textContent = `${newAccountText(s)} Digite um nome para entrar no ranking.`;
      return;
    }
    if (sess && sess.mode === "story") {
      const extra = `fase ${sess.stageId} · ${formatTime(sess.elapsed)}`;
      e.storySave.textContent = `Partida salva (${extra}). CONTINUAR retoma de onde parou.`;
    } else if (s.story.cleared >= stages) {
      e.storySave.textContent = `${s.name || "Piloto"}${idHint} · campanha completa · recorde local salvo`;
    } else {
      e.storySave.textContent = s.name
        ? `${s.name}${idHint} · história na fase ${s.story.nextStage} / ${stages} · score campanha ${s.story.campaignScore.toLocaleString("pt-BR")}`
        : typeof Auth === "undefined" || !Auth.uid()
          ? "Jogando offline. Digite um nome para entrar no ranking quando a conexão voltar."
          : `${newAccountText(s)} Digite um nome para gravar ranking e progresso da história.`;
    }
  }

  function formatTime(t) {
    const m = Math.floor(t / 60);
    const s = Math.floor(t % 60);
    return `${m}:${String(s).padStart(2, "0")}`;
  }

  function fillRankOl(ol, rows) {
    if (!ol) return;
    ol.textContent = "";
    if (!rows.length) {
      const li = document.createElement("li");
      li.textContent = "Nenhum registro ainda";
      ol.appendChild(li);
      return;
    }
    rows.forEach((entry) => {
      const li = document.createElement("li");
      const ship = api.shipRankLabel(entry.shipId);
      // pilot_tag vem pronto do get_leaderboard; linhas locais não têm tag
      const tag = /^[0-9A-F]{4}$/.test(String(entry.pilotTag || "")) ? entry.pilotTag : "";
      const who = String(entry.name || "ANÔNIMO") + (tag ? " #" + tag : "");
      const t =
        who +
        " — " +
        entry.score.toLocaleString("pt-BR") +
        (entry.extra ? " · " + String(entry.extra) : "") +
        (ship ? " · " + String(ship) : "") +
        (entry.verified === false ? " · antigo (antes da verificação)" : "");
      li.textContent = t;
      ol.appendChild(li);
    });
  }

  function downloadJson(file, text) {
    const link = document.createElement("a");
    link.download = file;
    link.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  function fillRanks() {
    const e = els();
    const paint = (survival, story) => {
      fillRankOl(e.rankSurvival, survival);
      fillRankOl(e.rankStory, story);
    };
    if (e.rankNote) e.rankNote.textContent = "Carregando ranking global…";
    const s = api.data();
    e.rankPrevious.classList.toggle("hidden", !s.previousBoard.length);
    fillRankOl(e.rankPreviousList, api.dedupeLocalBoard(s.previousBoard));
    paint(api.dedupeLocalBoard(s.survivalBoard), api.dedupeLocalBoard(s.storyBoard));
    if (typeof Cloud === "undefined") {
      if (e.rankNote) e.rankNote.textContent = "Ranking só neste aparelho.";
      return;
    }
    Cloud.boards().then((boards) => {
      if (api.getState() !== "ranks") return;
      if (!boards || !boards.ok) {
        if (e.rankNote) e.rankNote.textContent = "Nuvem offline — mostrando só este aparelho.";
        return;
      }
      const hasOld = (boards.survival || []).some((row) => row.verified === false);
      if (e.rankNote) {
        e.rankNote.textContent = hasOld
          ? "Top 10 global por piloto · inclui regras anteriores. “Antigo” é pontuação de antes da verificação."
          : "Top 10 global por piloto · inclui regras anteriores.";
      }
      paint(boards.survival, boards.story);
    });
  }

  function collectElements() {
    return {
      overlay: document.getElementById("overlay"),
      hud: document.getElementById("hud"),
      devStats: document.getElementById("dev-stats"),
      pulse: document.getElementById("pulse"),
      pauseBuild: document.getElementById("pause-build"),
      overStats: document.getElementById("over-stats"),
      overBuild: document.getElementById("over-build"),
      overReward: document.getElementById("over-reward"),
      paintShop: document.getElementById("paint-shop"),
      paintTitle: document.getElementById("paint-title"),
      paintGoal: document.getElementById("paint-goal"),
      paints: document.getElementById("paints"),
      score: document.getElementById("score"),
      comboHits: document.getElementById("combo-hits"),
      combo: document.getElementById("combo"),
      hp: document.getElementById("hp-bar"),
      hpNum: document.getElementById("hp-num"),
      shipName: document.getElementById("ship-name"),
      buffTimers: document.getElementById("buff-timers"),
      shipGrid: document.getElementById("ship-grid"),
      btnShipGo: document.getElementById("btn-ship-go"),
      btnShipBack: document.getElementById("btn-ship-back"),
      time: document.getElementById("time"),
      wave: document.getElementById("wave"),
      objective: document.getElementById("objective"),
      pad: document.getElementById("pad-status"),
      flash: document.getElementById("combo-flash"),
      menuPad: document.getElementById("menu-pad"),
      pilotName: document.getElementById("pilot-name"),
      nameHint: document.getElementById("name-hint"),
      storySave: document.getElementById("story-save"),
      btnStory: document.getElementById("btn-story"),
      btnSurvival: document.getElementById("btn-survival"),
      btnDev: document.getElementById("btn-dev"),
      btnDevBack: document.getElementById("btn-dev-back"),
      viewDev: document.getElementById("view-dev"),
      btnLink: document.getElementById("btn-link"),
      btnLinkHost: document.getElementById("btn-link-host"),
      btnLinkJoin: document.getElementById("btn-link-join"),
      btnLinkBack: document.getElementById("btn-link-back"),
      linkCode: document.getElementById("link-code"),
      linkRoom: document.getElementById("link-room"),
      linkStatus: document.getElementById("link-status"),
      viewLink: document.getElementById("view-link"),
      linkLobbyCode: document.getElementById("link-lobby-code"),
      linkLobbyStatus: document.getElementById("link-lobby-status"),
      linkLobbyMate: document.getElementById("link-lobby-mate"),
      btnLinkStart: document.getElementById("btn-link-start"),
      btnLinkLobbyBack: document.getElementById("btn-link-lobby-back"),
      shipSubtitle: document.getElementById("ship-subtitle"),
      btnContinue: document.getElementById("btn-continue"),
      btnRanks: document.getElementById("btn-ranks"),
      btnEnter: document.getElementById("btn-enter"),
      btnHelp: document.getElementById("btn-help"),
      btnHelpBack: document.getElementById("btn-help-back"),
      btnFlightReport: document.getElementById("btn-flight-report"),
      btnOptions: document.getElementById("btn-options"),
      btnPauseOptions: document.getElementById("btn-pause-options"),
      btnOptBack: document.getElementById("btn-opt-back"),
      btnOptLayout: document.getElementById("btn-opt-layout"),
      btnOptReset: document.getElementById("btn-opt-reset"),
      btnOptTest: document.getElementById("btn-opt-test"),
      briefKicker: document.getElementById("brief-kicker"),
      briefTitle: document.getElementById("brief-title"),
      briefText: document.getElementById("brief-text"),
      briefGoal: document.getElementById("brief-goal"),
      btnBriefGo: document.getElementById("btn-brief-go"),
      btnBriefBack: document.getElementById("btn-brief-back"),
      rankSurvival: document.getElementById("rank-survival"),
      rankStory: document.getElementById("rank-story"),
      btnRanksBack: document.getElementById("btn-ranks-back"),
      btnResume: document.getElementById("btn-resume"),
      btnPauseSave: document.getElementById("btn-pause-save"),
      btnPauseMenu: document.getElementById("btn-pause-menu"),
      overText: document.getElementById("over-text"),
      overName: document.getElementById("over-name"),
      overNameRow: document.getElementById("over-name-row"),
      btnSaveScore: document.getElementById("btn-save-score"),
      rankPrevious: document.getElementById("rank-previous"),
      rankPreviousList: document.getElementById("rank-previous-list"),
      rankNote: document.getElementById("rank-note"),
      btnRetry: document.getElementById("btn-retry"),
      btnOverMenu: document.getElementById("btn-over-menu"),
      saveMsg: document.getElementById("save-msg"),
      clearText: document.getElementById("clear-text"),
      btnNext: document.getElementById("btn-next"),
      btnClearMenu: document.getElementById("btn-clear-menu"),
      winText: document.getElementById("win-text"),
      winName: document.getElementById("win-name"),
      btnWinSave: document.getElementById("btn-win-save"),
      btnWinMenu: document.getElementById("btn-win-menu"),
      winMsg: document.getElementById("win-msg"),
      bossHud: document.getElementById("boss-hud"),
      bossName: document.getElementById("boss-name"),
      bossHp: document.getElementById("boss-hp"),
      bossHudMega: document.getElementById("boss-hud-mega"),
      bossMegaTitle: document.getElementById("boss-mega-title"),
      wsLeftFill: document.getElementById("ws-left-fill"),
      wsTopFill: document.getElementById("ws-top-fill"),
      wsRightFill: document.getElementById("ws-right-fill"),
      bossCoreFill: document.getElementById("boss-core-fill"),
    };
  }

  return {
    install,
    collectElements,
    overlayOpen,
    gameplayFireAllowed,
    syncMenuPointer,
    bindUiShield,
    showView,
    hideOverlay,
    purgeSurvivalSession,
    syncCoopButton,
    syncPauseSave,
    refreshTitle,
    formatTime,
    downloadJson,
    fillRanks,
    fillRankOl,
  };
})();
