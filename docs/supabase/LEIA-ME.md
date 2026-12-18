# docs/supabase

Os SQL antigos estão em [`_obsoleto/`](_obsoleto/LEIA-ME.md) e **não devem ser rodados**.

Contrato atual do ranking (Etapa 3), como o cliente usa:

- `POST /auth/v1/signup` com `{}` → sessão anônima (`js/auth.js`, guardada em `nave-auth-v1`).
- `rpc/start_run {p_ship, p_client}` → `{ok, run_id, expires_at}` ou `{ok:false, reason}`. O servidor também aceita `p_mode` opcional e assume `survival` quando omitido.
- `rpc/submit_score {p_run_id, p_name, p_score, p_wave, p_play_seconds}` → `{ok, score_id, name}` ou `{ok:false, reason}`.
- `rpc/get_leaderboard {p_limit}` → `pos, name, score, wave, ship_id, pilot_tag, verified, created_at`.
- `pilots`: upsert `on_conflict=id` com `id = uid` da sessão (só a própria linha).

A migration do servidor é mantida pelo QA, fora deste repositório.

## Revisão de leitura · 17/12/2026

O projeto configurado em `js/cloud.js` estava ativo. O histórico remoto tinha cinco migrações, incluindo `20261201162920_e3_faseA_ranking_security`. A revisão usou a lista de tabelas, os avisos de segurança e desempenho e duas consultas ao catálogo. Nenhuma linha de jogador foi lida. Não houve escrita, execução de RPC de negócio, alteração de configuração nem execução de arquivos SQL.

| Objeto | Evidência | Revisão antes de publicar |
| --- | --- | --- |
| pilots | RLS ligado. SELECT, INSERT e UPDATE para authenticated. Políticas conferem uid = id, inclusive a nova linha no UPDATE. id único, anulável e sem chave primária. | Testar dois pilotos isolados em homologação. Conferir IDs nulos antes de cogitar uma chave primária. [Acesso anônimo](https://supabase.com/docs/guides/database/database-advisors?queryGroups=lint&lint=0012_auth_allow_anonymous_sign_ins) e [chave primária](https://supabase.com/docs/guides/database/database-linter?lint=0004_no_primary_key). |
| scores | RLS ligado. Existe uma policy de leitura aberta para anon, mas o catálogo não mostrou SELECT, INSERT, UPDATE ou DELETE na tabela para anon ou authenticated. | Confirmar a intenção da policy antiga antes de qualquer mudança de grants. [Grants e RLS](https://supabase.com/docs/guides/api/securing-your-api). |
| start_run e submit_score | SECURITY DEFINER com search_path explícito. Executáveis por authenticated, não por anon. Ambas mencionam auth.uid(). | Revisar validações de propriedade, validade, duplicidade e limites no ambiente de teste. A presença do UID no código não comprova o comportamento. [Avisos de funções privilegiadas](https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable). |
| get_leaderboard e rls_auto_enable | SECURITY DEFINER com permissão de execução para ambos os papéis. A segunda tem retorno event_trigger. | Confirmar os campos públicos do ranking e revisar a necessidade das permissões do gatilho. O aviso sozinho não demonstra que o gatilho seja chamável via REST. [Aviso para anon](https://supabase.com/docs/guides/database/database-linter?lint=0028_anon_security_definer_function_executable). |
| private.runs e private.score_rules | RLS ativo sem policies. Nenhum dos dois papéis tem USAGE no schema private. | Manter tabelas internas isoladas. [RLS sem policy](https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy). |
| Auth | Advisor sinalizou proteção contra senhas vazadas. Este cliente usa sessão anônima. | Conferir outros fluxos que usem senha antes de mudar o projeto compartilhado. [Proteção de senha](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection). |

O advisor apontou ainda [cinco índices sem uso observado](https://supabase.com/docs/guides/database/database-linter?lint=0005_unused_index). Sem histórico de carga representativa, não há base para removê-los. A suíte local simula rejeições de ranking. Faltam ensaios de envio válido e inválido em homologação e confirmação dos limites após as mudanças de combate.
