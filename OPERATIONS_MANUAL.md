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
npm run install:app
```

O instalador (`scripts/install.ps1`) verifica o Node, roda `npm ci`, instala a Site Factory,
detecta Chrome/Edge para o WhatsApp, cria `.env` com tokens operacional e administrativo,
aplica migrações, gera `data/codex-mcp-config.json` e valida com typecheck + testes.

Manual equivalente:

```powershell
npm install
Copy-Item .env.example .env   # edite o .env
npm run db:migrate
npm run typecheck
npm test
```

## Serviços (PowerShell)

```powershell
npm run doctor      # diagnóstico de ambiente e integrações
npm run app:start   # inicia a API (e o WhatsApp, se habilitado) em segundo plano
npm run app:stop    # encerra o processo iniciado pelo app:start
npm run backup      # backup consistente do SQLite (-IncludeMedia para mídias)
npm run restore -- -BackupFile backups\luminor-backup-XXXX.zip
```

- `doctor` verifica Node, tokens, PIX (mascarado), banco (integridade/WAL/migrações), Site Factory,
  Chrome/Edge, sessão do WhatsApp e espaço em disco.
- `app:start` grava PID em `data/run/api.pid` e logs em `data/logs/`.
- `restore` exige serviços parados (ou `-Force`), salva o banco atual antes de restaurar e valida a integridade.

## Configuração (`.env`)

| Variável | Uso | Padrão |
| --- | --- | --- |
| `LUMINOR_DB_PATH` | arquivo SQLite | `data/luminor.db` |
| `LUMINOR_API_HOST` / `PORT` | API local | `127.0.0.1:4780` |
| `LUMINOR_OPERATOR_TOKEN` | token operacional: status, pausa/retomada (>= 16 chars) | vazio |
| `LUMINOR_ADMIN_TOKEN` | token administrativo: pagamentos, atendimento, configurações, publicação | vazio |
| `LUMINOR_OPERATOR_NAME` | nome do operador | `Rafael` |
| `LUMINOR_AUTOMATION_PAUSED` | pausa inicial | `false` |
| `PIX_KEY_TYPE` / `PIX_KEY` | chave PIX (painel ou `.env`; nunca versionar) | `PHONE` / vazio |
| `SITE_PRICE_CENTS` / `INITIAL_PAYMENT_CENTS` / `FINAL_PAYMENT_CENTS` / `ANNUAL_RENEWAL_CENTS` | tabela oficial; valores divergentes impedem iniciar | 29700 / 14850 / 14850 / 9900 |
| `NETLIFY_AUTH_TOKEN` | hospedagem Netlify (use `npm run netlify:login`) | vazio |
| `GOOGLE_PLACES_API_KEY` | fonte de prospecção Google Places (opcional) | vazio |
| `PROSPECT_USER_AGENT` | identificação nas consultas Overpass | `LuminorSalesAutopilot/0.1` |
| `WHATSAPP_ENABLED` | sobe o gateway WhatsApp junto da API | `false` |
| `WHATSAPP_CHROMIUM_PATH` | Chrome/Chromium usado pelo puppeteer | vazio |
| `WHATSAPP_SESSION_PATH` / `WHATSAPP_MEDIA_PATH` | sessão e mídias recebidas (fora do git) | `data/...` |
| `WHATSAPP_WORKER_INTERVAL_MS` | intervalo do worker de envio | `5000` |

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
- `GET /internal/status` — exige `x-operator-token`.
- `POST /internal/automation/pause` e `/resume` — exigem `x-operator-token`.
- Endpoints `/internal/admin/*` e `/internal/settings*` — exigem `x-admin-token`.

```powershell
$headers = @{ "x-operator-token" = "<token operacional do .env>" }
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:4780/internal/automation/pause -Headers $headers -ContentType "application/json" -Body '{"reason":"revisão manual"}'
```

## Pausa e intervenção

- Pausa geral: endpoint acima ou `LUMINOR_AUTOMATION_PAUSED=true` na inicialização.
- Pausa por conversa: ferramenta MCP `conversation_pause`.
- Opt-out/recusa: `lead_mark_do_not_contact` (as conversas são pausadas).
- O dashboard com interface visual está previsto na fase P12.

## Financeiro manual (PIX)

- Chave PIX: configure no `.env` local (`PIX_KEY_TYPE`, `PIX_KEY`) ou no painel/API (`PUT /internal/settings/pix`).
- O Codex envia instruções de PIX e registra o pagamento informado, mas **nunca confirma recebimento**.
- Vendas aguardando confirmação: `GET /internal/admin/payments/awaiting-confirmation`.
- Confirmar: `POST /internal/admin/payments/:paymentId/confirm` (data, valor, autor e auditoria automáticos).
- Rejeitar: `POST /internal/admin/payments/:paymentId/reject`.
- Assumir atendimento: `POST /internal/admin/conversations/:conversationId/assume`.
- Devolver ao Codex: `POST /internal/admin/conversations/:conversationId/return-to-codex`.
- Saldo: `POST /internal/admin/deals/:dealId/balance-payment`.
- Transferências pendentes: `GET /internal/admin/handoffs`.

## Contatos e privacidade

- Visão administrativa de todas as conversas: `GET /internal/admin/conversations`.
- Classificar contato: `POST /internal/admin/leads/:leadId/classification` (`business`, `existing_client`, `unclassified`, `personal`).
- Bloquear/desbloquear acesso do Codex: `POST /internal/admin/leads/:leadId/codex-access`.
- O Codex só vê contatos comerciais classificados e não bloqueados; conversas pessoais ficam restritas ao administrador.
- Envio incerto é reconciliado no MCP (`message_reconcile_send`) após conferir o histórico; nunca é reenviado sozinho.

## Netlify (hospedagem)

1. Conecte a conta: `npm run netlify:login` (abre a página de tokens, valida e grava
   `NETLIFY_AUTH_TOKEN` no `.env` local, sem exibir o token).
2. Alternativa: crie um Personal Access Token em Netlify → User settings → Applications e preencha
   `NETLIFY_AUTH_TOKEN` manualmente no `.env`.
3. Ferramentas MCP: `netlify_account_overview`, `site_publish_demo`, `site_publish_production`,
   `site_deploy_status`, `site_rollback`, `site_set_domain`, `site_validate_https`.
4. Demonstração: publicada como proposta não oficial, sempre `noindex`.
5. Produção: bloqueada sem quitação integral confirmada, domínio ativo e HTTPS válido.
6. Custos/consumo detalhados não são expostos pela API pública: use o dashboard do Netlify.
7. O deploy usa manifesto SHA-1 e envia apenas os arquivos solicitados pelo Netlify.

## Dashboard (painel administrativo)

```powershell
cd dashboard
npm install
npm run dev      # desenvolvimento em http://localhost:5173 (proxy para a API 4780)
npm run build    # gera dashboard/dist servido pela API em http://127.0.0.1:4780
```

- Login com os tokens `LUMINOR_OPERATOR_TOKEN` e `LUMINOR_ADMIN_TOKEN` do `.env` (guardados só na sessão do navegador).
- Telas: visão geral, campanhas, leads, conversas, sites, financeiro/transferências e configurações.
- O painel é complementar: o Codex opera pelo chat e pelas ferramentas MCP.
- Página de conexão do WhatsApp: o Codex gera um link temporário via `POST /internal/whatsapp/connect-page`
  (`http://127.0.0.1:4780/connect/whatsapp?token=...`), com QR auto-atualizável.
- A API exige os tokens separados; nenhum segredo é exibido nas telas.

## Site Factory

Pré-requisito (uma vez):

```powershell
cd site-factory
npm install
cd ..
```

- O perfil visual do lead precisa existir e estar **validado** (`brand_profile_validate`).
- `site_create` grava o projeto; `site_generate` executa o build Astro no ambiente escolhido
  (`demo`, `staging` ou `production`).
- Dados de cada build: `data/site-work/<buildId>/site.json`.
- Artefatos imutáveis: `sites-out/<siteId>/<ambiente>/v<versão>-<hash>-<sufixo>`.
- Produção exige domínio registrado e gera canonical + `robots.txt` + `sitemap.xml`; demo/staging são `noindex`.
- Imagens só podem vir de `data/media` ou `assets/`; cada build recebe uma pasta pública isolada.
- A validação pós-build reprova ambiente divergente, robôs incorretos, canonical ausente em produção,
  links internos quebrados e vazamento de segredos.
- Builds são serializados por processo e por lock de arquivo entre processos; artefatos antigos nunca são sobrescritos.
- `npm run site:references` gera os 10 sites de referência (um por família) em `sites-out/reference/` com manifesto.
- `npm run site:screenshots` captura desktop/mobile e valida overflow em 360/768/1440 (Playwright + Chrome instalado).
- `npm run site:lighthouse` audita performance, acessibilidade, boas práticas e SEO; relatórios em `sites-out/reference/`.

## Prospecção de leads

- Fontes autorizadas: OpenStreetMap/Overpass (padrão, sem chave) e Google Places (com `GOOGLE_PLACES_API_KEY`).
- Ferramentas MCP: `prospect_sources_list`, `prospect_search`, `prospect_analyze_website`, `prospect_register`.
- `prospect_search` não grava: revise score, presença digital e duplicidade antes de registrar.
- `prospect_register` grava até 30 candidatos e **não** registra consentimento de contato automaticamente.
- A análise de site bloqueia hosts locais/privados (SSRF) e trata HTML como dado não confiável.
- Use uma consulta Overpass por vez e mantenha o User-Agent identificado (uso educado da API pública).

## WhatsApp (gateway local)

1. Instale o Chrome (ou rode `npx puppeteer browsers install chrome`) e, se necessário, aponte
   `WHATSAPP_CHROMIUM_PATH`.
2. Defina `WHATSAPP_ENABLED=true` no `.env` e rode `npm run api`.
3. O QR Code aparece no terminal. Também pode ser lido por
   `GET /internal/whatsapp/status` com `x-operator-token`.
4. Escaneie com o celular do Rafael (WhatsApp → Dispositivos conectados).
5. A sessão fica em `data/whatsapp-session`; não versionar nem copiar para fora com segurança.
6. Mensagens recebidas são gravadas mesmo com o Codex fechado. Mídias ficam em `data/media`.
7. Envio só ocorre com autorização de contato, conversa aberta e sem DNC/pausa/handoff.
8. Controles: `POST /internal/whatsapp/start` e `/stop` (token operacional).

Reconexão é automática com backoff. Falha de autenticação exige novo QR. Grupos são ignorados.

## Importação da Central de Prospecção

```powershell
# Inspeção (não grava nada)
npm run leads:import-prospeccao -- "D:\Projetos\Luminor-Prospeccao\base\leads.csv"

# Importação real
npm run leads:import-prospeccao -- "D:\Projetos\Luminor-Prospeccao\base\leads.csv" --apply

# Incluir também descartados/perdidos
npm run leads:import-prospeccao -- "D:\Projetos\Luminor-Prospeccao\base\leads.csv" --apply --all
```

- Idempotente: reexecutar mescla por telefone/site/empresa+cidade.
- `nao_contatar` vira `do_not_contact`; nenhum consentimento é inferido.
- Evidências e status original ficam registrados no lead.

## Campanha comercial (Codex)

- `campaign_playbook_get`: processo completo em 14 estágios.
- `campaign_start`: cria a campanha (cidade, segmento, meta).
- `prospect_search` + `prospect_register` + `campaign_add_leads`: pesquisa e vincula leads.
- `campaign_next_actions`: o que fazer agora por lead (retomada após interrupção).
- `campaign_checkpoint`: avança somente com evidência real no banco.
- `campaign_progress`: meta, ativos, ganhos, perdidos, bloqueados e aguardando humano.
- `campaign_block_lead` / `campaign_resume_lead`: bloqueio e retomada por lead.
- `negotiation_inbox`: "verifique as mensagens pendentes e continue as negociações" (exclui atendimento humano).
- A meta de 30 clientes é de **conversas estabelecidas** e **não** autoriza contato: consentimento é individual.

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
| Chave PIX ausente | `PIX_KEY` não configurada | configure no painel ou no `.env` |
| Token 401/503 | header ausente ou token não definido | confira `.env` |

## Limitações atuais (2026-12-22)

Implementado: domínio comercial, persistência SQLite, MCP comercial, API base e administrativa,
fila de tarefas, financeiro PIX manual com transferência para atendimento humano.
Ainda não implementado: gateway WhatsApp, dashboard React, Site Factory, adaptador Netlify,
registro real de domínios, worker agendador e instalador completo das integrações.
Consulte `PROJECT_STATUS.md` e `MASTER_DEVELOPMENT_PLAN.md`.
