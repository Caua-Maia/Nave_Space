Original prompt: prepara o ambiente! instala o que precisa pra rodar o game e pode rodar!

- Ambiente verificado: Node.js v24.15.0 e npm.cmd 11.12.1.
- `node tests/self-check.mjs`: passou.
- `node scripts/package-web.mjs`: gerou `_site` com 34 arquivos.
- Playwright Core instalado temporariamente em `%TEMP%\nave-space-playwright`.
- Smoke de navegador Chrome: passou em desktop, mobile, melhorias, megabosses e offline; sem erros de console ou 404.
- Servidor local ativo em `http://127.0.0.1:8080`.

- Revisão para distribuição web. Unifiquei dano por disparo e pulso, acertos válidos, limite de ×5 e indicação da janela de combo. Incluí chefes e drones e preservei escudos e invulnerabilidade.
- Atualizei o HUD, a ajuda, a escolha das últimas melhorias e os passos de simulação em quadros lentos. Validação em andamento.

- Chrome e Edge em loopback passaram pelos menus, pelo combate, pelos três megas, por toque e rotação e pela atualização simulada do cache v89 para v90. A simulação assistida chegou à onda 42 em 890 s.
- Acrescentei o histórico local anterior, a pintura Solar e o arquivo de transferência de hangar, com validação e confirmação. A fila de ranking mantém o envio em novas falhas de rede. Testes usam servidores simulados.
- O relatório local de partida acompanha tempo, nave, combo, melhorias e causa de morte. Ajustando a verificação visual dos seis abates simultâneos e o pacote de prévia sem conexão externa.

- Fechamento da v90 em 18/12/2026. As 89 verificações com CI e simulação longa passaram. Em 890 s de voo assistido houve 828.846 pontos, onda 42, três megas, morte e reinício.
- Testei a distribuição em subpasta no Chrome e a prévia independente na raiz no Edge. Seis inimigos fracos atingidos pelo mesmo pulso geram seis acertos sem outro tiro. Conferi ×2 no Dardo e ×3 na Lança. Removi o aviso antigo que cobria o Titan. Sem erro de console ou 404 nos fluxos de jogo.
- Rodei o cliente da skill com Playwright Core e Chrome local. A imagem e o estado de movimento e disparo estão em `.playwright-mcp/action-final`. Os controles de teste e a leitura de estado ficam no cliente de teste. A prévia está em http://127.0.0.1:8081/ e pode ser iniciada novamente com `node scripts/preview.mjs`.
- Conferi os 35 arquivos de cada ZIP com SHA-256 e a cópia mobile da distribuição. O plano, as limitações e os testes que dependem de pessoas, aparelhos e da migração E3 estão em `docs/roadmap/ASTRA-V90.md`. Nenhuma mudança publicada ou aplicada no servidor.
