#requires -Version 5.1
<#
.SYNOPSIS
  Cria backup consistente do banco (e opcionalmente das mídias) em backups/.
.PARAMETER IncludeMedia
  Inclui data/media no pacote (pode ficar grande).
#>
[CmdletBinding()]
param([switch]$IncludeMedia)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$temp = Join-Path $root "backups\tmp-$timestamp"
New-Item -ItemType Directory -Force -Path $temp | Out-Null

try {
  node --import tsx scripts/db-backup.ts (Join-Path $temp "luminor.db")
  if ($LASTEXITCODE -ne 0) { throw "Falha no backup do banco." }

  if ($IncludeMedia -and (Test-Path "data\media")) {
    Copy-Item "data\media" (Join-Path $temp "media") -Recurse
  }

  $zip = Join-Path $root "backups\luminor-backup-$timestamp.zip"
  Compress-Archive -Path (Join-Path $temp "*") -DestinationPath $zip -Force
  Write-Host "Backup criado: $zip" -ForegroundColor Green
} finally {
  if (Test-Path $temp) { Remove-Item $temp -Recurse -Force }
}
