# docs/supabase/_obsoleto — NÃO RODAR

> **NÃO RODAR.** Arquivo obsoleto desde a Etapa 3 (ranking seguro). O cliente não usa mais SALT, `integrity.js` nem insert direto em `scores`; o ranking passa por `start_run`/`submit_score`/`get_leaderboard` com sessão anônima. A migration da E3 é mantida pelo QA, fora deste repositório.

Os SQL daqui são o histórico das fases antigas (pilot_id, RLS anon, guard e integridade da fase 1). Rodar qualquer um deles no projeto atual **reabre** o insert direto em `scores` ou recria policies `using (true)` que a E3 tirou. O SALT da fase 1 foi apagado de `supabase-score-integrity-fase1.sql`.
