/** Registro compartilhado entre game.js e módulos fatiados (Etapa 2). */
const GameBridge = (() => {
  const api = {};
  return {
    patch(obj) {
      Object.assign(api, obj);
    },
    get k() {
      return api;
    },
  };
})();
