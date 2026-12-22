#requires -Version 5.1
<#
.SYNOPSIS
  Instalação local do Luminor Sales Autopilot em Windows.
.DESCRIPTION
  Verifica Node.js >= 22, instala dependências, cria .env com token interno aleatório,
  aplica migrações e valida o projeto com typecheck + testes.
.PARAMETER SkipInstall
  Não roda npm install (útil quando as dependências já existem).
.PARAMETER SkipTests
  Não roda typecheck/testes ao final.
#>
[CmdletBinding()]
param(
  [switch]$SkipInstall,
  [switch]$SkipTests
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

Write-Host "== Luminor Sales Autopilot: instalacao local ==" -ForegroundColor Cyan

$nodeVersion = node --version
if (-not $nodeVersion) { throw "Node.js nao encontrado. Instale Node.js LTS (>= 22)." }
$major = [int](($nodeVersion -replace '^v(\d+).*', '$1'))
if ($major -lt 22) { throw "Node.js >= 22 e obrigatorio. Versao atual: $nodeVersion" }
Write-Host "Node.js $nodeVersion ok."

if (-not $SkipInstall) {
  Write-Host "Instalando dependencias..."
  npm install --no-audit --no-fund
  if ($LASTEXITCODE -ne 0) { throw "npm install falhou." }
}

if (-not (Test-Path ".env")) {
  Copy-Item ".env.example" ".env"
  function New-Token {
    $bytes = New-Object byte[] 32
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    return (-join ($bytes | ForEach-Object { $_.ToString("x2") }))
  }
  $operatorToken = New-Token
  $adminToken = New-Token
  $content = Get-Content ".env" | ForEach-Object {
    if ($_ -match '^LUMINOR_OPERATOR_TOKEN=') { "LUMINOR_OPERATOR_TOKEN=$operatorToken" }
    elseif ($_ -match '^LUMINOR_ADMIN_TOKEN=') { "LUMINOR_ADMIN_TOKEN=$adminToken" }
    else { $_ }
  }
  $content | Set-Content ".env"
  Write-Host ".env criado com tokens operacional e administrativo aleatorios." -ForegroundColor Yellow
} else {
  Write-Host ".env existente preservado."
}

New-Item -ItemType Directory -Force -Path data, backups | Out-Null

Write-Host "Aplicando migracoes..."
npm run db:migrate
if ($LASTEXITCODE -ne 0) { throw "Migracao falhou." }

if (-not $SkipTests) {
  Write-Host "Validando tipos..."
  npm run typecheck
  if ($LASTEXITCODE -ne 0) { throw "Typecheck falhou." }
  Write-Host "Executando testes..."
  npm test
  if ($LASTEXITCODE -ne 0) { throw "Testes falharam." }
}

Write-Host ""
Write-Host "Instalacao concluida." -ForegroundColor Green
Write-Host "Proximo passo: configure o Codex para iniciar o MCP com 'npm run mcp'."
Write-Host "API local: npm run api  (http://127.0.0.1:4780)"
