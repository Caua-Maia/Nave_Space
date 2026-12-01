# Inserir pontuação manualmente no ranking (local)

O ranking **local** fica em `localStorage`, chave **`space-survivor-save-v3`**, nos arrays `survivalBoard` e `storyBoard`.

(Migração: ao carregar, o jogo remove chaves v1/v2 antigas e usa só v3.)

Cada save tem `pilotId` (UUID). No top 10 o jogo deduplica por **conta**, não só por nome. Use o mesmo `pilotId` do save na entrada manual para não colidir com outro piloto de mesmo nome.

## Sobrevivência (ex.: nome + 148373020, onda 56)

Abra o jogo no **mesmo domínio** onde a jogadora joga (ex.: GitHub Pages), pressione **F12** → **Console** e cole (ajuste nome, score, onda e `shipId` se precisar):

```javascript
(function () {
  const KEY = "space-survivor-save-v3";
  const raw = localStorage.getItem(KEY);
  if (!raw) {
    alert("Sem save v3 neste site.");
    return;
  }
  const data = JSON.parse(raw);
  const entry = {
    pilotId: data.pilotId,
    name: "chorapenga".trim().slice(0, 16),
    score: 148373020,
    extra: "onda 56",
    shipId: "lanca",
    date: Date.now(),
  };
  data.survivalBoard = Array.isArray(data.survivalBoard) ? data.survivalBoard : [];
  data.survivalBoard.push(entry);
  data.survivalBoard.sort((a, b) => b.score - a.score);
  data.survivalBoard = data.survivalBoard.slice(0, 10);
  localStorage.setItem(KEY, JSON.stringify(data));
  alert("Sobrevivência atualizada. Recarregue a página e abra o RANKING.");
})();
```

Depois **recarregue** a página (ideal **Ctrl+F5**).

## Ranking global (nuvem)

Cada partida de Sobrevivência abre uma sessão no servidor (`Cloud.startRun` → `rpc/start_run`) e o SALVAR envia por `Cloud.submitRun` → `rpc/submit_score`; quem decide se a pontuação vale é o servidor (tempo real da partida, ondas e teto de pontos). O ranking é lido por `rpc/get_leaderboard`. Não existe mais insert direto em `scores` (nem pelo painel com a chave anon). Detalhes em [../supabase/LEIA-ME.md](../supabase/LEIA-ME.md).
