#requires -Version 5.1
<#
.SYNOPSIS
  Restaura um backup criado por scripts/backup.ps1.
.DESCRIPTION
  Para os serviços (ou exige -Force), salva o banco atual, restaura, roda migrações
  e verifica a integridade do SQLite.
.PARAMETER BackupFile
  Caminho do .zip de backup.
.PARAMETER Force
  Encerra a API automaticamente se estiver rodando.
.PARAMETER DatabasePath
  Banco de destino (padrão: data/luminor.db).
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$BackupFile,
  [switch]$Force,
  [string]$DatabasePath = "data\luminor.db"
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

if (-not (Test-Path $BackupFile)) { throw "Backup nao encontrado: $BackupFile" }
$BackupFile = (Resolve-Path $BackupFile).Path

$pidFile = Join-Path $root "data\run\api.pid"
if (Test-Path $pidFile) {
  if (-not $Force) { throw "Servicos em execucao. Rode scripts/stop.ps1 ou use -Force." }
  & (Join-Path $PSScriptRoot "stop.ps1")
}

$temp = Join-Path $root "backups\restore-tmp-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
New-Item -ItemType Directory -Force -Path $temp | Out-Null

try {
  Expand-Archive -Path $BackupFile -DestinationPath $temp -Force
  $restoredDb = Join-Path $temp "luminor.db"
  if (-not (Test-Path $restoredDb)) { throw "O backup nao contem luminor.db." }

  if (Test-Path $DatabasePath) {
    $safety = Join-Path $root "backups\pre-restore-$(Get-Date -Format 'yyyyMMdd-HHmmss').db"
    node --import tsx scripts/db-backup.ts $safety
    if ($LASTEXITCODE -ne 0) { throw "Falha ao salvar o banco atual antes da restauracao." }
  }

  Copy-Item -Force $restoredDb $DatabasePath
  Remove-Item "$DatabasePath-wal", "$DatabasePath-shm" -ErrorAction SilentlyContinue

  if (Test-Path (Join-Path $temp "media")) {
    Copy-Item (Join-Path $temp "media") "data\media" -Recurse -Force
  }

  npm run db:migrate
  if ($LASTEXITCODE -ne 0) { throw "Falha ao aplicar migracoes no banco restaurado." }
  node --import tsx scripts/db-check.ts
  if ($LASTEXITCODE -ne 0) { throw "Banco restaurado falhou na verificacao de integridade." }

  Write-Host "Restauracao concluida. Inicie com scripts/start.ps1." -ForegroundColor Green
} finally {
  if (Test-Path $temp) { Remove-Item $temp -Recurse -Force }
}
