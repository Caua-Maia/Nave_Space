/**
 * Área DEV — visível só após desbloqueio local (não é login de servidor).
 * 1) js/dev/dev-lab-defaults.js (enabled false no git) ou override local gitignored
 * 2) ?dev_unlock=frase (grava flag no navegador) se a frase bater no local ou no hash abaixo
 */
const DevAccess = (() => {
  const STORAGE = "space-survivor-dev-unlock-v1";
  /** SHA-256 hex da frase (minúscula). Gere no console: DevAccess.hashPhrase("sua-frase").then(console.log) */
  const DEV_UNLOCK_HASH = "";

  function hexFromBuffer(buf) {
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }

  function hashPhrase(phrase) {
    const p = String(phrase || "").trim().toLowerCase();
    if (!p) return Promise.resolve("");
    const payload = "dev-lab|" + p;
    if (typeof crypto !== "undefined" && crypto.subtle && typeof TextEncoder !== "undefined") {
      const data = new TextEncoder().encode(payload);
      return crypto.subtle.digest("SHA-256", data).then(hexFromBuffer).catch(() => "");
    }
    return Promise.resolve("");
  }

  function cfg() {
    const c = window.__DEV_LAB__;
    return c && typeof c === "object" ? c : null;
  }

  function machineEnabled() {
    const c = cfg();
    return !!(c && c.enabled === true);
  }

  function localFlag() {
    try {
      return localStorage.getItem(STORAGE) === "1";
    } catch (err) {
      return false;
    }
  }

  function setFlag() {
    try {
      localStorage.setItem(STORAGE, "1");
    } catch (err) {}
  }

  function lock() {
    try {
      localStorage.removeItem(STORAGE);
    } catch (err) {}
  }

  function isUnlocked() {
    return machineEnabled() || localFlag();
  }

  function expectedPhrase() {
    const c = cfg();
    if (c && typeof c.phrase === "string" && c.phrase.length >= 8) return c.phrase;
    return "";
  }

  function consumeUrlUnlock() {
    const params = new URLSearchParams(location.search);
    const q = params.get("dev_unlock");
    if (!q) return Promise.resolve(false);
    const exp = expectedPhrase();
    if (exp && q === exp) {
      setFlag();
      params.delete("dev_unlock");
      const rest = params.toString();
      history.replaceState(null, "", location.pathname + (rest ? "?" + rest : "") + location.hash);
      return Promise.resolve(true);
    }
    if (!DEV_UNLOCK_HASH) return Promise.resolve(false);
    return hashPhrase(q).then((h) => {
      if (h !== DEV_UNLOCK_HASH) return false;
      setFlag();
      params.delete("dev_unlock");
      const rest = params.toString();
      history.replaceState(null, "", location.pathname + (rest ? "?" + rest : "") + location.hash);
      return true;
    });
  }

  return { isUnlocked, consumeUrlUnlock, lock, hashPhrase, machineEnabled };
})();
