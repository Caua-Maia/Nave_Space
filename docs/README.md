# Documentação do projeto

## Guias (dia a dia)

| Arquivo | Conteúdo |
| --- | --- |
| [guias/JOGAR-E-APK.md](guias/JOGAR-E-APK.md) | GitHub Pages, tunnel local, APK Capacitor |
| [guias/PILOT-ID-ETAPAS.md](guias/PILOT-ID-ETAPAS.md) | Conta `pilotId`, ranking local + nuvem |
| [guias/RANKING-MANUAL.md](guias/RANKING-MANUAL.md) | Inserir score manual no `localStorage` |
| [guias/DEV-LAB.md](guias/DEV-LAB.md) | Desbloquear menu **ÁREA DEV** |

## Supabase (SQL e referência)

Rodar no **SQL Editor** do Supabase, na ordem indicada em [guias/PILOT-ID-ETAPAS.md](guias/PILOT-ID-ETAPAS.md):

1. `supabase/supabase-pilot-id.sql`
2. `supabase/supabase-pilot-id-rls-step3.sql`
3. `supabase/supabase-pilot-id-guard-step4.sql`
4. (opcional, integridade Fase 1) `supabase/supabase-score-integrity-fase1.sql`

`supabase/edge-function-score-integrity.ts` é **só referência** para Edge Function futura — não faz parte do jogo no browser.

## Roadmap (notas de evolução)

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
