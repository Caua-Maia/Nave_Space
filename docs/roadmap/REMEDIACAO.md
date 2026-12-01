# Plano de remediação (pós-avaliação crítica)

Ordem pensada para **menor risco primeiro**. Cada etapa fecha checklist antes da próxima.

| Etapa | Foco | Status |
| --- | --- | --- |
| **1** | Fundação: boot, docs, SW, testes smoke, superfície global | **Concluída** |
| **2** | Fatiar `game.js` (colisão → spawn → UI → rede) | **Concluída (v1)** |
| **3** | Contratos: expandir `tests/self-check.mjs` + CI | Pendente |
| **4** | Ranking: expectativa + Edge Function (opcional sério) | Pendente |
| **5** | Polish audiovisual (fora do código core) | Pendente |
| **6** | Mobile: sync Capacitor + smoke Android documentado | Pendente |

---

## Etapa 1 — Fundação

- [x] `js/dev/dev-lab-defaults.js` commitado (`enabled: false`) — sem 404 no Pages
- [x] `docs/guias/RANKING-MANUAL.md` alinhado ao save **v3**
- [x] Service worker: lista `dev-lab-defaults.js`, bump de cache
- [x] `tests/self-check.mjs` (Node) — hash de integridade + caps de score
- [x] CI Pages roda self-check antes do deploy
- [x] Remover `window.Game` (só `SpaceSurvivor.start`)
- [x] `_obsoleto/FASE1-seguranca.md`: texto coerente com boot atual

**Teste:** `node tests/self-check.mjs` → saída `ok`; abrir jogo local sem erros 404 no dev.

---

## Etapa 2 — Fatiar `game.js` (v1 feita)

Scripts **antes** de `game.js`: `game-bridge.js` → `game-ui` → `game-hud` → `game-collide` → `game-spawn` → `game-link`.

- [x] UI/menus/ranking DOM → `game-ui.js` (+ `collectElements`)
- [x] HUD em partida → `game-hud.js`
- [x] Colisão → `game-collide.js` via `GameBridge`
- [x] Spawn/ondas/campanha tick → `game-spawn.js`
- [x] Coop / link → `game-link.js`

`game.js` mantém loop, draw, megaboss, save de sessão, bind de eventos; delega com thin wrappers.

**Próximo corte (v2):** `game-draw.js`, `game-mega.js`, `game-session.js` para chegar &lt; 1800 linhas.

**Smoke:** história fase 1, survival 2 min, game over, link (se servidor ok).

---

## Etapa 3 — Contratos e CI

- [ ] Extrair `validateScorePush` para função pura testável (ou `js/cloud-validate.js`)
- [ ] Testes de migração save v2→v3 (fixture JSON em `tests/fixtures/`)
- [ ] Falha de CI se self-check quebrar

---

## Etapa 4 — Ranking

**Casual (atual):** manter hash + trigger; documentar que ranking é “honra entre amigos”.

**Competitivo (opcional):**

1. Deploy `docs/supabase/_obsoleto/edge-function-score-integrity.ts`
2. RLS: insert em `scores` só via function
3. Salt só no servidor

Ver [_obsoleto/FASE1-seguranca.md](_obsoleto/FASE1-seguranca.md) limitações.

---

## Etapa 5 — Polish

Sprites/SFX/música — não bloqueia etapas 2–4.

---

## Etapa 6 — Mobile

- Script único de sync `mobile` ↔ raiz documentado no README
- Checklist FPS pós-pooling (FASE 4) em dispositivo real
