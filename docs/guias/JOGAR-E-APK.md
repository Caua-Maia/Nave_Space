# Publicar e jogar no desktop

## Link fixo (GitHub Pages) — recomendado

1. No GitHub: **Settings → Pages → Build and deployment → Source: GitHub Actions**
2. Cada push em **`stage-2`** ou **`stage-3`** dispara o workflow *Deploy GitHub Pages*.
3. Link do jogo: **https://caua-maia.github.io/Nave_Space/**

O deploy depende dos contratos de Node e do smoke do pacote no Chrome. Pull requests para essas branches rodam as verificações. A branch de trabalho `reforma/base` não publica a cada push. Confira a revisão publicada antes de compartilhar. O navegador guarda o progresso local. O ranking global usa sessão anônima no Supabase.

Para testar antes do deploy, rode `node scripts/package-web.mjs` na raiz. A pasta `_site` contém a versão web, com DEV desligado por padrão. O workflow exige também que o padrão no repositório esteja desligado. Se o script encontrar arquivos desconhecidos na saída, ele avisa e para. Revise os arquivos antes de gerar o pacote novamente.

---

## Desktop — link temporário (PC ligado)

1. Prepare o pacote e sirva somente o jogo com `python -m http.server 8080 --bind 127.0.0.1 --directory _site`
2. Em outro terminal: `npx --yes cloudflared tunnel --url http://127.0.0.1:8080`
3. Copie a URL `https://….trycloudflare.com` e mande para a galera (Chrome / Edge).

## Celular — APK pelo USB-C

### Opção A — Gerar APK aqui (Capacitor + Android Studio)

Requisitos: [Android Studio](https://developer.android.com/studio) (SDK + platform-tools).

```powershell
Push-Location mobile
npm.cmd ci
npm.cmd run sync:www
if (-not (Test-Path -LiteralPath android)) { npx.cmd cap add android }
npm.cmd run android:build
Pop-Location
```

APK: `mobile\android\app\build\outputs\apk\debug\app-debug.apk`

Instalar com cabo (depuração USB ativa):

```powershell
$adb = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
& $adb devices
& $adb install -r mobile\android\app\build\outputs\apk\debug\app-debug.apk
```

### Opção B — Sem Android Studio (PWABuilder)

1. Use o link HTTPS do **cloudflared** ou **GitHub Pages**.
2. Abra [PWABuilder](https://www.pwabuilder.com/), cole a URL, gere o pacote Android.
3. Baixe o `.apk`, copie para a pasta **Download** do celular pelo USB (modo transferência de arquivos).
4. No celular, abra o arquivo e permita “Instalar apps desconhecidas” se pedir.

### Celular — só navegador (sem APK)

Abra o mesmo link no Chrome → menu → **Instalar app** / **Adicionar à tela inicial**.
