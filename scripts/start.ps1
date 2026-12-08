param(
  [switch]$Build,
  [switch]$NoBrowser
)

$ErrorActionPreference = 'Continue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8

$ProjectDir = Split-Path -Parent $PSScriptRoot
$Local = $env:LOCALAPPDATA
$SocketDirs = @("$Local\Docker\run", "$Local\docker-secrets-engine")
$BackendLog = "$Local\Docker\log\host\com.docker.backend.exe.log"
$SiteUrl = 'http://localhost:3000'

function Step($text) { Write-Host "-> $text" -ForegroundColor Cyan }
function Ok($text) { Write-Host "   $text" -ForegroundColor Green }
function Warn($text) { Write-Host "   $text" -ForegroundColor Yellow }
function Fail($text) { Write-Host "   $text" -ForegroundColor Red }

function Test-Engine {
  $null = & docker info --format '{{.ServerVersion}}' 2>&1
  return $LASTEXITCODE -eq 0
}

function Get-DesktopProcesses {
  Get-Process -Name 'Docker Desktop', 'com.docker.backend', 'com.docker.build' -ErrorAction SilentlyContinue
}

function Get-DesktopExe {
  $candidates = @(
    "$Local\Programs\DockerDesktop\Docker Desktop.exe",
    "$env:ProgramFiles\Docker\Docker\Docker Desktop.exe"
  )
  return $candidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
}

function Move-StaleSockets {
  $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
  $moved = 0
  foreach ($dir in $SocketDirs) {
    if ((Test-Path -LiteralPath $dir) -and (Get-ChildItem -LiteralPath $dir -Force -ErrorAction SilentlyContinue)) {
      try {
        Rename-Item -LiteralPath $dir -NewName ((Split-Path -Leaf $dir) + ".broken-$stamp") -ErrorAction Stop
        $moved++
      } catch {
        Warn "Не вдалося перейменувати $dir : $($_.Exception.Message)"
      }
    }
  }
  return $moved
}

function Remove-OldBrokenDirs {
  $old = @()
  $old += Get-ChildItem -LiteralPath "$Local\Docker" -Directory -Filter 'run.broken-*' -ErrorAction SilentlyContinue
  $old += Get-ChildItem -LiteralPath $Local -Directory -Filter 'docker-secrets-engine.broken-*' -ErrorAction SilentlyContinue
  $removed = 0
  foreach ($dir in $old) {
    try { Remove-Item -LiteralPath $dir.FullName -Recurse -Force -ErrorAction Stop; $removed++ } catch { }
  }
  if ($removed) { Ok "Прибрано старих тимчасових папок Docker: $removed" }
}

function Test-CrashSince([datetime]$since) {
  if (-not (Test-Path -LiteralPath $BackendLog)) { return $false }
  $sinceText = $since.ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss')
  $lines = Get-Content -LiteralPath $BackendLog -Tail 300 -Encoding UTF8 -ErrorAction SilentlyContinue
  foreach ($line in $lines) {
    if ($line -match '^\[(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})' -and $Matches[1] -ge $sinceText -and $line -match 'backend crashed') {
      return $true
    }
  }
  return $false
}

function Wait-Engine([int]$timeoutSec, [datetime]$since) {
  $deadline = (Get-Date).AddSeconds($timeoutSec)
  while ((Get-Date) -lt $deadline) {
    if (Test-Engine) { return 'ready' }
    if (Test-CrashSince $since) { return 'crashed' }
    Start-Sleep -Seconds 2
  }
  return 'timeout'
}

function Stop-Desktop {
  & docker desktop stop --timeout 60 2>&1 | Out-Null
  Start-Sleep -Seconds 2
  $left = Get-DesktopProcesses
  if ($left) {
    $left | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 3
  }
}

function Start-Desktop {
  & docker desktop start --detach 2>&1 | Out-Null
  if ($LASTEXITCODE -ne 0) {
    $exe = Get-DesktopExe
    if (-not $exe) { throw 'Docker Desktop не знайдено. Встановіть його з https://www.docker.com/products/docker-desktop/' }
    Start-Process -FilePath $exe | Out-Null
  }
}

function Start-DockerSafely {
  if (Test-Engine) { Ok 'Docker уже працює.'; return $true }

  for ($attempt = 1; $attempt -le 2; $attempt++) {
    $since = (Get-Date).AddSeconds(-5)

    if (Get-DesktopProcesses) {
      Step 'Docker Desktop запущений, але ще не відповідає — чекаю...'
      $state = Wait-Engine 90 $since
      if ($state -eq 'ready') { Ok 'Docker готовий.'; return $true }
      Warn ($(if ($state -eq 'crashed') { 'Docker Desktop аварійно завершився.' } else { 'Docker Desktop не відповідає.' }) + ' Перезапускаю...')
      Stop-Desktop
    }

    $moved = Move-StaleSockets
    if ($moved) { Ok "Відсунуто папки із заблокованими службовими файлами: $moved" }

    Step "Запускаю Docker Desktop (спроба $attempt)..."
    $since = Get-Date
    try { Start-Desktop } catch { Fail $_.Exception.Message; return $false }

    $state = Wait-Engine 180 $since
    if ($state -eq 'ready') { Ok 'Docker готовий.'; return $true }

    Warn ($(if ($state -eq 'crashed') { 'Docker Desktop аварійно завершився під час запуску.' } else { 'Docker Desktop не запустився за 3 хвилини.' }))
    Stop-Desktop
  }
  return $false
}

function Wait-Site([int]$timeoutSec) {
  $deadline = (Get-Date).AddSeconds($timeoutSec)
  while ((Get-Date) -lt $deadline) {
    try {
      $r = Invoke-WebRequest -Uri $SiteUrl -UseBasicParsing -TimeoutSec 3
      if ($r.StatusCode -eq 200) { return $true }
    } catch { }
    Start-Sleep -Seconds 2
  }
  return $false
}

Write-Host ''
Write-Host 'LUMI — запуск проєкту' -ForegroundColor White
Write-Host ''

Step 'Перевіряю Docker...'
Remove-OldBrokenDirs
if (-not (Start-DockerSafely)) {
  Fail 'Не вдалося запустити Docker. Відкрийте Docker Desktop вручну й подивіться повідомлення про помилку.'
  exit 1
}

Step 'Запускаю контейнери (PostgreSQL, MinIO, застосунок)...'
Set-Location -LiteralPath $ProjectDir
$composeArgs = @('compose', 'up', '-d')
if ($Build) { $composeArgs += '--build' }
& docker @composeArgs
if ($LASTEXITCODE -ne 0) {
  Fail 'docker compose up завершився з помилкою (див. вище).'
  exit 1
}

Step 'Чекаю, поки сайт почне відповідати...'
if (-not (Wait-Site 120)) {
  Fail 'Сайт не відповідає. Журнал застосунку: docker compose logs app'
  exit 1
}

Write-Host ''
Ok "Сайт:           $SiteUrl"
Ok "Адмін-панель:   $SiteUrl/admin"
Ok 'Консоль MinIO:  http://localhost:9101'
Write-Host ''
Write-Host '   Зупинити: stop.cmd (або scripts\stop.ps1). Наступний запуск — знову start.cmd.' -ForegroundColor DarkGray
Write-Host ''

if (-not $NoBrowser) { Start-Process $SiteUrl }
exit 0
