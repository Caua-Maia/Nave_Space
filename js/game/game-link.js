const GameLink = (() => {
  function els() {
    return GameBridge.k.getEls();
  }

  function rememberPilot() {
    const c = GameBridge.k;
    const e = els();
    c.setLinkName(c.commitName(e.pilotName.value) || "Piloto");
    c.setLinkShip(c.data().shipId || c.getSelectedShipId() || "lanca");
  }

  function pilotHello() {
  const c = GameBridge.k;
    Net.send({
      t: "hello",
      name: c.getLinkName(),
      shipId: c.getLinkShip(),
    });
  }

  function attachMate() {
    const c = GameBridge.k;
    const mate = Net.mate();
    const player = c.getPlayer();
    const w = c.getW();
    if (!mate || !player || !w) return;
    const side = Net.role() === "host" ? 0.38 : 0.62;
    let remote = c.getRemote();
    if (!remote) {
      remote = new Player(w * (1 - side), c.getH() * 0.5, mate.shipId);
      c.setRemote(remote);
      c.setRemoteGoal(null);
    } else if (mate.shipId && mate.shipId !== remote.shipId) {
      const spec = shipById(mate.shipId);
      remote.shipId = spec.id;
      remote.color = spec.color;
      remote.r = spec.r;
    }
    remote.pilotName = mate.name;
    c.setPilotSlot(remote, Net.role() === "host" ? "guest" : "host");
  }

  function startHelloPulse(inLobby) {
    const c = GameBridge.k;
    c.clearLinkHello();
    pilotHello();
    const id = setInterval(() => {
      if (inLobby && c.getState() !== "link-lobby") {
        c.clearLinkHello();
        return;
      }
      if (!inLobby && !c.getLinkLive()) {
        c.clearLinkHello();
        return;
      }
      if (!Net.mate()) {
        pilotHello();
        return;
      }
      if (inLobby) {
        refreshLinkLobby();
        return;
      }
      attachMate();
      c.clearLinkHello();
    }, 700);
    c.setLinkHello(id);
  }

  function syncShipSubtitle() {
    const e = els();
    if (!e.shipSubtitle) return;
    const c = GameBridge.k;
    const pendingMode = c.getPendingMode();
    const pendingDevFight = c.getPendingDevFight();
    if (pendingMode === "link-host") {
      e.shipSubtitle.textContent = "Escolha a nave. Depois você abre a sala e decide quando iniciar.";
    } else if (pendingMode === "link-guest") {
      e.shipSubtitle.textContent = "Escolha a nave antes de entrar na sala de espera.";
    } else if (pendingMode === "devlab") {
      const label = pendingDevFight && pendingDevFight.label ? pendingDevFight.label : "o alvo";
      e.shipSubtitle.textContent = `Lab DEV · ${label}. Teste Lança, Dardo e Bastião neste confronto.`;
    } else {
      e.shipSubtitle.textContent =
        "Lança equilibrada. Dardo rápido e frágil. Bastião tank, 2 tiros retos.";
    }
  }

  function refreshLinkLobby() {
    const e = els();
    if (!e.linkLobbyCode) return;
    const code = Net.code() || "----";
    e.linkLobbyCode.textContent = code;
    const mate = Net.mate();
    const spec = mate && mate.shipId ? shipById(mate.shipId) : null;
    if (Net.role() === "host") {
      e.linkLobbyStatus.textContent = mate
        ? `${mate.name} entrou · nave ${spec ? spec.name : ""}`
        : `Sala ${code} aberta. Passe o código para o outro piloto.`;
      if (e.linkLobbyMate) {
        e.linkLobbyMate.textContent = mate ? "Quando quiser, aperte INICIAR PARTIDA." : "Você pode iniciar sozinho ou esperar.";
      }
    } else {
      e.linkLobbyStatus.textContent = mate
        ? `Conectado com ${mate.name}`
        : "Você entrou na sala.";
      if (e.linkLobbyMate) {
        e.linkLobbyMate.textContent = "Aguardando o dono da sala iniciar…";
      }
    }
  }

  function openLinkLobby() {
    const c = GameBridge.k;
    const e = els();
    c.setState("link-lobby");
    c.setLinkLive(false);
    c.setRemote(null);
    c.setRemoteGoal(null);
    const name = c.commitName(e.pilotName.value) || c.getLinkName() || "Piloto";
    c.setLinkName(name);
    const player = new Player(c.getW() * 0.5, c.getH() * 0.5, c.getLinkShip());
    c.setPlayer(player);
    c.setPilotSlot(player, Net.role() === "host" ? "host" : "guest");
    document.body.classList.toggle("link-role-host", Net.role() === "host");
    document.body.classList.toggle("link-role-guest", Net.role() === "guest");
    e.hud.classList.add("hidden");
    refreshLinkLobby();
    GameUi.showView("link-lobby");
  }

  function hostStartLink() {
    if (Net.role() !== "host" || GameBridge.k.getState() !== "link-lobby") return;
    Net.send({ t: "start" });
    startLinkArena();
  }

  function leaveLinkLobby() {
    const c = GameBridge.k;
    c.hangupLink();
    c.setPendingMode("survival");
    c.setState("link");
    GameUi.showView("link");
    const e = els();
    e.btnLinkHost.disabled = false;
    e.btnLinkJoin.disabled = false;
  }

  function startLinkArena() {
    const c = GameBridge.k;
    const e = els();
    if (c.getLinkLive()) {
      attachMate();
      pilotHello();
      return;
    }
    c.setLinkLive(true);
    c.setSelectedShipId(c.getLinkShip());
    c.setMode("link");
    c.setScore(0);
    c.setStageStartScore(0);
    c.resetArena();
    const side = Net.role() === "host" ? 0.38 : 0.62;
    const player = c.getPlayer();
    player.x = c.getW() * side;
    player.y = c.getH() * 0.5;
    c.setPilotSlot(player, Net.role() === "host" ? "host" : "guest");
    attachMate();
    c.setLinkAcc(0);
    c.setState("play");
    GameUi.hideOverlay();
    e.hud.classList.remove("hidden");
    startHelloPulse(false);
  }

  function openLink() {
    const c = GameBridge.k;
    const e = els();
    if (e.btnLink && (e.btnLink.disabled || e.btnLink.classList.contains("coop-locked"))) return;
    AudioFx.resume();
    c.commitName(e.pilotName.value);
    c.hangupLink();
    c.setState("link");
    e.linkCode.value = "";
    e.linkRoom.textContent = "----";
    e.linkStatus.textContent = "Crie ou entre com o código. Você escolhe a nave na sequência.";
    e.btnLinkHost.disabled = false;
    e.btnLinkJoin.disabled = false;
    GameUi.showView("link");
  }

  function createRoom() {
    const c = GameBridge.k;
    const e = els();
    c.commitName(e.pilotName.value);
    c.setPendingMode("link-host");
    c.setSelectedShipId(c.data().shipId || "lanca");
    c.setState("ships");
    syncShipSubtitle();
    c.paintShips();
    GameUi.showView("ships");
  }

  function enterRoom() {
    const c = GameBridge.k;
    const e = els();
    c.commitName(e.pilotName.value);
    const room = e.linkCode.value.trim().toUpperCase();
    if (room.length < 4) {
      e.linkStatus.textContent = "O código tem 4 caracteres.";
      return;
    }
    c.setLinkPendingCode(room);
    c.setPendingMode("link-guest");
    c.setSelectedShipId(c.data().shipId || "lanca");
    c.setState("ships");
    syncShipSubtitle();
    c.paintShips();
    GameUi.showView("ships");
  }

  function onNet(type, msg) {
    const c = GameBridge.k;
    const e = els();
    if (type === "ready") {
      e.linkRoom.textContent = msg.code || Net.code();
    }
    if (type === "joined") {
      const st = c.getState();
      if (st === "link-lobby" || c.getPendingMode() === "link-host" || c.getPendingMode() === "link-guest") {
        c.setPendingMode("survival");
        openLinkLobby();
        startHelloPulse(true);
      }
    }
    if (type === "peer") {
      if (c.getState() === "link-lobby") {
        refreshLinkLobby();
        pilotHello();
        return;
      }
      attachMate();
      pilotHello();
    }
    if (type === "start" && c.getState() === "link-lobby") {
      startLinkArena();
    }
    if (type === "ship") {
      const remote = c.getRemote();
      if (remote) {
        c.setRemoteGoal({
          x: Number(msg.x) * c.getW(),
          y: Number(msg.y) * c.getH(),
          aim: Number(msg.aim) || 0,
        });
        if (msg.shipId && msg.shipId !== remote.shipId) {
          const spec = shipById(msg.shipId);
          remote.shipId = spec.id;
          remote.color = spec.color;
          remote.r = spec.r;
        }
      }
    }
    if (type === "shot" && c.linkHost()) c.spawnRemoteShot(msg);
    if (type === "world") c.applyWorld(msg);
    if (type === "down" && (c.getState() === "play" || c.getState() === "pause")) c.gameOver();
    if (
      type === "fail" &&
      (c.getState() === "link" || c.getState() === "link-lobby" || (c.getMode() === "link" && !c.getLinkLive()))
    ) {
      if (c.getState() === "link-lobby") {
        if (e.linkLobbyStatus) e.linkLobbyStatus.textContent = msg.message || "Falha na sala.";
        leaveLinkLobby();
        return;
      }
      e.btnLinkHost.disabled = false;
      e.btnLinkJoin.disabled = false;
      if (e.viewLink) e.viewLink.classList.remove("hosting");
      e.linkStatus.textContent = msg.message || "Falha na sala.";
      c.setState("link");
      GameUi.showView("link");
    }
    if (type === "gone" && (c.getState() === "play" || c.getState() === "pause") && c.getMode() === "link") {
      c.setLinkLive(false);
      c.setRemote(null);
      c.setRemoteGoal(null);
      c.clearLinkHello();
      c.setState("link");
      e.hud.classList.add("hidden");
      e.btnLinkHost.disabled = false;
      e.btnLinkJoin.disabled = false;
      if (e.viewLink) e.viewLink.classList.remove("hosting");
      e.linkStatus.textContent = "A sala caiu. Crie de novo ou entre com o código.";
      GameUi.showView("link");
    }
  }

  return {
    rememberPilot,
    pilotHello,
    attachMate,
    startHelloPulse,
    syncShipSubtitle,
    refreshLinkLobby,
    openLinkLobby,
    hostStartLink,
    leaveLinkLobby,
    startLinkArena,
    openLink,
    createRoom,
    enterRoom,
    onNet,
  };
})();
