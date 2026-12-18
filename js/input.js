const Input = (() => {
  const keys = new Set();
  const mouse = { x: 0, y: 0, down: false, inside: false };
  let padIndex = null;
  let padName = "";
  let padMapping = "";
  const prevButtons = {};
  let fireAllowed = true;
  let pauseTap = false;
  let confirmTap = false;
  let fireTap = false;
  let pulseTap = false;
  let toggleFire = false;
  let latched = false;
  let pulseKey = "KeyQ";
  let boundCanvas = null;
  // Atalhos de debug (Shift/Alt/Ctrl+F8) só valem quando o jogo liberar (modo DEV). Padrão: desligado.
  let debugGate = () => false;

  // Gamepad / WASD: zona morta ~0,18. O limiar do analógico direito de tiro no celular fica em touch.js (TOUCH_FIRE_DEAD).
  const DEAD = 0.18;

  function stick(x, y) {
    const mag = Math.hypot(x, y);
    if (mag < DEAD) return { x: 0, y: 0, mag: 0 };
    const t = (mag - DEAD) / (1 - DEAD);
    const s = Math.min(1, t) / mag;
    return { x: x * s, y: y * s, mag: Math.min(1, t) };
  }

  function buttonValue(btn) {
    if (btn == null) return 0;
    if (typeof btn === "object") return btn.value ?? (btn.pressed ? 1 : 0);
    return btn ? 1 : 0;
  }

  function readPad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let gp = padIndex != null ? pads[padIndex] : null;
    if (!gp) {
      for (const p of pads) {
        if (p) {
          gp = p;
          padIndex = p.index;
          padName = p.id || "Gamepad";
          padMapping = p.mapping || "raw";
          break;
        }
      }
    }
    if (!gp) {
      padIndex = null;
      padName = "";
      return null;
    }

    const ax = gp.axes || [];
    const left = stick(ax[0] || 0, ax[1] || 0);

    let rx = ax[2] || 0;
    let ry = ax[3] || 0;
    // DualShock 4 em modo DirectInput às vezes usa eixos 2 e 5 no stick direito
    if (gp.mapping !== "standard" && Math.hypot(rx, ry) < DEAD && ax.length > 5) {
      const alt = stick(ax[2] || 0, ax[5] || 0);
      if (alt.mag > 0) {
        rx = ax[2] || 0;
        ry = ax[5] || 0;
      }
    }
    const right = stick(rx, ry);

    const btns = gp.buttons || [];
    const r2 = Math.max(buttonValue(btns[7]), buttonValue(btns[5]));
    const l2 = buttonValue(btns[6]);
    const start = buttonValue(btns[9]) > 0.5;
    const cross = buttonValue(btns[0]) > 0.5;
    const optionsAlt = buttonValue(btns[11]) > 0.5;

    return {
      left,
      right,
      shoot: r2 > 0.12 || right.mag > 0.55,
      r2,
      l2,
      start: start || optionsAlt,
      confirm: cross,
      name: padName,
      mapping: padMapping || gp.mapping,
    };
  }

  function justPressed(name, down) {
    const was = !!prevButtons[name];
    prevButtons[name] = down;
    return down && !was;
  }

  function snapshot() {
    const pad = readPad();
    const touch = typeof TouchControls !== "undefined" ? TouchControls.read() : null;
    let moveX = 0;
    let moveY = 0;
    if (keys.has("KeyA") || keys.has("ArrowLeft")) moveX -= 1;
    if (keys.has("KeyD") || keys.has("ArrowRight")) moveX += 1;
    if (keys.has("KeyW") || keys.has("ArrowUp")) moveY -= 1;
    if (keys.has("KeyS") || keys.has("ArrowDown")) moveY += 1;
    const kLen = Math.hypot(moveX, moveY) || 1;

    const kbMove = { x: moveX / kLen, y: moveY / kLen, mag: Math.min(1, Math.hypot(moveX, moveY)) };
    const desktop =
      typeof Platform !== "undefined"
        ? Platform.isDesktop()
        : typeof document !== "undefined" && document.body && document.body.dataset.platform === "desktop";
    const move =
      pad && pad.left.mag > 0.02
        ? { x: pad.left.x, y: pad.left.y, mag: pad.left.mag }
        : desktop && kbMove.mag > 0.02
          ? kbMove
          : touch && touch.mode && touch.left.mag > 0.02
            ? { x: touch.left.x, y: touch.left.y, mag: touch.left.mag }
            : kbMove;

    const gated = fireOpen();
    const touchAimFire = gated && !!(touch && touch.mode && touch.shoot);
    if (toggleFire && gated && fireTap) latched = !latched;
    const kbShoot = gated && (touchAimFire || (toggleFire ? latched : fireTap || mouse.down || keys.has("Space") || keys.has("KeyJ")));
    const pausePressed = justPressed("pause", !!(pad && pad.start)) || pauseTap || !!(touch && touch.pausePressed);
    const confirmPressed = justPressed("ok", !!(pad && pad.confirm)) || confirmTap;
    const pulsePressed = justPressed("pulse", !!(pad && pad.l2 > 0.12)) || pulseTap;
    fireTap = pauseTap = confirmTap = pulseTap = false;
    const debugOn = !!debugGate();
    const f8 = debugOn && keys.has("F8");
    const shift = keys.has("ShiftLeft") || keys.has("ShiftRight");
    const alt = keys.has("AltLeft") || keys.has("AltRight");
    const debugMegaBoss = justPressed("dbgMega", f8 && shift);
    const debugMegaPrisma = justPressed("dbgPrisma", f8 && alt);
    const ctrl = keys.has("ControlLeft") || keys.has("ControlRight");
    const debugMegaOrbita = justPressed("dbgOrbita", f8 && ctrl);

    return {
      move,
      pad,
      touch,
      mouse,
      kbShoot,
      pausePressed,
      pulsePressed,
      confirmPressed,
      debugMegaBoss,
      debugMegaPrisma,
      debugMegaOrbita,
      anyKey: keys.size > 0 || mouse.down,
    };
  }

  function fireOpen() {
    return fireAllowed;
  }

  function mapClientToCanvas(clientX, clientY) {
    const canvas = boundCanvas;
    if (!canvas) return { x: clientX, y: clientY };
    const r = canvas.getBoundingClientRect();
    const rw = r.width || 1;
    const rh = r.height || 1;
    return {
      x: ((clientX - r.left) / rw) * canvas.width,
      y: ((clientY - r.top) / rh) * canvas.height,
    };
  }

  function clearPointerFire() {
    mouse.down = false;
    fireTap = false;
    pulseTap = false;
    latched = false;
  }

  function setFireAllowed(on) {
    fireAllowed = !!on;
    clearPointerFire();
    if (!fireAllowed) {
      keys.delete("Space");
      keys.delete("KeyJ");
    }
  }

  function attach(canvas) {
    boundCanvas = canvas;
    window.addEventListener("keydown", (e) => {
      if (e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
      if (!e.repeat) {
        if (e.code === "Escape" || e.code === "KeyP") pauseTap = true;
        if (e.code === "Enter" && e.target?.tagName !== "BUTTON") confirmTap = true;
        if (fireAllowed && (e.code === "Space" || e.code === "KeyJ")) fireTap = true;
        if (fireAllowed && e.code === pulseKey) pulseTap = true;
      }
      keys.add(e.code);
      if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) {
        e.preventDefault();
      }
    });
    window.addEventListener("keyup", (e) => keys.delete(e.code));
    window.addEventListener("blur", () => {
      keys.clear();
      clearPointerFire();
      pauseTap = confirmTap = false;
    });
    canvas.addEventListener("mousemove", (e) => {
      const p = mapClientToCanvas(e.clientX, e.clientY);
      mouse.x = p.x;
      mouse.y = p.y;
      mouse.inside = true;
    });
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    canvas.addEventListener("mousedown", (e) => {
      if (e.button === 2 && fireAllowed) pulseTap = true;
      if (e.button !== 0) return;
      if (e.target !== canvas) return;
      if (!fireOpen()) return;
      e.stopPropagation();
      const p = mapClientToCanvas(e.clientX, e.clientY);
      mouse.x = p.x;
      mouse.y = p.y;
      mouse.inside = true;
      mouse.down = fireTap = true;
    });
    canvas.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (e.target !== canvas) return;
      if (!fireOpen()) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
    });
    window.addEventListener("mouseup", () => {
      mouse.down = false;
    });
    window.addEventListener("pointerup", () => {
      if (!fireOpen()) mouse.down = false;
    });
    window.addEventListener("gamepadconnected", (e) => {
      padIndex = e.gamepad.index;
      padName = e.gamepad.id || "Gamepad";
      padMapping = e.gamepad.mapping || "raw";
    });
    window.addEventListener("gamepaddisconnected", () => {
      padIndex = null;
      padName = "";
    });
  }

  function setDebugGate(fn) {
    debugGate = typeof fn === "function" ? fn : () => false;
  }

  return {
    attach,
    snapshot,
    setDebugGate,
    setFireAllowed,
    clearPointerFire,
    triggerPulse() { if (fireAllowed) pulseTap = true; },
    configure(options) {
      toggleFire = options.fireMode === "toggle";
      pulseKey = options.pulseKey;
      latched = false;
    },
    pulseLabel: () => pulseKey === "ShiftLeft" ? "SHIFT" : pulseKey.slice(-1),
    mapClientToCanvas,
    flightHint() {
      if (padName) return "Esquerdo move · Direito mira · R2 atira";
      if (typeof Platform !== "undefined" && Platform.isMobile()) return "Esquerda move · Direita mira e atira";
      return "WASD move · Mouse mira · " + (toggleFire ? "Clique alterna o tiro" : "Clique atira");
    },
    status() {
      const desktop =
        typeof Platform !== "undefined" ? Platform.isDesktop() : document.body && document.body.dataset.platform === "desktop";
      if (!padName && !desktop && typeof TouchControls !== "undefined" && TouchControls.isTouchDevice()) {
        return "Controle: joysticks na tela";
      }
      if (!padName && desktop) return "Controle: teclado + mouse (Esc pausa)";
      if (!padName) return "Controle: não detectado (WASD + mouse)";
      const short = padName.length > 42 ? padName.slice(0, 42) + "…" : padName;
      return `Controle: ${short}`;
    },
  };
})();
