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

## Diagnóstico durante a luta

O painel aparece só em combates iniciados na área DEV. Exibe FPS e intervalo médio entre quadros por amostra de meio segundo. O máximo usa o intervalo real entre quadros da partida, antes do limite da simulação, sem incluir a pausa.

- Ent soma nave, rochas, inimigos, drones, chefes e itens. Balas inclui corações e Part mostra partículas ativas.
- Colisões/quadro é a média de contatos detectados em GameCollide, inclusive bloqueios e coletas. Raios contínuos e testes de distância sem contato ficam de fora.
- Livres mostra as reservas dos pools de inimigos (I), balas (B) e partículas (P).

O painel zera no retry e desaparece na saída. O teste local aceita o ajuste exato de `enabled` da opção A. O CI e a publicação exigem o padrão desligado.

## Referência

Confira o [relatório do ciclo 1](../roadmap/ASTRA-CICLO-1.md).
