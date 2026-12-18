const Save = (() => {
  const KEY = "space-survivor-save-v3";
  const OLD_KEYS = ["space-survivor-save-v2", "space-survivor-save-v1"];
  const MAX_BOARD = 10;
  const paints = [
    { id: "original", name: "Original", color: "", cost: 0 },
    { id: "aurora", name: "Aurora", color: "#72ffbf", cost: 3 },
    { id: "violeta", name: "Violeta", color: "#bd9bff", cost: 6 },
  ];

  function career(raw) {
    const owned = paints.filter(p => !p.cost || (Array.isArray(raw?.owned) && raw.owned.includes(p.id))).map(p => p.id);
    return {
      credits: Number.isSafeInteger(raw?.credits) ? Math.max(0, raw.credits) : 0,
      bestWave: Number.isSafeInteger(raw?.bestWave) ? Math.max(0, raw.bestWave) : 0,
      owned,
      paint: owned.includes(raw?.paint) ? raw.paint : "original",
    };
  }

  function rewardFlight(wave, megas) {
    const data = load();
    const c = data.career;
    const bonus = c.bestWave < 4 && wave >= 4 ? 2 : 0;
    const earned = Number(wave >= 2) + Number(wave >= 4) + 2 * megas + bonus;
    c.bestWave = Math.max(c.bestWave, wave);
    c.credits += earned;
    write(data);
    return { earned, bonus, credits: c.credits };
  }

  function equipPaint(id) {
    const item = paints.find(p => p.id === id);
    if (!item) return false;
    const data = load();
    const c = data.career;
    if (!c.owned.includes(id)) {
      if (c.credits < item.cost) return false;
      c.credits -= item.cost;
      c.owned.push(id);
    }
    c.paint = id;
    write(data);
    return true;
  }

  function defaultOptions() {
    return {
      volume: 70,
      musicVolume: 50,
      reduceMotion: false,
      contrast: false,
      hudScale: 100,
      textScale: 100,
      fireMode: "hold",
      pulseKey: "KeyQ",
      music: false,
      vibrate: true,
      stickSize: "m",
      touchMode: "fixed",
      showCoop: false,
      layoutCustom: false,
      layout: {
        vital: { x: 2, y: 2 },
        buffs: { x: 2, y: 12 },
        wave: { x: 2, y: 17 },
        objective: { x: 2, y: 25 },
        pad: { x: 2, y: 34 },
        score: { x: 36, y: 2 },
        combo: { x: 58, y: 2 },
        time: { x: 82, y: 2 },
        boss: { x: 34, y: 82 },
        bossMega: { x: 28, y: 68 },
        stickL: { x: 4, y: 70 },
        stickR: { x: 72, y: 70 },
        pause: { x: 38, y: 1 },
        full: { x: 62, y: 1 },
      },
    };
  }

  function spot(raw, fallback) {
    const x = raw && Number(raw.x);
    const y = raw && Number(raw.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return { x: fallback.x, y: fallback.y };
    return {
      x: Math.max(0, Math.min(96, x)),
      y: Math.max(0, Math.min(96, y)),
    };
  }

  function mergeOptions(raw) {
    const base = defaultOptions();
    const src = raw && typeof raw === "object" ? raw : {};
    const layout = {};
    const saved = src.layout && typeof src.layout === "object" ? src.layout : {};
    Object.keys(base.layout).forEach((key) => {
      layout[key] = spot(saved[key], base.layout[key]);
    });
    const volume = Number(src.volume);
    return {
      volume: Number.isFinite(volume) ? Math.max(0, Math.min(100, volume)) : base.volume,
      musicVolume: Number.isFinite(src.musicVolume) ? Math.max(0, Math.min(100, src.musicVolume)) : base.musicVolume,
      reduceMotion: src.reduceMotion === true,
      contrast: src.contrast === true,
      hudScale: [90, 115].includes(src.hudScale) ? src.hudScale : 100,
      textScale: [115, 130].includes(src.textScale) ? src.textScale : 100,
      fireMode: src.fireMode === "toggle" ? "toggle" : "hold",
      pulseKey: ["KeyE", "ShiftLeft"].includes(src.pulseKey) ? src.pulseKey : "KeyQ",
      music: src.music === true,
      vibrate: src.vibrate !== false,
      stickSize: src.stickSize === "p" || src.stickSize === "g" ? src.stickSize : "m",
      touchMode: src.touchMode === "follow" || src.touchMode === "split" ? src.touchMode : "fixed",
      showCoop: src.showCoop === true,
      introSeen: src.introSeen === true,
      layoutCustom: src.layoutCustom === true,
      layout,
    };
  }

  function newPilotId() {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (ch) => {
      const r = (Math.random() * 16) | 0;
      const v = ch === "x" ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function normalizePilotId(value) {
    const s = String(value || "")
      .trim()
      .toLowerCase();
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(s)) return s;
    return "";
  }

  function pilotTag(id) {
    const s = normalizePilotId(id);
    if (!s) return "";
    return s.slice(-4).toUpperCase();
  }

  function packFromRaw(src) {
    return {
      pilotId: normalizePilotId(src.pilotId) || newPilotId(),
      name: typeof src.name === "string" ? src.name.slice(0, 16) : "",
      shipId: src.shipId === "dardo" || src.shipId === "bastiao" ? src.shipId : "lanca",
      story: { nextStage: 1, campaignScore: 0, cleared: 0, ...(src.story || {}) },
      survivalBoard: Array.isArray(src.survivalBoard) ? src.survivalBoard : [],
      storyBoard: Array.isArray(src.storyBoard) ? src.storyBoard : [],
      session: src.session && src.session.v === 2 ? src.session : null,
      options: mergeOptions(src.options),
      career: career(src.career),
    };
  }

  // Se o navegador bloquear o armazenamento, o piloto continua jogando nesta aba.
  let persistent = true;
  let lastRaw = null;

  function parseSave(raw) {
    try {
      const data = JSON.parse(raw);
      return data && typeof data === "object" && !Array.isArray(data) ? data : null;
    } catch {
      return null;
    }
  }

  function load() {
    let data;
    try {
      const raw = persistent ? localStorage.getItem(KEY) : lastRaw;
      data = parseSave(raw);
      if (data) {
        lastRaw = raw;
        const packed = packFromRaw(data);
        if (!normalizePilotId(data.pilotId)) write({ ...data, pilotId: packed.pilotId });
        return packed;
      }
      // Nunca sobrescreve um v3 ilegível. Mantém também os originais v2 e v1.
      if (raw !== null) persistent = false;
      for (const key of OLD_KEYS) {
        data = parseSave(localStorage.getItem(key));
        if (data) break;
      }
    } catch {
      persistent = false;
      data = parseSave(lastRaw);
    }
    const packed = packFromRaw(data || {});
    write(packed);
    return packed;
  }

  function write(data) {
    lastRaw = JSON.stringify(data);
    if (!persistent) return;
    try {
      localStorage.setItem(KEY, lastRaw);
    } catch {
      persistent = false;
    }
  }

  // Mesma regra de private.e3_normalize_name no servidor (E3): NFC, espaços colapsados,
  // aparado, 1..16 caracteres da lista permitida e pelo menos uma letra ou número.
  const NAME_OK = /^[A-Za-z0-9À-ÖØ-öø-ÿ _.-]+$/;
  const NAME_ALNUM = /[A-Za-z0-9À-ÖØ-öø-ÿ]/;

  function utf8Length(s) {
    if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(s).length;
    return unescape(encodeURIComponent(s)).length;
  }

  function tidyName(raw) {
    let v = String(raw == null ? "" : raw);
    if (typeof v.normalize === "function") v = v.normalize("NFC");
    return v.replace(/\s+/g, " ").trim();
  }

  function normalizeName(raw) {
    if (raw == null) return null;
    if (utf8Length(String(raw)) > 256) return null;
    const v = tidyName(raw);
    const len = Array.from(v).length;
    if (len < 1 || len > 16) return null;
    if (!NAME_OK.test(v) || !NAME_ALNUM.test(v)) return null;
    return v;
  }

  function setName(name) {
    const data = load();
    const n = normalizeName(name);
    if (n != null) {
      data.name = n;
      write(data);
      return n;
    }
    if (!tidyName(name)) {
      data.name = "";
      write(data);
      return "";
    }
    return data.name;
  }

  function setShip(id) {
    const data = load();
    data.shipId = id === "dardo" || id === "bastiao" ? id : "lanca";
    write(data);
    return data.shipId;
  }

  function saveStory(story) {
    const data = load();
    data.story = { ...data.story, ...story };
    write(data);
  }

  function saveSession(session) {
    const data = load();
    data.session = session;
    write(data);
  }

  /**
   * Apaga a sessão salva. Com `owner` ("survival", "story"…), só apaga se a sessão for desse modo:
   * um modo nunca apaga a partida salva de outro. Sem `owner`, apaga qualquer uma.
   */
  function clearSession(owner) {
    const data = load();
    if (owner && (!data.session || data.session.mode !== owner)) return false;
    data.session = null;
    write(data);
    return true;
  }

  function hasSession() {
    return !!load().session;
  }

  function pushBoard(kind, entry) {
    const data = load();
    const list = kind === "story" ? data.storyBoard : data.survivalBoard;
    list.push({
      pilotId: normalizePilotId(entry.pilotId) || data.pilotId,
      name: (entry.name || data.name || "ANÔNIMO").slice(0, 16),
      score: entry.score | 0,
      extra: entry.extra || "",
      shipId: entry.shipId || data.shipId || "lanca",
      date: Date.now(),
    });
    list.sort((a, b) => b.score - a.score);
    const trimmed = list.slice(0, MAX_BOARD);
    if (kind === "story") data.storyBoard = trimmed;
    else data.survivalBoard = trimmed;
    write(data);
    return trimmed;
  }

  function setOptions(options) {
    const data = load();
    data.options = mergeOptions({ ...data.options, ...(options || {}) });
    write(data);
    return data.options;
  }

  function getPilotId() {
    return load().pilotId;
  }

  return {
    load,
    paints,
    rewardFlight,
    equipPaint,
    isPersistent: () => persistent,
    getPilotId,
    pilotTag,
    setName,
    normalizeName,
    setShip,
    setOptions,
    defaultOptions,
    saveStory,
    saveSession,
    clearSession,
    hasSession,
    pushBoard,
  };
})();
