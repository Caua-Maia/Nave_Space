# Documentação do projeto

Para a versão atual, veja [a validação da v90 e o plano de migração](roadmap/ASTRA-V90.md). Para consultar o histórico, veja [como organizar um teste e o material de divulgação](DIVULGACAO.md) e [a validação da v86](roadmap/ASTRA-VALIDACAO.md).

## Guias (dia a dia)

| Arquivo | Conteúdo |
| --- | --- |
| [guias/JOGAR-E-APK.md](guias/JOGAR-E-APK.md) | GitHub Pages, tunnel local, APK Capacitor |
| [guias/PILOT-ID-ETAPAS.md](guias/PILOT-ID-ETAPAS.md) | Histórico da identidade local. A nuvem atual usa sessão anônima |
| [guias/RANKING-MANUAL.md](guias/RANKING-MANUAL.md) | Inserir score manual no `localStorage` |
| [guias/DEV-LAB.md](guias/DEV-LAB.md) | Desbloquear menu **ÁREA DEV** |

## Supabase (SQL e referência)

Desde a Etapa 3 os SQL antigos ficam em `supabase/_obsoleto/` e **não devem ser rodados** (ver [supabase/_obsoleto/LEIA-ME.md](supabase/_obsoleto/LEIA-ME.md)). O contrato atual do ranking está em [supabase/LEIA-ME.md](supabase/LEIA-ME.md); a migration do servidor é mantida pelo QA, fora deste repositório.

## Roadmap (notas de evolução)

Diagnóstico inicial, correções e resultados reproduzíveis em [ASTRA · ciclo 1](roadmap/ASTRA-CICLO-1.md).

Checklists das fases planejadas: pasta [roadmap/](roadmap/) (`FASE1` … `FASE4`).

Plano pós-auditoria (monólito, ranking, testes): [roadmap/REMEDIACAO.md](roadmap/REMEDIACAO.md).

## Código do jogo (fora de `docs/`)

| Pasta | Uso |
| --- | --- |
| `js/` | Core: áudio, input, entidades, loop (`game.js`), save, nuvem |
| `js/megaboss/` | Bosses de sobrevivência (Titan, Prisma, Órbita + registry) |
| `js/dev/` | Área dev (`dev-lab-defaults.js`, `dev-access`) |
| `css/`, `icons/` | UI e PWA |
| `mobile/` | Capacitor (sync de `www/` a partir da raiz) |
| `scripts/dev-local.ps1` | Sobe `python -m http.server` na raiz |

Ordem real dos `<script>`: ver `index.html` (fonte da verdade).
