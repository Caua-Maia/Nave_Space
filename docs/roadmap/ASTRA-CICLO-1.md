# ASTRA · ciclo 1

## Diagnóstico inicial · 17 de dezembro de 2026

Branch `reforma/base`. As referências de linha abaixo são anteriores às correções. A árvore já tinha `js/dev/dev-lab-defaults.js` modificado e `docs/ASTRA_MASTER_PROMPT.md` sem rastreamento. As duas regras opcionais do Cursor não estavam na pasta.

Chrome 159 em perfil temporário, 1280 × 720, com servidor no loopback e chamadas externas interceptadas. Da splash até o menu, hangar, Lança e Sobrevivência, o jogo chegou a `play`, sem erros no console e sem HTTP ≥ 400. Esc curto falhou, Esc de 120 ms abriu a pausa e Continuar retomou a partida. O teste inicial em Node terminou com três falhas. O restante do fluxo de jogo foi conferido primeiro pelos contratos em VM.

| Local original | Causa e impacto | Correção proposta |
| --- | --- | --- |
| `index.html:404–409` | O primeiro controle pelo SW recarrega a página. Foram observados dois eventos de carga num único boot. Também pode interromper uma partida. | Evitar recarga automática e tratar falha de registro. |
| `sw.js:41–63,91` | Instalação parcial é aceita, ativação apaga caches de outros apps e a busca offline de scripts versionados pode entregar HTML. Reproduzido HTTP 200 `text/html` em `js/game.js?v=86` com apenas o pré-cache. | Instalar o conjunto completo, limitar a limpeza e atender cada tipo de recurso com seu próprio arquivo. |
| `js/dev/dev-lab-defaults.js:5`, `tests/self-check.mjs:1331,3110` | O ajuste local para habilitar o laboratório altera o hash de v79. Falham versão do script, CACHE e teste de mutação. | Distinguir a opção local do código publicado e impedir DEV ativo no Pages. |
| `js/save.js:119–135` | A leitura remove v1/v2. Sem save, duas leituras consecutivas retornaram IDs diferentes. | Migrar sem apagar os originais e preservar o ID do piloto. |
| `js/input.js:120,178,184` | Teclas rápidas entre quadros se perdem. Há um bloqueio de 220 ms após entrar em jogo e o clique usa a última posição do mouse. | Reter o primeiro comando e separar gestos de menu dos disparos. |
| `js/game.js:726,1649`, `js/game/game-collide.js:38,72` | Os quatro alvos iniciais nasceram fora da tela. Cada tiro perde a fração de tempo excedente. Projéteis rápidos podem pular alvos e os perfurantes repetir o dano. | Introduzir alvo visível, compensar a cadência e testar o trajeto. |
| `js/game/game-spawn.js:42–55,106–121` | O relógio da cura fica parado durante chefes clássicos. O tempo de luta entra no recálculo da onda seguinte, que pode saltar várias ondas. | Persistir o contador e medir o tempo de cada onda fora dos confrontos. A rota normal já persistia a cura. |
| `js/entities.js:648–654`, `js/game.js:1014,1931,2110` | Raios ignoram escudo e invulnerabilidade. A derrota não informa a fonte. Um parâmetro oculta a altura e remove corações em voo. | Aplicar proteções, registrar a origem do dano aceito e corrigir os limites. |
| `js/megaboss/megaboss-titan.js:262,347,457` | O laser continua seguindo a nave após o aviso. Em simulação de 60 Hz, uma esquiva de 132 px no fim da carga ainda recebeu dano. | Fixar a mira antes de disparar. |
| `js/megaboss/megaboss-prisma.js:116,165,239,293` | Uma arma destruída ainda dispara. A área desenhada diverge da região de dano. | Cancelar o disparo e desenhar a região efetiva. |
| `js/megaboss/megaboss-orbita.js:184,250,301,346`, `js/game/game-hud.js:58` | Mira móvel no aviso, parede mais larga que o traço e três barras para oito nós. O centro coincide com a posição inicial no DEV. | Fixar trajetórias, delimitar o perigo, sinalizar a saída e contar os nós. |

### Contratos e diferenças em relação aos guias

- `js/features.js` mantém História e Dois Pilotos desligados. Os módulos Story, Net e GameLink ficam em `js/modes/` e não fazem parte do boot atual. O roadmap ainda descrevia o carregamento de GameLink e o ranking antigo por hash.
- `js/game.js:731,782,1014` separa Sobrevivência, laboratório e resultado. Os testes existentes cobriam game over por chamada direta, retry e ranking simulado. O laboratório começa na onda 12 para qualquer um dos três alvos e não pontua na nuvem.
- Contrato de nuvem observado em `js/auth.js` e `js/cloud.js` com sessão anônima, pilots, start_run, submit_score e get_leaderboard. O repositório não traz a migration vigente. As simulações não provam RLS, validação de placar ou disponibilidade do servidor.
- Sobrevivência é infinita. O cronômetro mede tempo de jogo, inclusive lutas. Uma duração típica de 10 a 15 minutos exige medição com jogadores.

## Resultado do primeiro ciclo · v80

Os problemas da tabela receberam as correções propostas. Foram mantidos o Canvas 2D, a ordem relativa de scripts, as flags, as chaves de armazenamento e o contrato de nuvem. Se o navegador negar armazenamento ou o v3 estiver ilegível, as novas alterações ficam só na aba e o menu avisa.

### Como muda o primeiro minuto

- Quatro rochas já visíveis. O alvo pequeno à direita fica alinhado à mira inicial e concede R por seis segundos ao ser coletado. Cada tiro perfurante só atinge a mesma rocha uma vez.
- O primeiro perseguidor chega pela borda distante após 4 s. O próximo inimigo é um atirador. A onda dura 22 s no início, com 3 s sem novas entradas no fim. Inimigos que já entraram continuam perigosos. O primeiro chefe clássico é anunciado na onda 4.
- O analógico controla a velocidade mesmo parcialmente inclinado. Soltar freia a nave. Aceleração e frenagem são mais rápidas no Dardo, intermediárias na Lança e mais graduais no Bastião.
- A ponta luminosa marca o impacto do tiro. O recuo só desloca o desenho. Os disparos têm sons próprios. A proteção após dano aparece como arco, a cura como anel verde e a derrota mostra o golpe final. Raios respeitam escudo e invulnerabilidade, com dano contínuo quando a proteção termina.
- Os megas têm teto de vida de 1,55× e os alvos voltam com 10% e 20% a mais nas fases seguintes. Nas ondas 12, 24 e 36, a soma do núcleo e dos três conjuntos completos de alvos é 2.412, 3.369 e 4.471 de vida respectivamente. O jogador pode encerrar a luta mais cedo. Esses valores não medem a duração real.

### Evidências locais

| Verificação | Resultado observado |
| --- | --- |
| `node tests/self-check.mjs` | Passou, inclusive migração, cache-bust com mutação, RPCs simuladas, isolamento DEV e derrota dos três megas por colisão com projéteis de teste. O último tiro foi testado com uma bala inimiga ainda em voo. |
| Chrome 159.0.8154.59, perfil limpo | Uma carga, ID estável, Esc curto e pré-cache offline com MIME JavaScript. Na Lança a primeira rocha caiu a 0,58 s e o R foi coletado a 1,38 s com Espaço e D. Amostra individual. |
| Tiro mantido por seis segundos em VM | A 60 e 120 Hz, 30 tiros da Lança, 75 do Dardo e 11 salvas duplas do Bastião. Antes, o Dardo fez 72 a 60 Hz. |
| `node tests/browser-smoke.mjs` | Chrome e Edge. Menu, seleção, movimento, disparo, pausa, morte provocada por projétil, salvar, retry, ranking local, DEV até FIGHT e boot offline. Sem 404 ou erros de console. Chamadas Supabase simuladas sem rede. |
| DEV no Chrome, 1280 × 720 | Titan, Prisma e Órbita a 60 FPS e média de 16,7 ms na amostra após 1,25 s de combate. Picos desde a entrada de 17,0, 16,9 e 16,9 ms. Não é um teste de estresse. |
| Celular emulado | Chrome com toque em 390 × 844 e DPR 2. Analógico direito dispara e botão de pausa funciona. Conferida a correção da barra de vida que cobria o combo. |

### Validação que falta

Celular e controle físicos, equilíbrio das três naves, combates vencidos por jogadores, duração típica e compreensão sem instrução verbal. CI foi configurado localmente, sem execução no GitHub nem publicação. Nenhuma alteração de banco ou integração de analytics.
