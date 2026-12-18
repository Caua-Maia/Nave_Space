# Plano de remediação (pós-avaliação crítica)

Plano histórico atualizado após o ciclo ASTRA. Veja [os testes e as pendências da v86](ASTRA-VALIDACAO.md).

| Etapa | Foco | Status |
| --- | --- | --- |
| **1** | Fundação: boot, docs, SW, testes smoke, superfície global | **Concluída** |
| **2** | Fatiar `game.js` (colisão → spawn → UI → rede) | **Concluída (v1)** |
| **3** | Contratos e CI | Suíte local ampliada. Execução remota pendente |
| **4** | Ranking por sessão e RPCs | Falta validação em homologação |
| **5** | Apresentação e áudio | Primeira revisão em teste |
| **6** | Capacitor e Android | Sincronização local testada. Aparelho físico pendente |

---

## Etapa 1 — Fundação

- [x] `js/dev/dev-lab-defaults.js` commitado (`enabled: false`) — sem 404 no Pages
- [x] `docs/guias/RANKING-MANUAL.md` alinhado ao save **v3**
- [x] Service worker: lista `dev-lab-defaults.js`, bump de cache
- [x] `tests/self-check.mjs` (Node) — contratos das RPCs e revisão de cache
- [x] CI Pages roda self-check antes do deploy
- [x] Remover `window.Game` (só `SpaceSurvivor.start`)
- [x] `_obsoleto/FASE1-seguranca.md`: texto coerente com boot atual

**Teste:** `node tests/self-check.mjs` → saída `ok`; abrir jogo local sem erros 404 no dev.

---

## Etapa 2 — Fatiar `game.js` (v1 feita)

Scripts de `js/game/` antes de `game.js` no boot público seguem a ordem `game-bridge.js` → `game-ui` → `game-hud` → `game-collide` → `game-spawn` → `game-upgrades`.

- [x] UI/menus/ranking DOM → `game-ui.js` (+ `collectElements`)
- [x] HUD em partida → `game-hud.js`
- [x] Colisão → `game-collide.js` via `GameBridge`
- [x] Spawn/ondas/campanha tick → `game-spawn.js`
- [x] Coop / link → `js/modes/online/game-link.js` (desativado)

`game.js` mantém loop, draw, megaboss, save de sessão, bind de eventos; delega com thin wrappers.

O smoke atual cobre Sobrevivência e o laboratório. Só avaliar novas extrações quando houver uma responsabilidade bem delimitada.

---

## Etapa 3 — Contratos e CI

- [x] Verificação dos campos do resultado e da fila de reenvio em `js/cloud.js`
- [x] Testes de migração de saves v1, v2 e v3
- [x] Workflow exige self-check e smoke antes da publicação
- [ ] Rodar o workflow remoto com o padrão público de DEV

---

## Etapa 4 — Ranking

Seguir o [contrato Supabase atual](../supabase/LEIA-ME.md). Validar em homologação identidade, expiração, duplicidade, limites de onda e pontuação. O material obsoleto é apenas histórico.

---

## Etapa 5 — Polish

Rever legibilidade dos ataques, mixagem e resposta dos controles com jogadores.

---

## Etapa 6 — Mobile

- Script único de sync `mobile` ↔ raiz documentado no README
- Checklist FPS pós-pooling (FASE 4) em dispositivo real
