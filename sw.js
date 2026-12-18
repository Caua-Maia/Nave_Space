const CACHE = "space-survivor-v90";
const BASE = new URL("./", self.location);
const FILES = [
  "",
  "index.html",
  "feedback.html",
  "css/style.css",
  "js/features.js",
  "js/audio.js",
  "js/input.js",
  "js/platform.js",
  "js/help-controls.js",
  "js/touch.js",
  "js/entities.js",
  "js/save.js",
  "js/dev/dev-lab-defaults.js",
  "js/auth.js",
  "js/cloud.js",
  "js/settings.js",
  "js/dev/dev-access.js",
  "js/megaboss/megaboss-titan.js",
  "js/megaboss/megaboss-survival.js",
  "js/megaboss/megaboss-prisma.js",
  "js/megaboss/megaboss-orbita.js",
  "js/easter-egg-stars.js",
  "js/game/game-bridge.js",
  "js/game/game-ui.js",
  "js/game/game-hud.js",
  "js/game/game-combat.js",
  "js/game/game-collide.js",
  "js/game/game-spawn.js",
  "js/game/game-upgrades.js",
  "js/game.js",
  "js/main.js",
  "manifest.json",
  "icons/icon-192.png",
  "icons/icon-512.png",
];

const ASSETS = new Set(FILES.map((file) => new URL(file, BASE).href));

self.addEventListener("install", (event) => {
  event.waitUntil(
    // Uma falha preserva a versão anterior. Atualizações aguardam o fechamento das abas.
    caches.open(CACHE).then((cache) =>
      cache.addAll(Array.from(ASSETS, (url) => new Request(url, { cache: "reload" })))
    )
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys
        .filter((key) => /^space-survivor-v\d+$/.test(key) && key !== CACHE)
        .map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  // O pré-cache usa caminhos canônicos. Nunca guardar parâmetros de desbloqueio.
  url.search = "";
  if (!ASSETS.has(url.href)) return;
  event.respondWith(
    fetch(event.request, { cache: "no-cache" }).catch(async () => {
      const cache = await caches.open(CACHE);
      return (await cache.match(url.href)) || Response.error();
    })
  );
});
