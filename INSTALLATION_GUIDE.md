# INSTALLATION_GUIDE.md

Instalação completa e reproduzível do Luminor Sales Autopilot em Windows 11.

## Pré-requisitos

| Item | Verificação |
| --- | --- |
| Node.js >= 22 | `node --version` |
| npm | `npm --version` |
| Git | `git --version` |
| Chrome/Edge | `npm run doctor` |
| Codex com MCP | configuração do cliente |

## Instalação automatizada

```powershell
git clone https://github.com/rafaelvalquer/Luminor-Sales-Autopilot.git
cd Luminor-Sales-Autopilot
npm run install:app
```

O que o instalador faz (`scripts/install.ps1`):

1. valida Node >= 22;
2. `npm ci` na raiz;
3. `npm ci` na Site Factory (`site-factory/`);
4. `npm ci` + build do dashboard (`dashboard/`);
5. detecta Chrome/Edge e grava `WHATSAPP_CHROMIUM_PATH` quando possível;
6. cria `.env` a partir de `.env.example` com tokens operacional e administrativo aleatórios;
7. aplica migrações no SQLite;
8. gera `data/codex-mcp-config.json`;
9. roda typecheck e testes.

Opções: `-SkipInstall`, `-SkipSiteFactory`, `-SkipDashboard`, `-SkipTests`, `-SkipChromium`.

## Instalação manual (equivalente)

```powershell
npm ci
npm --prefix site-factory ci
npm --prefix dashboard ci
npm --prefix dashboard run build
Copy-Item .env.example .env
npm run db:migrate
npm run typecheck
npm test
```

## Configuração do `.env`

```env
LUMINOR_ENV=development
LUMINOR_DB_PATH=data/luminor.db
LUMINOR_API_HOST=127.0.0.1
LUMINOR_API_PORT=4780
LUMINOR_OPERATOR_TOKEN=<token operacional>
LUMINOR_ADMIN_TOKEN=<token administrativo>
PIX_KEY_TYPE=PHONE
PIX_KEY=<chave PIX local>
SITE_PRICE_CENTS=29700
INITIAL_PAYMENT_CENTS=14850
FINAL_PAYMENT_CENTS=14850
ANNUAL_RENEWAL_CENTS=9900
WHATSAPP_ENABLED=true
WHATSAPP_CHROMIUM_PATH=C:\Program Files\Google\Chrome\Application\chrome.exe
# NETLIFY_AUTH_TOKEN= (use npm run netlify:login)
```

Nunca versione o `.env`.

## Conexões externas

- **Netlify**: `npm run netlify:login` → abre a página de tokens, valida e grava no `.env`.
- **WhatsApp**: com `WHATSAPP_ENABLED=true`, inicie os serviços e escaneie o QR em
  `/connect/whatsapp` (link temporário gerado pelo Codex/painel).
- **Google Places** (opcional): `GOOGLE_PLACES_API_KEY` no `.env`.

## Serviços

```powershell
npm run app:start   # API + WhatsApp (se habilitado)
npm run app:stop
npm run doctor      # diagnóstico
npm run backup      # backup consistente
```

O dashboard fica disponível em `http://127.0.0.1:4780` após o build.

## Configuração do Codex (MCP)

Use `data/codex-mcp-config.json`:

```json
{
  "mcpServers": {
    "luminor": {
      "command": "node",
      "args": ["--import", "tsx", "D:/Projetos/Luminor-Sales-Autopilot/src/mcp/stdio.ts"],
      "env": { "LUMINOR_DB_PATH": "D:/Projetos/Luminor-Sales-Autopilot/data/luminor.db" }
    }
  }
}
```

## Validação da instalação

```powershell
npm run typecheck
npm test
npm run doctor
npm run site:references
npm run site:screenshots
npm run site:lighthouse
```

## Troubleshooting

| Sintoma | Causa provável | Ação |
| --- | --- | --- |
| `better-sqlite3` não instala | sem prebuild para a versão do Node | use Node LTS suportado |
| WhatsApp não inicia | Chrome ausente / caminho inválido | instale Chrome ou defina `WHATSAPP_CHROMIUM_PATH` |
| API 401/503 | tokens ausentes | confira `.env` e reinicie |
| Dashboard em branco | `dashboard/dist` não construído | `npm --prefix dashboard run build` |
| Netlify 401 | token inválido/expirado | `npm run netlify:login` |
| PIX ausente | chave não configurada | painel ou `PIX_KEY` no `.env` |
