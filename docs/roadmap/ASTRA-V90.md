# Space Survivor · versão local v90

**18 de dezembro de 2026.** A Sobrevivência está pronta para uma rodada de testes com jogadores. A decisão de lançamento público depende principalmente da validação do ranking e do equilíbrio com jogadores reais. GitHub Pages e o servidor existente permanecem como estavam.

## Qual pacote usar

| Objetivo | Pasta e arquivo | Comportamento |
| --- | --- | --- |
| Teste com jogadores | `_preview/` · `ASTRA-web-v90-preview.zip` | Sem credenciais de projeto ou chamadas ao Supabase. Placar e hangar locais. |
| Validação da distribuição | `_site/` · `ASTRA-web-v90.zip` | Mesma configuração de nuvem do projeto. Uma execução conectada pode criar sessão e gravar no serviço atual. |
| Base do aplicativo | `mobile/www/` | Mesmo conteúdo web e quatro arquivos opcionais. O APK ainda precisa de compilação e teste em aparelho. |

Use `node scripts/preview.mjs` na raiz e abra [o jogo local](http://127.0.0.1:8081/). O comando monta a prévia, serve somente os arquivos públicos no loopback e termina com Ctrl+C. Reexecute para incorporar alterações. O placar e as preferências da porta 8080 são independentes dos da 8081.

## O que mudou no jogo

| Sistema | Regra da v90 | Como verificar |
| --- | --- | --- |
| Série | Cada acerto com dano em nave, chefe, drone ou parte vulnerável vale um, inclusive o fatal. Pontuar e destruir rochas não aumentam a série. | Destrua um alvo e solte o botão. O número de acertos sobe no impacto. Tiros bloqueados e acertos durante invulnerabilidade não contam. |
| Multiplicador | Cada nível exige 3 acertos da Lança, 4 do Bastião ou 6 do Dardo. Limite de ×5. Precisão usa 3 acertos e afeta cada quarto disparo. | Com seis acertos, espere ×3 na Lança e ×2 nas outras naves. O aviso central saiu da frente dos chefes. |
| Decaimento | Há 3 s de tolerância mais 2,1 s de barra, com 0,5 s extra na Lança. Depois, um passo a cada 0,84 s ou 1,04 s na Lança. Séries muito altas perdem também uma fração do excedente. | Após 4 s sem acertar, a série permanece. O cronômetro para na pausa, na escolha e nos megachefes. Há proteção de 8 s após o encontro. |
| Pulso | Dano de 4 unidades de projétil, equivalente a 0,25 HP comum. Raio de 120, 165 ou 210 px e recarga de 9, 7 ou 5 s. O anel do Titan continua sendo um efeito adicional. | A borda considera o raio físico do inimigo. O pulso pode destruir uma defesa, mas o núcleo precisa estar vulnerável no início do pulso. |
| Progresso | Ofertas continuam quando só restam uma ou duas melhorias. A troca exige três alternativas novas. Solar é uma pintura liberada ao encerrar a partida com melhor série de pelo menos 20. | Verifique saldo, recorde anterior, abates, chefes, série, melhorias e próximo objetivo na derrota. O reinício zera apenas a partida. |
| Placar | Regras locais de pontuação 2. Resultados antigos continuam no arquivo local do ranking. Envio pendente sobrevive a uma nova abertura sem rede dentro da validade. | O cliente envia `web-e3-score2` ao abrir a partida. O ranking global ainda pode reunir versões diferentes. A separação global requer suporte do servidor. |

Os limiares por nave são escolhas iniciais de equilíbrio. O Dardo tem maior cadência e o Bastião dispara em pares. A diferença entre as naves precisa ser medida em partidas sem assistência.

### Revisão de código

- [GameCombat](../../js/game/game-combat.js) resolve o dano e a morte. [GameCollide](../../js/game/game-collide.js) detecta os contatos e trata o destino das balas. A pontuação deixou de gerar um segundo acerto. A leitura do dano ocorre antes de devolver o projétil ao conjunto reutilizável.
- [Game](../../js/game.js) continua responsável por transições, entrada, arenas, placar e parte da interface. Ainda concentra muitas responsabilidades. Na próxima refatoração, começar pelo estado e fechamento da partida, com testes de pausa, derrota e resposta tardia da nuvem. Depois reduzir os acessos diretos a `GameBridge`. Não há motivo para trocar o motor nesta etapa.
- Quadros lentos avançam em até três passos de no máximo 1/30 s. A recuperação por quadro é limitada a 100 ms. Acima desse atraso ainda pode haver desaceleração. O HUD atualiza uma vez por quadro. As partículas de rajada têm limite de 420, ou 120 com movimento reduzido. O histórico de eventos da aba e o controle de expiração das partidas têm tamanho limitado.
- [Save](../../js/save.js) preserva o histórico, valida o arquivo do hangar e conserva a identidade e os resultados do destino. [Cloud](../../js/cloud.js) mantém até cinco envios pendentes. Só há envio global de uma partida aberta no servidor. O arquivo do hangar é editável. Créditos e pinturas locais não devem representar itens pagos ou prova de classificação.

## Evidências e limites

- A suíte local com `CI=true` e `ASTRA_LONG=1` concluiu 89 verificações. Inclui relógio a 15, 30, 60 e 120 FPS, pontuação na eliminação, imunidade, pulso, fila após duas falhas de rede e importação com armazenamento bloqueado.
- Simulação assistida com semente 9127 a 30 Hz, 890 s, onda 42, 828.846 pontos e os três megachefes vencidos. O teste usa invulnerabilidade e tiros de dano alto nos chefes. Comprova transições, morte e reinício. O resultado não estima a dificuldade para jogadores.
- Chrome com o pacote padrão em `/Nave_Space/` e Supabase simulado offline. Edge com a prévia na raiz `/` e verificação de requisições externas. Ambos completaram combate, tela de melhorias, seis eliminações com um pulso, pausa, derrota, exportação, importação, ranking local e reinício sem erros observados de console ou HTTP 404.
- Toque emulado em 390 × 844 e 844 × 390, DPR 2. Em oito segundos com 20 inimigos e pelo menos 160 projéteis, o intervalo de animação no percentil 95 foi de 5,6 ms nesta máquina. A medição não representa um celular físico nem um teste térmico.
- Os dois navegadores abriram a partida offline após o primeiro carregamento. A troca simulada de v89 para v90 usou o código atual com identificadores antigos para reproduzir o ciclo de instalação, espera e ativação. Preservou a tecla do pulso. Ainda é preciso testar uma instalação real da versão publicada.
- Cada ZIP teve suas 35 entradas comparadas por SHA-256 com a pasta testada, com `index.html` na raiz e separadores de caminho portáteis. Os 35 arquivos da distribuição também conferem com a cópia em `mobile/www`.

| Artefato local | SHA-256 |
| --- | --- |
| `ASTRA-web-v90-preview.zip` | `bc62a2c3c0bbb9141b8c3508f6d33cc9f417e30b63ae7b37f074661a53115ab8` |
| `ASTRA-web-v90.zip` | `76342833e5d89d3242a26716d6334f98fb56c0d5e97ab1b43041e442ea63a4d0` |

### Repetir os testes

Execute no PowerShell a partir da raiz. Para testes de navegador, use a instalação de Playwright Core descrita no [README](../../README.md) e mantenha `NODE_PATH` apontando para ela.

```powershell
$env:CI = "true"
$env:ASTRA_LONG = "1"
node tests/self-check.mjs
node scripts/package-web.mjs
node scripts/package-web.mjs --preview
node scripts/package-web.mjs --mobile
$env:SMOKE_STRESS = "1"
$env:SMOKE_PREVIEW = "0"
$env:SMOKE_BROWSER = "chrome"
$env:SMOKE_BASE = "/Nave_Space/"
$env:SMOKE_ROOT = "_site"
$env:SMOKE_ARTIFACTS = ".playwright-mcp/v90-chrome"
node tests/browser-smoke.mjs
$env:SMOKE_PREVIEW = "1"
$env:SMOKE_BROWSER = "msedge"
$env:SMOKE_BASE = "/"
$env:SMOKE_ROOT = "_preview"
$env:SMOKE_ARTIFACTS = ".playwright-mcp/v90-preview-msedge"
node tests/browser-smoke.mjs
```

## Decisão de produto e saída do GitHub Pages

**Minha recomendação é manter o jogo como uma PWA em domínio próprio.** O desenho do jogo e a simulação já rodam no navegador. Um host de arquivos estáticos com HTTPS, prévias isoladas, controle de cache e retorno rápido à versão anterior atende a esse uso. O repositório pode continuar no GitHub. A mudança de endereço é independente da escolha do banco e da evolução do aplicativo móvel.

1. **Validar a diversão primeiro.** Distribuir a prévia em ambiente de teste separado. Sugestão inicial de cinco pessoas por nave, alternando qual nave experimentam primeiro. Observar a primeira tentativa sem instruir. Perguntar o que fez o combo subir, como o pulso funciona e como abrir o núcleo. Registrar toque, controle e teclado separadamente. Repetir em Android físico com pausa, giro, áudio, vibração e pelo menos uma sessão sustentada.
2. **Medir o que precisa de ajuste.** No fim da partida, o jogador pode baixar `astra-voo.json` e responder ao formulário em “Avaliar a partida”. O relatório inclui nave, tempo até o primeiro acerto em inimigo, tempo até o chefe, duração dos confrontos vencidos, pontuação e abates por minuto, pulsos, série, escolhas, recusas e causa de morte. Os últimos 64 eventos ficam na aba. `partial` indica truncamento. Não há envio automático desses dados. Para tentativas abandonadas, consultar `GameBridge.k.getEvents()` na sessão de teste. Comparar medianas por nave, frequência de nova tentativa e pontos de abandono. Rever naves ou melhorias que concentrem vitórias ou recusas.
3. **Validar a classificação.** Aplicar a migração vigente fornecida pela equipe de banco em um Supabase local descartável. Com Docker e as três variáveis indicadas em [e3-integration.mjs](../../tests/e3-integration.mjs), executar `node tests/e3-integration.mjs`. Há um cenário da onda 42 para detectar incompatibilidades. Conferir também pontuações humanas, duplicidade, expiração e isolamento entre contas. Definir uma temporada no servidor antes de divulgar um ranking competitivo. O identificador de versão informado pelo cliente, sozinho, não verifica a partida. Não reutilizar os SQL históricos.
4. **Proteger a continuidade.** Antes de redirecionar o Pages, disponibilizar nele uma versão compatível com a exportação. Manter o endereço antigo acessível durante a transição. No menu principal, usar **Configurações → Transferir hangar e configurações → Baixar cópia**. No novo endereço, usar **Ler cópia**, conferir a prévia e só então confirmar. O arquivo transfere nave, opções, créditos, pinturas, melhor onda e série. O registro local anterior, o nome, a sessão anônima, envios pendentes e a identidade global permanecem na origem. Para manter a mesma conta entre domínios, implementar e testar vínculo e recuperação de conta antes da troca definitiva.
5. **Ensaiar publicação e retorno.** Usar uma origem de homologação e uma de produção. Servir o conteúdo da pasta escolhida com MIME correto e revalidação do HTML, de `sw.js` e dos caminhos canônicos de pré-cache. Evitar redirecionar scripts ausentes para HTML. Testar em navegador limpo, PWA instalada, aba aberta durante a troca e modo avião. Guardar o último pacote aprovado. Para voltar, gerar uma versão com o código anterior, número de cache novo e leitura compatível dos saves. Testar novamente a ativação após fechar as abas.
6. **Abrir por etapas.** Antes da divulgação, revisar o texto de privacidade, a exibição de nomes públicos, o canal de suporte e a recuperação de conta. Acompanhar falhas de inicialização, de salvamento e de envio por versão. Manter História e cooperativo desligados até a Sobrevivência passar nesses testes.

Nesta entrega, os testes remotos de CI, a migração real do banco, a publicação, a troca de domínio e a validação com pessoas e aparelhos físicos permanecem pendentes.
