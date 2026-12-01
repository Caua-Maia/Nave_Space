# Modos desligados (Etapa 2 da reforma)

O jogo publicado tem só o Sobrevivência (mais a Área DEV). Os módulos dos outros modos ficam
aqui, **fora** do `index.html`, do precache do `sw.js` e de `tests/asset-versions.json`:

| Pasta | Modo | Arquivos | Flag em `js/features.js` |
|---|---|---|---|
| `online/` | Online / coop "Dois pilotos" (Supabase Realtime) | `net.js`, `game-link.js` | `online` |
| `story/` | História (8 fases) | `story.js` | `story` |

Os painéis e botões desses modos continuam no `index.html` com `data-feature="online"` ou
`data-feature="story"`. Com a flag desligada, `Features.hideEarly` esconde e `Features.prune`
remove do DOM no boot. O core (`game.js`, `game/*`) guarda toda chamada a `Story`, `Net` e
`GameLink` com `typeof`/`Features.on`.

Para religar um modo:
1. `true` na flag em `js/features.js`.
2. Voltar as tags `<script>` no `index.html` (`story.js` antes dos megabosses; `net.js` depois de
   `cloud.js`; `game-link.js` depois de `game-spawn.js`) e as entradas no `FILES` do `sw.js`.
3. Adicionar os arquivos em `tests/asset-versions.json`, subir `?v=` e o `CACHE`.
