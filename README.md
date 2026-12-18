# Dual-Stick Space Survivor

Shooter espacial twin-stick com evolução roguelite. O modo Sobrevivência roda em Canvas 2D no Chrome e no Edge, com teclado e mouse, controle ou toque.

[Versão local v90 e plano de lançamento](docs/roadmap/ASTRA-V90.md) · [Guia de teste e divulgação](docs/DIVULGACAO.md) · [Validação da v86](docs/roadmap/ASTRA-VALIDACAO.md) · [Vídeo de combate](docs/media/combate.webm)

## Jogar online (desktop)

O endereço configurado para o GitHub Pages é o seguinte. A versão local pode estar à frente da publicada.

**https://caua-maia.github.io/Nave_Space/**

Passo a passo completo: [docs/guias/JOGAR-E-APK.md](docs/guias/JOGAR-E-APK.md) (seção GitHub Pages).

Mapa da pasta `docs/`: [docs/README.md](docs/README.md).

Remediação em etapas (arquitetura, ranking, testes): [docs/roadmap/REMEDIACAO.md](docs/roadmap/REMEDIACAO.md). Contratos locais: `node tests/self-check.mjs`.

## Como jogar (local)

Para testar sem conta ou comunicação com a nuvem, execute `node scripts/preview.mjs` na raiz do projeto com Node 22 ou superior. Abra [a prévia local](http://127.0.0.1:8081/) e use Ctrl+C para encerrar o servidor. O comando recria `_preview` com o laboratório oculto.

1. Para testar o pacote com a configuração de nuvem atual, sirva por HTTP a partir da raiz do projeto.

```powershell
node scripts/package-web.mjs
python -m http.server 8080 --bind 127.0.0.1 --directory _site
```

2. Abra `http://127.0.0.1:8080`
3. Entre, escolha Sobrevivência e selecione uma nave. Para usar um controle, conecte-o por USB ou Bluetooth e aperte um botão.

Também é possível abrir `index.html` diretamente para um teste rápido. O service worker requer localhost ou HTTPS. Para usar sua configuração DEV, sirva a raiz do projeto no loopback sem o argumento `--directory _site`.

### DualShock 4

| Controle | Ação |
| --- | --- |
| Analógico esquerdo | Move a nave 360° |
| Analógico direito | Mira |
| R2 (ou empurrar o direito) | Atira |
| L2 | Limpa tiros e causa dano em área |
| Options | Pausa |
| X | Iniciar / reiniciar |

### Teclado

WASD ou setas movem, o mouse mira, clique ou Espaço atira e Esc pausa. Q ou clique direito ativa o pulso. Você pode trocar Q por E ou Shift esquerdo em Configurações. Na primeira partida, mire na rocha pequena à direita e colete o R para acelerar os tiros.

### Celular

O analógico esquerdo move e o direito mira e atira. Toque em Pulso para dissipar tiros e ferir inimigos próximos. O menu de opções permite mudar a posição dos controles, ajustar o HUD e reduzir o movimento.

### Combo e pulso

O painel mostra os acertos que causaram dano e o multiplicador de pontos separadamente. A Lança sobe um nível a cada 3 acertos, o Bastião a cada 4 e o Dardo a cada 6. O multiplicador vai até ×5. A barra indica quanto falta para começar a perder a série. Um novo acerto enche a barra. Rochas e defesas imunes ficam fora da série.

O pulso básico tem raio de 120 px do jogo e recarga de 9 segundos. Ele dissipa disparos hostis e atinge cada alvo uma vez, inclusive partes vulneráveis dos megachefes. Eliminações por pulso valem pontos.

### Melhorias e pinturas

Na onda 2, na 5 e depois a cada quatro ondas, a partida pausa para você escolher entre até três melhorias disponíveis. Use 1, 2 ou 3, clique ou toque. R troca as opções até duas vezes por partida. Você também pode recusar. Ao reiniciar, a nave volta ao equipamento inicial.

O resultado da Sobrevivência paga 1 crédito por alcançar a onda 2, mais 1 pela onda 4 e 2 por megaboss derrotado. A primeira chegada à onda 4 dá mais 2. Sair pelo menu abandona a partida. No hangar, Aurora custa 3 e Violeta custa 6. Uma série de 20 acertos libera Solar ao terminar a partida. As pinturas ficam neste navegador e só mudam a aparência.

Em **Configurações → Transferir hangar e configurações**, baixe uma cópia para levar pinturas, nave, créditos e opções a outro navegador. A restauração substitui os itens locais após a confirmação. Nome, sessão, recorde e ranking não entram no arquivo.

## Testes locais

Com Node 22+ e Chrome instalado, execute a partir da raiz no PowerShell. O Playwright fica fora dos arquivos do jogo. Os testes de navegador usam perfis descartáveis e simulam o Supabase offline.

```powershell
node tests/self-check.mjs
node scripts/package-web.mjs
$pw = Join-Path $env:TEMP "astra-browser"
npm install --prefix $pw --no-save --no-package-lock --ignore-scripts playwright-core@1.62.1
$env:NODE_PATH = Join-Path $pw "node_modules"
$env:SMOKE_ARTIFACTS = ".playwright-mcp/smoke"
$env:SMOKE_ROOT = "_site"
node tests/browser-smoke.mjs
$env:SMOKE_BROWSER = "msedge"
node tests/browser-smoke.mjs
```

O [relatório de combate](docs/roadmap/ASTRA-CICLO-1.md) descreve a primeira rodada. A [validação da v86](docs/roadmap/ASTRA-VALIDACAO.md) inclui os testes opcionais de 890 segundos simulados e de carga móvel. Para reverter uma publicação, use o workflow Pages sobre uma branch de correção baseada na última revisão aprovada, com nova versão de cache. Valide o smoke antes de liberar e reabra todas as abas para ativar a atualização.

## O que já está no jogo

- Movimento livre + wrap de tela (sai de um lado, entra no outro)
- Meteoros que se partem em pedaços menores
- Perseguidores e atiradores já na primeira onda, além de invocadores, unidades de cerco e drones
- Combo / multiplicador de pontuação
- Vida, i-frames, game over, save e ranking (`localStorage` + Supabase)
- Identidade local por `pilotId`. O ranking global usa a sessão anônima e identifica nomes iguais com uma etiqueta
- Tiro rápido (R), escudo (E), rajada (T) e cura (+)
- Dez melhorias combináveis e três megabosses em rotação
- Partículas, shake, rumble (se o Chrome permitir)
- Sons procedurais (Web Audio)

## Antes do lançamento

Ainda faltam partidas com jogadores, controle e aparelho Android físicos, validação do ranking em homologação e uma execução remota do workflow. História e Dois Pilotos continuam desligados. Para preparar os arquivos do Capacitor, rode `npm.cmd --prefix mobile run sync:www`. Essa etapa gera `mobile/www` e não produz o APK.

### Ranking e nuvem

- Local: `space-survivor-save-v3` · Global: Supabase (`js/cloud.js`)
- Ranking global por sessão anônima + RPCs (`start_run`/`submit_score`/`get_leaderboard`): ver [docs/supabase/LEIA-ME.md](docs/supabase/LEIA-ME.md). Os SQL antigos estão em `docs/supabase/_obsoleto/` (não rodar)
- O [histórico de pilotId](docs/guias/PILOT-ID-ETAPAS.md) cobre a identidade local. Para as regras atuais da nuvem, siga o contrato acima.
