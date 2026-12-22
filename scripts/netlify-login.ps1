#requires -Version 5.1
<#
.SYNOPSIS
  Conecta a conta Netlify ao Luminor sem expor o token no chat.
.DESCRIPTION
  Abre a página de Personal Access Tokens, pede o token em modo seguro,
  valida na API do Netlify e grava em .env (ignorado pelo git).
#>
[CmdletBinding()]
param([switch]$SkipBrowser)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $root ".env"

Write-Host "== Conexao com o Netlify ==" -ForegroundColor Cyan
if (-not $SkipBrowser) {
  Start-Process "https://app.netlify.com/user/applications#personal-access-tokens"
  Write-Host "Faça login e crie um Personal Access Token na pagina aberta."
}

$secure = Read-Host -AsSecureString "Cole o token do Netlify (nao sera exibido)"
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
  $token = [Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
}
if (-not $token -or $token.Length -lt 20) { throw "Token vazio ou invalido." }

Write-Host "Validando token na API do Netlify..."
$headers = @{ Authorization = "Bearer $token" }
$sites = Invoke-RestMethod -Uri "https://api.netlify.com/api/v1/sites" -Headers $headers -Method Get
Write-Host "Token valido. Sites acessiveis: $($sites.Count)" -ForegroundColor Green

if (-not (Test-Path $envFile)) { Copy-Item (Join-Path $root ".env.example") $envFile }
$lines = Get-Content $envFile | Where-Object { $_ -notmatch '^NETLIFY_AUTH_TOKEN=' }
$lines += "NETLIFY_AUTH_TOKEN=$token"
$lines | Set-Content $envFile

Write-Host "Token salvo em .env local (nao versionado)." -ForegroundColor Green
Write-Host "Reinicie a API/MCP para carregar a credencial."
