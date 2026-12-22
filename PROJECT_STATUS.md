# PROJECT_STATUS.md

**Última atualização:** 2026-12-22
**Fase atual:** P3 concluída; P4 iniciada (API local base).
**Qualidade:** `npm run typecheck` limpo; `npm test` com 13 arquivos e 73 testes passando.

## Entregue

### P0 - Fundação
- Repositório git, TypeScript estrito (ESM), Vitest, Drizzle Kit, Pino, Zod, Fastify.
- Documentação operacional: AGENTS, MASTER_DEVELOPMENT_PLAN, BUSINESS_RULES, ARCHITECTURE, SECURITY, SALES_PLAYBOOK, OPERATIONS_MANUAL, TEST_MATRIX, README.

### P1 - Domínio comercial
- Dinheiro sempre em centavos (`src/domain/money.ts`), formatação/parse BRL.
- Regras comerciais definitivas (`src/domain/business-rules.ts`): R$ 297,00 no primeiro ano, entrada/saldo de R$ 148,50, renovação de R$ 99,00, proibição de desconto, gating de publicação.
- Máquina de estados de lead e negócio (`src/domain/pipeline.ts`).
- Lead Score 0-100 determinístico com breakdown (`src/domain/lead-score.ts`).
- Normalização de telefone BR e detecção conservadora de opt-out.

### P2 - Persistência
- SQLite com WAL, foreign keys e busy_timeout; 14 tabelas via Drizzle ORM e migração versionada em `drizzle/`.
- Serviços transacionais com trilha de auditoria (`audit_log`), eventos e idempotência (`idempotency_keys`).
- Fila de tarefas persistente com retry/backoff e dead letter.

### P3 - Núcleo MCP
- Servidor MCP via stdio (`npm run mcp`) com 30 ferramentas: sistema/regras, campanhas, leads, conversas/mensagens, tarefas, negócios, pagamentos, auditoria.
- Toda ferramenta com schema Zod, erro estruturado e auditoria via serviços.
- Teste de integração MCP com transporte em memória.

### P4 - API local (parcial)
- Fastify em `127.0.0.1`, `/health`, `/internal/status`, pausa/retomada da automação com `x-internal-token`.
- Token interno obrigatório; endpoint retorna 503 se não configurado.

## Próximos passos

1. **P5 - Gateway WhatsApp**: whatsapp-web.js, sessão/QR, recebimento com Codex fechado, worker de envio consumindo `whatsapp.send_message`, mídias, pausa manual.
2. **P6 - Prospecção**: porta `ProspectingSource`, fontes autorizadas, análise de presença digital, deduplicação e evidências.
3. **P7 - Site Factory**: Astro + Tailwind, Brand Intelligence, 10 famílias de layout, 50+ componentes.
4. **P8 - Asaas**: adaptador real da porta `PaymentGateway` (hoje só fake de teste e gateway "não configurado"), webhook autenticado.
5. **P9 - Netlify**: deploy preview/staging/produção, rollback, domínio/HTTPS.
6. **P10 - Domínios**: abstração de registrador, renovações de R$ 99,00.
7. **P12 - Dashboard** e **P13 - Worker/agendador**.
8. **P16-P19**: E2E, instalador, homologação assistida e prontidão.

## Bloqueios externos (registrados)

| Dependência | Necessário para | Estado |
| --- | --- | --- |
| Sessão WhatsApp (celular do Rafael) | P5, contatos reais | Pendente |
| `ASAAS_API_KEY` + segredo do webhook | P8, cobranças reais | Pendente |
| `NETLIFY_AUTH_TOKEN` | P9, publicação | Pendente |
| Credenciais do registrador de domínio | P10 | Pendente |
| Autorização de produção | Contatos/cobranças/publicação reais | Pendente por regra |

## Decisões técnicas registradas

- ESM + `tsx` para execução local; `tsc --noEmit` para verificação de tipos.
- `better-sqlite3` (síncrono) + Drizzle: transações simples e confiáveis em processo local; WAL permite MCP, API e worker no mesmo arquivo.
- Envio WhatsApp é feito por fila (`tasks`), não pelo processo MCP: outbox persistente e retomável.
- Confirmação de pagamento só existe na camada de serviço, chamada por webhook autenticado ou consulta autenticada ao gateway. **Não há ferramenta MCP para confirmar pagamento arbitrariamente.**
- Conteúdo externo é sanitizado e sinalizado; nunca vira instrução de sistema.
- Testes usam gateway fake e transporte MCP em memória; nenhuma homologação real é declarada.

## Operação

`AGENTS.md` contém as instruções de retomada. `TEST_MATRIX.md` lista cobertura e pendências de homologação.
