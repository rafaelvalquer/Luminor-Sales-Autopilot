#requires -Version 5.1
<#
.SYNOPSIS
  Encerra a API local iniciada por scripts/start.ps1.
#>
[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$pidFile = Join-Path $root "data\run\api.pid"

if (-not (Test-Path $pidFile)) {
  Write-Host "Nenhum PID registrado: a API nao esta rodando por este script." -ForegroundColor Yellow
  return
}

$processId = [int](Get-Content $pidFile | Select-Object -First 1)
$process = Get-Process -Id $processId -ErrorAction SilentlyContinue
if (-not $process) {
  Remove-Item $pidFile -Force
  Write-Host "Processo $processId ja nao existe. PID removido." -ForegroundColor Yellow
  return
}

Stop-Process -Id $processId -Force
Start-Sleep -Milliseconds 500
Remove-Item $pidFile -Force
Write-Host "API encerrada (PID $processId)." -ForegroundColor Green
