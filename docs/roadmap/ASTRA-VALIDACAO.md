# ASTRA · validação da v86

**17 de dezembro de 2026 · branch `reforma/base` · versão local para teste com jogadores.**

O [ciclo 1](ASTRA-CICLO-1.md) registra o diagnóstico inicial com as linhas originais, o efeito sobre o jogador, as correções da v80 e os primeiros testes de combate e dos megabosses. Este relatório cobre os lotes seguintes. A [página de divulgação](../DIVULGACAO.md) contém o roteiro, as capturas, as animações e o vídeo.

## Mudanças por lote

| Cache local | Resultado | Arquivos principais | Verificação |
| --- | --- | --- | --- |
| v81 | A partida pausa para oferecer três escolhas distintas. Duas trocas por partida, recusa, raridade, sinergias, valores atual e novo. O pulso básico dissipa projéteis inimigos em 120 px e recarrega em 9 s. | `js/game/game-upgrades.js`, `js/game.js`, `js/input.js`, `index.html` | Escolha por teclado e toque, relógio congelado, limite de trocas e reinício sem melhorias. |
| v82 | Movimento reduzido, contraste, escalas de HUD e texto, volumes de efeitos e música, vibração, escolha entre segurar e alternar o tiro, tecla do pulso. | `js/settings.js`, `js/audio.js`, `js/save.js`, `js/input.js`, `css/style.css` | Persistência após recarga, restauração, tecla remapeada e tiro alternado. A sensação do áudio e da vibração requer teste físico. |
| v83 | O atirador de cerco anuncia a trajetória. O invocador traz reforços em ondas específicas. Surtos começam a partir da quinta onda. | `js/entities.js`, `js/game/game-spawn.js`, `js/game.js` | Mira fixa por 800 ms, cancelamento pela destruição e limite do grupo invocado. |
| v84 | Créditos locais, duas pinturas cosméticas, eventos da aba e [formulário](../../feedback.html) com download de TXT. | `js/save.js`, `js/game.js`, `js/game/game-ui.js`, `feedback.html`, `sw.js` | Bônus concedido uma vez, saldo após compra, troca sem nova cobrança, arquivo de resposta conferido no navegador. |
| v85 | Rotação do aparelho conserva a posição relativa no campo. A ajuda reflete a tecla configurada. Geração de pacote público com DEV oculto. | `js/game.js`, `js/help-controls.js`, `scripts/package-web.mjs`, `mobile/scripts/sync-www.ps1` | Giro durante a pausa, retorno à partida e nova pausa. Saída web com 34 arquivos e Capacitor com 38. |
| v86 | Rodízio contínuo entre os três megabosses ativos. Um aviso antigo não encerra o seguinte. Pontuação, onda e tempo inválidos são recusados antes do envio, inclusive na fila. | `js/megaboss/megaboss-survival.js`, `js/game.js`, `js/cloud.js`, `tests/self-check.mjs` | Duas voltas completas, limpeza de aviso no reinício, 10 entradas inválidas e 4 pendências corrompidas rejeitadas sem chamar a RPC. |

### Decisões de jogo

- A Lança combina 100 de vida, 340 px/s e perfuração. O Dardo tem 60 de vida e 442 px/s, com dispersão. O Bastião tem 300 de vida, 272 px/s, alvo maior e salvas duplas. Estes valores são de base. O teste de cadência confirma a diferença de ritmo, sem estabelecer uma nave vencedora.
- As ofertas aparecem nas ondas 2, 5, 9, 13 e seguintes a cada quatro ondas enquanto houver três opções disponíveis. Cada uma das dez melhorias tem dois níveis. As combinações duram até o fim daquela partida. Por exemplo, Onda de choque com Anel do Titan aumenta a zona de defesa e transforma o uso do pulso em contra-ataque. Sobrecarga com Autorreparo troca vida máxima por dano e recupera parte do casco a cada onda.
- A primeira pintura pode ser adquirida com uma única partida que alcance a onda 4. Os custos de 3 e 6 créditos são iniciais e não afetam atributos. O saldo depende do armazenamento local. A Sobrevivência continua infinita e sair pelo menu encerra a tentativa.
- O rodízio anterior substituía Muralha e Olho por Titan e podia repetir o mesmo encontro três vezes. O novo ignora entradas não implementadas. Os dois projetos continuam fora da seleção até validar o equilíbrio dos três atuais com jogadores.

### O que cada inimigo ensina

| Função | Comportamento no campo | Resposta do piloto |
| --- | --- | --- |
| Perseguidor | Encurta a distância em linha direta. A variante de enxame chega mais rápido e cai com pouco dano. | Mover de lado e mirar para trás. |
| Atirador | Mantém distância e dispara em direção à nave enquanto se desloca de lado. | Cruzar a trajetória e antecipar o próximo tiro. |
| Kamikaze | O drone fixa um ponto. Ao chegar, arma a explosão no círculo indicado. | Sair do círculo e evitar contato mesmo durante o aviso. |
| Reparador | Busca um ponto vital ainda ativo para recuperar até 15% da vida máxima da peça. | Interceptar o drone ou destruir a peça antes que ele chegue. |
| Controlador de espaço | A unidade orbital se desloca de lado e abre um leque de três tiros. | Escolher uma brecha ou guardar o pulso para a travessia. |
| Tanque | O bloco encurta a distância e lança dois projéteis grandes em ângulos diferentes. | Abrir espaço, cruzar entre os tiros e flanquear. |
| Invocador | Surge a partir da onda 5 em janelas de quatro ondas. O hexágono avisa antes de chamar até dois caças. | Priorizar o hexágono antes da próxima leva. |
| Cerco | O losango para e fixa uma linha de tiro por 0,8 s. | Esperar a mira travar e sair da linha. |

## Evidências da v86

O pacote `_site` foi servido em HTTP no loopback, em subpasta como no Pages. Chrome 159.0.8154.59 e Edge 159.0.4402.55 rodaram sem interface gráfica, com perfis descartáveis. Os testes bloquearam a comunicação real com o Supabase e simularam indisponibilidade. O laboratório foi habilitado somente no perfil isolado de diagnóstico.

| Ensaio | Observado |
| --- | --- |
| Fluxo público | Splash, menu, opções, ajuda, hangar, movimentação e tiro, escolha, pulso, pausa, retomada, derrota, feedback, placar local e nova partida nos dois navegadores. Sem exceções, erros de console ou HTTP 404 nos fluxos observados. |
| Transições controladas | O teste avança o relógio da primeira onda e injeta um projétil fatal para exercitar a colisão. A tela exibe a causa e a recompensa. A escolha e a pausa congelam o tempo. |
| Tela móvel emulada | Toque no analógico direito, seleção de melhoria, pulso, pausa em 390 × 844, rotação para 844 × 390 com DPR 2, retomada e nova pausa. |
| PWA | Uma navegação no primeiro boot. A primeira recarga sem rede abriu a Sobrevivência a partir do pré-cache de `sw.js?v=86` nos dois navegadores. |
| Simulação em VM | 890 s de jogo a 30 Hz, onda 42, 358.888 pontos, três megabosses vencidos, morte e reinício na onda 1. A simulação usa invulnerabilidade e projéteis de teste com dano elevado nos chefes. Mede estabilidade das transições. A duração típica de uma partida humana permanece desconhecida. |
| Contratos | 85 verificações com `CI=true` em cópia local com configuração pública. Migração v1/v2/v3, identificação, persistência, colisão, proteção, compras, melhorias, recuperação de rede, RPCs simuladas, credenciais conhecidas, ordem e versões de scripts, mutação que deve falhar sem atualização do cache. |
| Pacote | Os 34 arquivos do ZIP foram comparados byte a byte com a pasta testada e com os correspondentes do Capacitor. As quatro entradas adicionais no mobile são os módulos opcionais e seu README. Os modos continuam desligados. |

### Amostra do laboratório

Uma leitura por confronto em 1280 × 720, depois de 1,25 s em FIGHT. O painel mede o intervalo de animação. Os picos são os maiores intervalos observados desde a entrada na luta. A amostra curta não estima o custo de uma arena cheia nem a temperatura de um aparelho.

| Alvo e nave | FPS e média em ambos | Pico Chrome | Pico Edge |
| --- | --- | --- | --- |
| Titan com Lança | 60 FPS · 16,7 ms | 17,0 ms | 17,1 ms |
| Prisma com Dardo | 60 FPS · 16,7 ms | 16,9 ms | 18,2 ms |
| Órbita com Bastião | 60 FPS · 16,7 ms | 17,3 ms | 17,2 ms |

Em um segundo ensaio no Chrome, com tela de 844 × 390 emulada e DPR 2, o teste repôs inimigos e projéteis a cada quadro para manter 20 inimigos e pelo menos 160 tiros, com uma explosão de 48 partículas a cada 150 ms. A nave recebeu proteção para evitar a interrupção por morte. Em 8 segundos foram medidos 480 quadros, média de 60 FPS, percentil 95 de 16,9 ms, máximo de 17,7 ms e pico de 166 projéteis. A medição inclui a carga artificial do teste e usa o hardware do computador.

### Reprodução

Siga o [README](../../README.md) para instalar o Playwright fora do jogo, configurar `NODE_PATH` e executar os testes. Para incluir a simulação longa em PowerShell, rode a partir da raiz.

```powershell
$env:ASTRA_LONG = "1"
node tests/self-check.mjs
Remove-Item Env:ASTRA_LONG
node scripts/package-web.mjs
$env:SMOKE_ROOT = "_site"
$env:SMOKE_BROWSER = "chrome"
$env:SMOKE_ARTIFACTS = ".playwright-mcp/v86"
node tests/browser-smoke.mjs
$env:SMOKE_BROWSER = "msedge"
$env:SMOKE_ARTIFACTS = ".playwright-mcp/v86-edge"
node tests/browser-smoke.mjs
npm.cmd --prefix mobile run sync:www
```

Para reproduzir a carga adicional, defina `$env:SMOKE_STRESS = "1"` antes do teste de navegador. A imagem `mobile-load.png` vai para a pasta indicada por `SMOKE_ARTIFACTS`.

O script de pacote deixa a configuração DEV da raiz intacta. A cópia de saída tem o padrão desativado. A publicação pelo workflow exige o padrão desativado também no código de origem. Os testes de contrato da máquina local aceitam somente a troca documentada de `enabled`. Para homologar o CI, usar uma cópia com o arquivo público. O ZIP é estático, com `index.html` na raiz. O SHA-256 do arquivo local produzido neste teste é `a19ceb0ea42a574222f94a91f349395f5ed9a441199db1603cdeea89277bc146`.

## Serviços e liberação

- O [levantamento do Supabase](../supabase/LEIA-ME.md) foi de leitura. As chaves de save e autenticação e os formatos das RPCs foram mantidos. A suíte local valida o cliente e simula respostas. Faltam a instância de teste com a migration vigente e as variáveis do ambiente local para `tests/e3-integration.mjs`. A prova de rejeição no servidor depende dessa etapa.
- A aba mantém até 64 eventos acessíveis em `GameBridge.k.getEvents()`. Incluem entrada no menu, nave, início e fim da tentativa, morte, melhorias, chefes, laboratório e sessão móvel. Não incluem nome ou credenciais. Não foi instalado serviço de analytics. A sessão e o ranking existentes continuam usando o Supabase quando online.
- O [workflow](../../.github/workflows/pages-stage2.yml) prepara artefatos de falha e condiciona o deploy às verificações. Não foi executado no GitHub. Para voltar a uma revisão conhecida, use uma branch de correção com os arquivos aprovados, nova versão de cache e scripts alterados versionados. Refaça as verificações, publique pelo fluxo da equipe e reabra as abas para ativar a atualização.
- **Próximo lote** — coletar partidas sem orientação, medir tempo até o primeiro acerto, duração e desistência por nave, validar leitura das três lutas, verificar controle físico e Android em carga sustentada. Repetir a validação do ranking em homologação e executar o CI remoto antes de liberar. O teste local não gerou APK nem publicou o site.
