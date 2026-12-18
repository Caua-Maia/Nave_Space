$ErrorActionPreference = "Stop"
$mobileDir = Split-Path $PSScriptRoot -Parent
$root = Split-Path $mobileDir -Parent
node (Join-Path $root "scripts/package-web.mjs") --mobile
if ($LASTEXITCODE -ne 0) { throw "Falha ao sincronizar www" }
