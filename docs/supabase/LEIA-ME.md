# docs/supabase

Os SQL antigos estão em [`_obsoleto/`](_obsoleto/LEIA-ME.md) e **não devem ser rodados**.

Contrato atual do ranking (Etapa 3), como o cliente usa:

- `POST /auth/v1/signup` com `{}` → sessão anônima (`js/auth.js`, guardada em `nave-auth-v1`).
- `rpc/start_run {p_ship, p_client}` → `{ok, run_id, expires_at}` ou `{ok:false, reason}`.
- `rpc/submit_score {p_run_id, p_name, p_score, p_wave, p_play_seconds}` → `{ok, score_id, name}` ou `{ok:false, reason}`.
- `rpc/get_leaderboard {p_limit}` → `pos, name, score, wave, ship_id, pilot_tag, verified, created_at`.
- `pilots`: upsert `on_conflict=id` com `id = uid` da sessão (só a própria linha).

A migration do servidor é mantida pelo QA, fora deste repositório.
