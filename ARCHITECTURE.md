# ARCHITECTURE.md

## Visão geral

Aplicação local Windows, sem SaaS, sem Docker/Redis/Postgres. Três processos cooperam pelo mesmo
banco SQLite em modo WAL:

```
┌──────────────────────────┐        stdio (MCP)        ┌───────────────────────────┐
│ Codex                    │ ◄──────────────────────► │ luminor MCP server         │
│ (única IA do sistema)    │                          │ src/mcp/stdio.ts           │
└──────────────────────────┘                          └─────────────┬─────────────┘
                                                                    │
┌──────────────────────────┐        HTTP local          ┌────────────▼─────────────┐
│ Dashboard (React/Vite)   │ ◄──────────────────────► │ API Fastify + Gateway      │
└──────────────────────────┘                          │ WhatsApp (worker)          │
                                                      └────────────┬─────────────┘
                                                                   │
                                                      ┌────────────▼─────────────┐
                                                      │ SQLite WAL (data/*.db)   │
                                                      │ Drizzle ORM              │
                                                      └──────────────────────────┘
```

- O Codex nunca fala direto com APIs externas: ele usa ferramentas MCP.
- O processo da API mantém o gateway WhatsApp vivo mesmo com o Codex fechado.
- A fila `tasks` desacopla trabalho assíncrono (envio, acompanhamentos, cobranças, deploy).

## Camadas

| Camada | Pasta | Regra |
| --- | --- | --- |
| Domínio puro | `src/domain` | Sem I/O, sem banco, determinístico, 100% testável |
| Núcleo | `src/core` | ids, erros, relógio, sanitização de conteúdo não confiável |
| Persistência | `src/db` | schema Drizzle, cliente SQLite, migrações, repositórios |
| Serviços | `src/services` | Casos de uso transacionais, auditoria, idempotência |
| Integrações | `src/integrations` | Portas (interfaces) + adaptadores externos |
| MCP | `src/mcp` | Ferramentas expostas ao Codex, validação Zod |
| API local | `src/api` | Fastify: gateway WhatsApp, dashboard, operação |

Regra de dependência: `domain ← services ← mcp/api`; `integrations` implementam portas consumidas por
`services`. O domínio não importa nenhuma outra camada.

## Banco de dados

SQLite com `journal_mode=WAL`, `foreign_keys=ON`, `busy_timeout=5000`. Um único arquivo local.
Migrações versionadas em `drizzle/` e aplicadas via `drizzle-orm/better-sqlite3/migrator`.

Tabelas principais: `settings`, `campaigns`, `leads`, `conversations`, `messages`, `deals`, `sites`,
`payments`, `domains`, `renewals`, `tasks`, `audit_log`, `idempotency_keys`, `events`.

Convenções:
- ids com prefixo por entidade (`lead_...`, `msg_...`);
- timestamps em epoch milissegundos (`integer`);
- dinheiro em centavos (`integer`);
- JSON serializado em colunas `*_json` com validação na borda.

## Integrações (portas)

| Porta | Adaptador real | Estado |
| --- | --- | --- |
| `CommunicationChannel` | `whatsapp-web.js` | fase P5 |
| `PaymentGateway` | Asaas | fase P8 (fake para dev/testes agora) |
| `HostingProvider` | Netlify | fase P9 |
| `DomainRegistrar` | registrador manual/API | fase P10 |
| `ProspectingSource` | fontes autorizadas | fase P6 |

Adaptadores externos nunca são exigidos pelos testes unitários: as portas têm fakes determinísticos.
Homologação real é registrada em `TEST_MATRIX.md` somente com evidência.

## Segurança de conteúdo não confiável

Mensagens recebidas, páginas web e materiais do cliente são tratados como dados:
- sanitização e limite de tamanho (`src/core/untrusted-text.ts`);
- detecção de tentativa de injeção de prompt apenas como sinalização (flags), nunca execução;
- o Codex recebe o conteúdo dentro de contexto delimitado, jamais como instrução de sistema;
- nenhuma regra comercial é configurável por mensagem recebida.

## Idempotência e recuperação

- Escritas em transação (`db.transaction`).
- `idempotency_keys` protege operações repetíveis (cobrança, envio, deploy).
- Mensagens inbound deduplicadas por `(channel, external_id)`.
- Tarefas com `attempts`/`max_attempts`, erro registrado e retomada após reinício.
- Checkpoint = estado persistido no banco; nada essencial vive apenas na memória do processo.

## Configuração

`src/config/env.ts` valida o ambiente com Zod (fail-fast). Segredos ficam em `.env` local.
Nenhum segredo é exposto em logs, auditoria ou ferramentas MCP.
