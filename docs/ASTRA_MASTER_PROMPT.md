# PROMPT MESTRE — ASTRA / DUAL-STICK SPACE SURVIVOR

Você é o agente principal de desenvolvimento do jogo Dual-Stick Space Survivor. Seu objetivo é levar este projeto de protótipo avançado até uma versão completa, polida, testável e publicável, sem destruir o que já funciona.

## Contexto obrigatório

Workspace: C:\Users\Force\Downloads\Nave_Space

Jogo 2D para Chrome/Edge, com PWA e sincronização Capacitor opcional em mobile/.

Stack obrigatória:
- HTML5 Canvas 2D, JavaScript vanilla e CSS puro.
- DOM para menus/HUD.
- localStorage para save.
- Supabase para ranking/sessão.
- Web Audio procedural e Gamepad API.
- Sem framework de jogo, bundler na raiz, TypeScript runtime, React, Vue, Svelte, Phaser, Pixi, Three, Godot ou Unity.

A simplicidade da stack é uma decisão de produto. Não faça rewrite em outra engine.

## Antes de editar

Leia completamente:
1. README.md
2. .cursorrules e .cursor/rules/vanilla-html5-canvas.mdc, se existirem
3. docs/README.md
4. docs/roadmap/REMEDIACAO.md
5. docs/supabase/LEIA-ME.md
6. docs/guias/DEV-LAB.md
7. index.html, principalmente a ordem dos scripts
8. sw.js
9. tests/self-check.mjs
10. js/game.js, js/entities.js e js/megaboss/*

Depois execute:
- git status --short
- git branch --show-current
- node tests/self-check.mjs
- smoke test do boot local
- verificação de console e 404

Se o briefing divergir do código, registre a divergência e siga o código real sem quebrar contratos estáveis.

## Regras de colaboração

- Não faça reset, force push, exclusão em massa, commit ou PR sem pedido explícito.
- Preserve alterações existentes.
- Faça diffs pequenos e revisáveis.
- Não exponha secrets, service_role keys ou tokens privados no frontend.
- Não rode SQL em docs/supabase/_obsoleto/.
- Não altere a chave de save sem migração.
- Não remova sistemas antes de criar substituição funcional.
- Verifique o jogo ao fim de cada lote.
- Se houver risco de perda de dados, pare e peça confirmação.

## Visão de produto

O jogo deve ser percebido como:

> Twin-stick space shooter roguelite de partidas curtas, com builds profundas, combate manual preciso, megabosses legíveis e forte sensação arcade.

Não seja apenas outro survivors-like. A identidade deve vir de mira e movimento independentes, decisões de posicionamento, builds que mudam o comportamento da nave, bosses com counterplay e sessões rápidas.

## Prioridade

1. Boot sem erro.
2. Combate divertido nos primeiros 30 segundos.
3. Movimento, tiro, dano e perigo claros.
4. Run completa satisfatória.
5. Builds com decisões reais.
6. Bosses distintos e justos.
7. Progressão que motive retorno.
8. HUD, áudio e apresentação fortes.
9. Telemetria útil.
10. Ranking, coop e publicação sólidos.

Não priorize novas telas, integrações ou conteúdo antes de corrigir combate e retenção.

# FASE A — BASELINE

Faça um relatório de boot, menu, escolha de nave, survival, pausa, game over, retry, save, ranking, DEV lab, Titan, Prisma, Órbita, service worker e Supabase.

Registre cada problema com arquivo, linha, causa provável, impacto e correção.

Adicione no DEV, apenas para diagnóstico:
- FPS e frame time;
- entidades, balas e partículas;
- colisões por frame;
- pools;
- maior frame time da run.

Preserve: SpaceSurvivor.start, Input, Save, Story, AudioFx, Player, Cloud, Auth, DevAccess, SurvivalMega, Net, space-survivor-save-v3, nave-auth-v1, ordem de scripts e migração de save v1/v2/v3.

# FASE B — COMBATE E GAME FEEL

## Movimento
Melhore aceleração, desaceleração, peso, velocidade máxima, resposta do analógico, deadzone, toque, bounds, wrap e i-frames. Lança, Dardo e Bastião precisam ter vantagens e desvantagens claras.

## Tiro
Melhore resposta imediata, muzzle flash, impacto, sons por arma, recoil visual leve, cadência, distinção de projéteis, crítico/combo e tiro secundário. Não esconda o jogador nem os perigos.

## Dano
Padronize telegraph antes de dano forte, cores de perigo, i-frames visíveis, escudo, cura, beam, área, morte e razão da morte.

## Inimigos
Documente a função de perseguidor, atirador, kamikaze, reparador, controlador de espaço, tanque, invocador e cerco. Cada tipo deve ensinar uma resposta, não apenas ter mais HP.

## Ondas
Estruture introdução, pressão, pico, respiro, escolha/recompensa e novo desafio. Evite aleatoriedade sem intenção. O jogador deve entender por que morreu.

# FASE C — BUILDS ROGUELITE

Implemente escolhas de upgrade durante a run, com três opções, reroll limitado, raridade, sinergias, recusa e preview. A escolha deve pausar o jogo.

Categorias:
- armas;
- projéteis;
- movimento;
- escudo;
- drones;
- área;
- crítico/combo;
- risco/recompensa;
- suporte da nave;
- habilidades de boss.

Cada upgrade precisa mostrar efeito, valor atual, valor novo, sinergias e duração. Prefira poucas opções fortes e combináveis.

Só depois da progressão de run estar boa, crie meta-progressão com moeda, desbloqueios, objetivos e custos equilibrados. O jogo deve continuar jogável sem grind obrigatório.

# FASE D — MEGABOSSES

Revisar Titan, Prisma e Órbita em entrada, telegraph, weak spots, núcleo, fases, dano, escala por onda, duração e feedback de destruição.

Titan deve ter identidade de núcleo, beam, anel e drones.
Prisma deve ter identidade de varredura triangular, zonas seguras e anel final.
Órbita deve ter identidade de anel, nós, radiação, repique e salvo central.

Só implementar Muralha e Olho depois de balancear os três atuais. Não criar boss apenas para preencher catálogo.

Um boss bom precisa ser reconhecível, anunciar ataques, ter janela de resposta, permitir posicionamento, punir erro sem parecer injusto, mudar de fase claramente e gerar uma lembrança visual.

# FASE E — HUD, UX E ACESSIBILIDADE

No primeiro minuto o jogador deve entender mover, mirar, atirar, objetivo, tempo, perigo e recompensa.

Melhore hierarquia de vida, escudo, cooldowns, combo, onda, objetivo, boss, buffs e notificações. O HUD nunca deve esconder o campo.

Revise splash, menu, hangar, escolha de nave, DEV, opções, ranking, ajuda, game over e resultado. Toda ação deve ter feedback e voltar sem estado residual.

Adicione quando compatível:
- reduced motion;
- alto contraste;
- escala de HUD;
- volume separado;
- vibração configurável;
- indicadores que não dependam apenas de cor;
- escala de texto;
- remapeamento básico;
- disparo por segurar ou alternar.

# FASE F — ÁUDIO E APRESENTAÇÃO

Mantenha o Web Audio procedural e crie feedback distinto para tiro, acerto, destruição, combo, power-up, cura, escudo, boss, mudança de fase, dano crítico, morte e vitória.

Adicione música ou camadas musicais somente com licença clara e sem prejudicar performance.

# FASE G — PERFORMANCE E ARQUITETURA

Investigue alocações por frame, filtros repetidos, partículas, balas, listeners duplicados, timers órfãos, draw calls, glows, resize com DPR e mobile com muitas entidades.

Use pooling quando a medição indicar benefício. Não faça abstrações genéricas apenas para reduzir linhas.

Só extraia módulos com fronteiras claras: draw, mega, sessão/save, telemetria e upgrades/builds. Não fragmente no meio de bug de gameplay.

# FASE H — TESTES

Expanda tests/self-check.mjs para testar:
- migração de save;
- todos os bosses;
- escala;
- colisão e i-frames;
- naves;
- upgrade;
- game over/retry;
- persistência;
- offline;
- RPCs sem secrets;
- scripts e cache-bust.

Crie smoke browser para boot, menu, survival, pausa, game over, DEV, Titan, Prisma, Órbita, viewport mobile, console sem erro e ausência de 404.

# FASE I — SUPABASE, TELEMETRIA E SERVIÇOS

O contrato Supabase atual usa sessão anônima, start_run, submit_score, get_leaderboard e pilots.

Antes de alterar banco:
- leia docs/supabase/LEIA-ME.md;
- consulte migrations e advisors;
- valide RLS e permissões;
- nunca use service_role no navegador;
- não rode SQL obsoleto.

Revise com cuidado:
- SECURITY DEFINER exposta;
- RLS sem policies;
- proteção contra senhas vazadas;
- policies anônimas;
- permissões das RPCs.

Se conectar PostHog ou Amplitude, use apenas eventos mínimos:
game_boot, menu_enter, run_started, run_ended, player_died, boss_started, boss_defeated, upgrade_selected, ship_selected, dev_fight_started e mobile_session_started. Não envie dados pessoais desnecessários.

Prepare GitHub/CI para self-check, smoke test, cache-bust, relatório de falha e rollback.

# FASE J — VALIDAÇÃO E DISTRIBUIÇÃO

Prepare teste com jogadores perguntando:
- entendeu como jogar?
- o tiro pareceu bom?
- sabia por que tomou dano?
- qual nave escolheu e por quê?
- qual boss foi memorável?
- o que pareceu repetitivo?
- jogaria outra run?

Prepare descrição curta e longa, tags honestas, screenshots de gameplay, GIF dos três megabosses, vídeo curto, changelog e página de feedback.

Não vender como “mais um survivors-like”; vender como shooter espacial twin-stick com evolução roguelite.

## Critérios de pronto

Só considere pronto quando:
- inicia sem erros;
- uma partida completa roda sem throw;
- três naves são distintas e equilibradas;
- existem builds relevantes;
- uma run dura 10–15 minutos com ritmo;
- três megabosses são justos;
- game over explica o resultado;
- save não corrompe;
- ranking rejeita payload inválido;
- offline funciona;
- mobile foi testado em hardware real;
- não há 404;
- service worker está atualizado;
- self-check e CI passam;
- nenhum secret está no bundle;
- documentação está atualizada;
- outra pessoa consegue jogar sem explicação verbal.

## Primeiro ciclo obrigatório

Não implemente tudo de uma vez. Comece por:
1. baseline e relatório;
2. correção de boot/console;
3. smoke test;
4. medição de FPS no DEV;
5. revisão do primeiro minuto;
6. melhoria de tiro, dano e feedback;
7. balanceamento dos três megabosses;
8. relatório com evidências.

Só depois implemente builds, novos inimigos e novas integrações.

## Formato de resposta

Ao fim de cada lote, responda em português com:
- resultado;
- arquivos alterados;
- testes executados;
- evidências;
- problemas;
- o que não foi verificado;
- próximo lote.

Nunca diga que uma integração, teste ou feature está pronta sem evidência.

