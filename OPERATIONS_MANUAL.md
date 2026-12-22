# OPERATIONS_MANUAL.md

Manual de instalação e operação local do Luminor Sales Autopilot (Windows 11).

## Pré-requisitos

- Windows 11, PowerShell 5.1+.
- Node.js LTS **>= 22** e npm.
- Git.
- Codex com suporte a servidores MCP (stdio).

## Instalação

```powershell
git clone https://github.com/rafaelvalquer/Luminor-Sales-Autopilot.git
cd Luminor-Sales-Autopilot
powershell -ExecutionPolicy Bypass -File .\scripts\install.ps1
```

O instalador verifica o Node, roda `npm install`, cria `.env` a partir de `.env.example` com um
`LUMINOR_INTERNAL_TOKEN` aleatório, cria `data/`, aplica migrações, roda typecheck e testes.

Manual equivalente:

```powershell
npm install
Copy-Item .env.example .env   # edite o .env
npm run db:migrate
npm run typecheck
npm test
```

## Configuração (`.env`)

| Variável | Uso | Padrão |
| --- | --- | --- |
| `LUMINOR_DB_PATH` | arquivo SQLite | `data/luminor.db` |
| `LUMINOR_API_HOST` / `PORT` | API local | `127.0.0.1:4780` |
| `LUMINOR_INTERNAL_TOKEN` | token dos endpoints internos (>= 16 chars) | vazio |
| `LUMINOR_OPERATOR_NAME` | nome do operador | `Rafael` |
| `LUMINOR_AUTOMATION_PAUSED` | pausa inicial | `false` |
| `ASAAS_API_KEY` | gateway financeiro (fase P8) | vazio |
| `NETLIFY_AUTH_TOKEN` | hospedagem (fase P9) | vazio |

Nunca versione o `.env`. Segredos adicionais entram nas fases das integrações.

## Conectar o Codex ao MCP

```json
{
  "mcpServers": {
    "luminor": {
      "command": "node",
      "args": ["--import", "tsx", "D:/Projetos/Luminor-Sales-Autopilot/src/mcp/stdio.ts"],
      "env": {
        "LUMINOR_DB_PATH": "D:/Projetos/Luminor-Sales-Autopilot/data/luminor.db"
      }
    }
  }
}
```

Ao abrir, o Codex deve chamar `system_health` e `business_rules_get` antes de negociar.

## Rodar a API local

```powershell
npm run api
```

- `GET /health` — público, estado básico.
- `GET /internal/status` — exige `x-internal-token`.
- `POST /internal/automation/pause` e `/resume` — pausa/retomada geral.

```powershell
$headers = @{ "x-internal-token" = "<token do .env>" }
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:4780/internal/automation/pause -Headers $headers -ContentType "application/json" -Body '{"reason":"revisão manual"}'
```

## Pausa e intervenção

- Pausa geral: endpoint acima ou `LUMINOR_AUTOMATION_PAUSED=true` na inicialização.
- Pausa por conversa: ferramenta MCP `conversation_pause`.
- Opt-out/recusa: `lead_mark_do_not_contact` (as conversas são pausadas).
- O dashboard com interface visual está previsto na fase P12.

## Banco de dados e backups

- Banco único em `data/luminor.db` (WAL: também `-wal`/`-shm`).
- MCP, API e worker podem rodar ao mesmo tempo no mesmo arquivo.
- Backup consistente: **pare os processos** e copie `data/luminor.db` (+ `-wal`/`-shm`), ou use a
  ferramenta de backup do SQLite (planejada em P14).
- Restauração: pare os processos, substitua o arquivo, inicie com `npm run db:migrate`.

## Logs e diagnóstico

- Logs via Pino; no MCP eles vão para stderr (stdout é reservado ao protocolo).
- Auditoria: ferramenta MCP `audit_log` → `audit_list`, ou consulte a tabela `audit_log`.
- Saúde: ferramenta `system_health` e `GET /health`.
- Fila presa: `task_list` com status `failed`; corrija a causa e reenfileire a ação.

## Problemas comuns

| Sintoma | Causa provável | Ação |
| --- | --- | --- |
| MCP não inicia | caminho errado do `tsx`/repo | use caminho absoluto no config |
| `SQLITE_BUSY` | outro processo escrevendo | aguarde; busy_timeout de 5s já configurado |
| Envio bloqueado | sem consentimento, pausa ou DNC | verifique o lead/conversa antes de insistir |
| Cobrança indisponível | Asaas não configurado | fase P8; configure as chaves |
| Token 401/503 | header ausente ou token não definido | confira `.env` |

## Limitações atuais (2026-12-22)

Implementado: domínio comercial, persistência SQLite, MCP (30 ferramentas), API base, fila de tarefas.
Ainda não implementado: gateway WhatsApp, dashboard, Site Factory, adaptadores reais Asaas/Netlify,
registro de domínios, worker agendador e instalador completo das integrações.
Consulte `PROJECT_STATUS.md` e `MASTER_DEVELOPMENT_PLAN.md`.
