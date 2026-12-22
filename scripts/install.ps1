#requires -Version 5.1
<#
.SYNOPSIS
  Instalação local do Luminor Sales Autopilot em Windows.
.DESCRIPTION
  Verifica Node.js >= 22, instala dependências (npm ci), instala a Site Factory,
  detecta Chrome/Edge, cria .env com tokens aleatórios, aplica migrações,
  gera o snippet de configuração MCP e valida o projeto.
.PARAMETER SkipInstall
  Não roda npm ci.
.PARAMETER SkipSiteFactory
  Não instala as dependências Astro da fábrica.
.PARAMETER SkipTests
  Não roda typecheck/testes ao final.
.PARAMETER SkipChromium
  Não tenta detectar navegador para o WhatsApp.
#>
[CmdletBinding()]
param(
  [switch]$SkipInstall,
  [switch]$SkipSiteFactory,
  [switch]$SkipDashboard,
  [switch]$SkipTests,
  [switch]$SkipChromium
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
  Write-Host "Instalando dependencias do nucleo..."
  if (Test-Path "package-lock.json") {
    npm ci --no-audit --no-fund
  } else {
    npm install --no-audit --no-fund
  }
  if ($LASTEXITCODE -ne 0) { throw "Falha ao instalar dependencias do nucleo." }
}

if (-not $SkipSiteFactory) {
  Write-Host "Instalando dependencias da Site Factory..."
  Push-Location "site-factory"
  try {
    if (Test-Path "package-lock.json") { npm ci --no-audit --no-fund } else { npm install --no-audit --no-fund }
    if ($LASTEXITCODE -ne 0) { throw "Falha ao instalar dependencias da Site Factory." }
  } finally {
    Pop-Location
  }
}

if (-not $SkipDashboard) {
  Write-Host "Instalando e compilando o dashboard..."
  Push-Location "dashboard"
  try {
    if (Test-Path "package-lock.json") { npm ci --no-audit --no-fund } else { npm install --no-audit --no-fund }
    if ($LASTEXITCODE -ne 0) { throw "Falha ao instalar dependencias do dashboard." }
    npm run build
    if ($LASTEXITCODE -ne 0) { throw "Falha ao compilar o dashboard." }
  } finally {
    Pop-Location
  }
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

if (-not $SkipChromium) {
  $chromium = @(
    "C:\Program Files\Google\Chrome\Application\chrome.exe",
    "C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe",
    "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    "C:\Program Files\Microsoft\Edge\Application\msedge.exe"
  ) | Where-Object { Test-Path $_ } | Select-Object -First 1

  if ($chromium) {
    $envContent = Get-Content ".env"
    if (-not ($envContent | Where-Object { $_ -match '^WHATSAPP_CHROMIUM_PATH=' })) {
      $envContent += "WHATSAPP_CHROMIUM_PATH=$chromium"
      $envContent | Set-Content ".env"
      Write-Host "Navegador para WhatsApp: $chromium" -ForegroundColor Green
    }
  } else {
    Write-Host "Chrome/Edge nao encontrado. Instale um navegador ou defina WHATSAPP_CHROMIUM_PATH." -ForegroundColor Yellow
  }
}

New-Item -ItemType Directory -Force -Path data, backups | Out-Null

Write-Host "Aplicando migracoes..."
npm run db:migrate
if ($LASTEXITCODE -ne 0) { throw "Migracao falhou." }

# Snippet de configuração MCP com caminhos absolutos desta máquina.
$mcpConfig = @{
  mcpServers = @{
    luminor = @{
      command = "node"
      args = @("--import", "tsx", (Join-Path $root "src\mcp\stdio.ts"))
      env = @{
        LUMINOR_DB_PATH = (Join-Path $root "data\luminor.db")
        DOTENV_CONFIG_PATH = (Join-Path $root ".env")
      }
    }
  }
}
$mcpPath = Join-Path $root "data\codex-mcp-config.json"
$mcpConfig | ConvertTo-Json -Depth 6 | Set-Content $mcpPath
Write-Host "Config MCP gerada em: $mcpPath" -ForegroundColor Green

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
Write-Host "Proximos passos:"
Write-Host "  1. Configure a chave PIX no painel ou no .env."
Write-Host "  2. Opcional: npm run netlify:login"
Write-Host "  3. Inicie: npm run app:start   (diagnostico: npm run doctor)"
Write-Host "  4. Aponte o Codex para o servidor MCP: $mcpPath"
