# Área DEV (só desenvolvedor)

Jogo HTML5 não tem login: o menu **ÁREA DEV** fica oculto para jogadores normais e só aparece depois do desbloqueio no **seu** navegador.

## Padrão (git / GitHub Pages)

`js/dev/dev-lab-defaults.js` define `window.__DEV_LAB__ = { enabled: false }`. Ninguém vê a ÁREA DEV sem mudar isso ou usar a frase na URL.

## No seu PC (recomendado)

**Opção A** — edite só localmente `js/dev/dev-lab-defaults.js` e mude para `enabled: true` (não commite se for só seu PC).

**Opção B** — copie `js/dev/dev-secret.local.example.js` → `js/dev/dev-secret.local.js`, `enabled: true`, e inclua um `<script>` extra **depois** de `dev-lab-defaults.js` no seu `index.html` local (o arquivo continua no `.gitignore`).

Recarregue o jogo: o botão **ÁREA DEV** aparece no menu.

## Celular ou outro aparelho

Defina `phrase` no example ou só o hash em `js/dev/dev-access.js` (`DEV_UNLOCK_HASH`), gerado uma vez no console:

```js
DevAccess.hashPhrase("sua-frase").then(console.log)
```

No aparelho, abra uma vez:

`https://…/index.html?dev_unlock=sua-frase-secreta-longa`

A flag grava no `localStorage` daquele navegador.

## Referência

Plano geral: [roadmap/REMEDIACAO.md](../roadmap/REMEDIACAO.md).
