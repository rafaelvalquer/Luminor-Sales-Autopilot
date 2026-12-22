#requires -Version 5.1
<#
.SYNOPSIS
  Diagnóstico das integrações e do ambiente local.
#>
[CmdletBinding()]
param()

$ErrorActionPreference = "Continue"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$failures = 0

function Report([string]$label, [bool]$ok, [string]$detail, [switch]$WarnOnly) {
  if ($ok) {
    Write-Host "[OK]    $label - $detail" -ForegroundColor Green
  } elseif ($WarnOnly) {
    Write-Host "[AVISO] $label - $detail" -ForegroundColor Yellow
  } else {
    Write-Host "[FALHA] $label - $detail" -ForegroundColor Red
    $script:failures++
  }
}

function Mask([string]$value) {
  if ($value.Length -le 6) { return "******" }
  return $value.Substring(0, 3) + "****" + $value.Substring($value.Length - 4)
}

Write-Host "== Diagnostico Luminor Sales Autopilot ==" -ForegroundColor Cyan

try {
  $nodeVersion = node --version
  $nodeOk = ([int](($nodeVersion -replace '^v(\d+).*', '$1'))) -ge 22
  Report "Node.js" $nodeOk "$nodeVersion (requer >= 22)"
} catch { Report "Node.js" $false "nao encontrado" }

try { Report "npm" $true (npm --version) } catch { Report "npm" $false "nao encontrado" }
try { Report "git" $true (git --version) } catch { Report "git" $false "nao encontrado" }

$envFile = Join-Path $root ".env"
$envVars = @{}
if (Test-Path $envFile) {
  foreach ($line in Get-Content $envFile) {
    if ($line -match '^([A-Za-z0-9_]+)=(.*)$') { $envVars[$matches[1]] = $matches[2] }
  }
  Report ".env" $true "encontrado"
} else {
  Report ".env" $false "ausente: rode scripts/install.ps1"
}

Report "Token operacional" ([bool]$envVars["LUMINOR_OPERATOR_TOKEN"]) $(if ($envVars["LUMINOR_OPERATOR_TOKEN"]) { "configurado" } else { "ausente" })
Report "Token administrativo" ([bool]$envVars["LUMINOR_ADMIN_TOKEN"]) $(if ($envVars["LUMINOR_ADMIN_TOKEN"]) { "configurado" } else { "ausente" })
Report "Chave PIX" ([bool]$envVars["PIX_KEY"]) $(if ($envVars["PIX_KEY"]) { "configurada: $(Mask $envVars['PIX_KEY'])" } else { "nao configurada (painel ou .env)" }) -WarnOnly
Report "Token Netlify" ([bool]$envVars["NETLIFY_AUTH_TOKEN"]) $(if ($envVars["NETLIFY_AUTH_TOKEN"]) { "configurado" } else { "ausente: npm run netlify:login" }) -WarnOnly
Report "Google Places" ([bool]$envVars["GOOGLE_PLACES_API_KEY"]) $(if ($envVars["GOOGLE_PLACES_API_KEY"]) { "configurado" } else { "opcional (prospeccao usa Overpass)" }) -WarnOnly

$dbPath = if ($envVars["LUMINOR_DB_PATH"]) { $envVars["LUMINOR_DB_PATH"] } else { "data\luminor.db" }
if (Test-Path $dbPath) {
  node --import tsx scripts/db-check.ts
  Report "Banco SQLite" ($LASTEXITCODE -eq 0) $dbPath
} else {
  Report "Banco SQLite" $false "$dbPath ausente (rode npm run db:migrate)"
}

if (Test-Path "site-factory\node_modules\astro") {
  Report "Site Factory" $true "dependencias instaladas"
} else {
  Report "Site Factory" $false "rode: cd site-factory; npm ci"
}

$chromiumCandidates = @(
  $envVars["WHATSAPP_CHROMIUM_PATH"],
  "C:\Program Files\Google\Chrome\Application\chrome.exe",
  "C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
  "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe",
  "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
  "C:\Program Files\Microsoft\Edge\Application\msedge.exe"
) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
Report "Chromium/Chrome" ([bool]$chromiumCandidates) $(if ($chromiumCandidates) { $chromiumCandidates } else { "instale Chrome/Edge ou defina WHATSAPP_CHROMIUM_PATH" }) -WarnOnly

$sessionPath = if ($envVars["WHATSAPP_SESSION_PATH"]) { $envVars["WHATSAPP_SESSION_PATH"] } else { "data\whatsapp-session" }
Report "Sessao WhatsApp" (Test-Path $sessionPath) $(if (Test-Path $sessionPath) { $sessionPath } else { "nao autenticada ainda (QR no primeiro start)" }) -WarnOnly

$drive = Get-PSDrive -Name ($root.Substring(0, 1))
Report "Espaco em disco" ($drive.Free -gt 1GB) ("{0:N1} GB livres" -f ($drive.Free / 1GB))

Write-Host ""
if ($failures -gt 0) {
  Write-Host "$failures verificacao(oes) falharam." -ForegroundColor Red
  exit 1
}
Write-Host "Diagnostico concluido sem falhas criticas." -ForegroundColor Green
