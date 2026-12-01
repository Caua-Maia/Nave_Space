/**
 * Flags dos modos de jogo. Carregado no <head>, antes de qualquer outro script.
 * story  = modo História (fases, briefing, CONTINUAR, ranking da história)
 * online = modo online / coop "Dois pilotos" (sala, lobby, Supabase Realtime)
 * Com a flag desligada, todo elemento com data-feature="<flag>" fica escondido desde o
 * primeiro paint e é removido do DOM no boot (Features.prune), então não sobra caminho
 * para o modo. Para religar: true aqui e as tags <script> dos módulos em js/modes/.
 */
// Congelado e não reatribuível: o console não religa os modos (window.__FEATURES__ = … / .story = true / defineProperty / delete).
Object.defineProperty(window, "__FEATURES__", {
  value: Object.freeze({ story: false, online: false }),
  writable: false,
  configurable: false,
  enumerable: true,
});

const Features = (() => {
  function on(k) {
    return !!(window.__FEATURES__ && window.__FEATURES__[k]);
  }

  function offList() {
    const flags = window.__FEATURES__ || {};
    return Object.keys(flags).filter((k) => !flags[k]);
  }

  function selector() {
    return offList()
      .map((k) => '[data-feature="' + k + '"]')
      .join(",");
  }

  /** Esconde já no primeiro paint (antes do boot) o que pertence a modos desligados. */
  function hideEarly(doc) {
    const sel = selector();
    if (!sel || !doc || !doc.head || typeof doc.createElement !== "function") return;
    const style = doc.createElement("style");
    style.setAttribute("data-features", "off");
    style.textContent = sel + "{display:none!important}";
    doc.head.appendChild(style);
  }

  /** Remove do DOM o que pertence a modos desligados. Devolve quantos nós saíram. */
  function prune(root) {
    const sel = selector();
    if (!sel || !root || typeof root.querySelectorAll !== "function") return 0;
    const nodes = Array.from(root.querySelectorAll(sel));
    nodes.forEach((n) => n.remove());
    return nodes.length;
  }

  return Object.freeze({ on, offList, hideEarly, prune });
})();

if (typeof document !== "undefined") Features.hideEarly(document);
