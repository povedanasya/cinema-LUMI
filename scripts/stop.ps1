param(
  [switch]$KeepDocker,
  [switch]$Force
)

$ErrorActionPreference = 'Continue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8

$ProjectDir = Split-Path -Parent $PSScriptRoot

function Step($text) { Write-Host "-> $text" -ForegroundColor Cyan }
function Ok($text) { Write-Host "   $text" -ForegroundColor Green }
function Warn($text) { Write-Host "   $text" -ForegroundColor Yellow }

Write-Host ''
Write-Host 'LUMI — зупинка' -ForegroundColor White
Write-Host ''

$null = & docker info --format '{{.ServerVersion}}' 2>&1
if ($LASTEXITCODE -ne 0) {
  Ok 'Docker не запущений — зупиняти нічого.'
  exit 0
}

Step 'Зупиняю контейнери проєкту (дані бази й постери зберігаються)...'
Set-Location -LiteralPath $ProjectDir
& docker compose down
Ok 'Контейнери зупинено.'

if ($KeepDocker) { exit 0 }

$others = & docker ps --format '{{.Names}}' 2>$null
if ($others -and -not $Force) {
  Warn 'Docker Desktop залишено працювати, бо запущені інші контейнери:'
  $others | ForEach-Object { Warn "  $_" }
  Warn 'Щоб усе одно закрити Docker: scripts\stop.ps1 -Force'
  exit 0
}

Step 'Коректно закриваю Docker Desktop...'
& docker desktop stop --timeout 90 2>&1 | Out-Null
if ($LASTEXITCODE -eq 0) { Ok 'Docker Desktop закрито.' } else { Warn 'Docker Desktop не відповів на команду зупинки. Закрийте його через іконку в треї: Quit Docker Desktop.' }
Write-Host ''
exit 0
