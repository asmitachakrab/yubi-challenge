$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
$Image = if ($env:PRAMAAN_IMAGE) { "$env:PRAMAAN_IMAGE-demo" } else { "pramaan-yubi-demo" }

Write-Host "Pramaan Yubi - building the lightweight demo target (tsx + zod, no Next build)"
docker build --target demo -t $Image $Root
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "Pramaan Yubi - running the one-command proof: sample audit + invariants + redteam + 100k benchmark"
docker run --rm $Image
