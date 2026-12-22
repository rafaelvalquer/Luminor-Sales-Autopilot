#requires -Version 5.1
<#
.SYNOPSIS
  Inicia a API local (e o gateway WhatsApp, se habilitado no .env) em segundo plano.
.PARAMETER Foreground
  Executa em primeiro plano (Ctrl+C encerra).
#>
[CmdletBinding()]
param([switch]$Foreground)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$runDir = Join-Path $root "data\run"
$logDir = Join-Path $root "data\logs"
New-Item -ItemType Directory -Force -Path $runDir, $logDir | Out-Null
$pidFile = Join-Path $runDir "api.pid"

if (Test-Path $pidFile) {
  $existing = Get-Content $pidFile | Select-Object -First 1
  if ($existing -and (Get-Process -Id $existing -ErrorAction SilentlyContinue)) {
    Write-Host "API ja em execucao (PID $existing)." -ForegroundColor Yellow
    return
  }
  Remove-Item $pidFile -Force
}

if ($Foreground) {
  node --import tsx src/index.ts
  return
}

$node = (Get-Command node).Source
$stdout = Join-Path $logDir "api.out.log"
$stderr = Join-Path $logDir "api.err.log"
$process = Start-Process -FilePath $node `
  -ArgumentList "--import", "tsx", "src/index.ts" `
  -WorkingDirectory $root `
  -RedirectStandardOutput $stdout `
  -RedirectStandardError $stderr `
  -WindowStyle Hidden `
  -PassThru

$process.Id | Set-Content $pidFile
Write-Host "API iniciada (PID $($process.Id))." -ForegroundColor Green
Write-Host "Logs: $stdout / $stderr"
Write-Host "Health: http://127.0.0.1:4780/health"
