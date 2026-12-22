# Luminor Sales Autopilot

Automação comercial local da **Luminor Software**, operada pelo **Codex** via MCP.
Não é um SaaS: é uma ferramenta interna, local, em Windows, com memória persistente e regras
comerciais rígidas.

## O que o sistema faz

- Mantém CRM, conversas, leads, negócios, pagamentos, domínios e renovações em SQLite.
- Expõe ferramentas MCP para o Codex pesquisar, negociar, vender e entregar sites.
- Continua recebendo mensagens e registrando tarefas quando o Codex está fechado (gateway).
- Impõe regras comerciais: R$ 297,00 no primeiro ano, entrada + saldo de R$ 148,50, renovação de
  R$ 99,00, sem descontos, publicação definitiva só após quitação confirmada manualmente pelo Rafael.

## Stack

Node.js LTS + TypeScript, Fastify, MCP TypeScript SDK, SQLite (WAL) + Drizzle ORM, Zod, Pino,
WhatsApp via whatsapp-web.js, Vitest. Astro/Tailwind (Site Factory) e React/Vite (dashboard)
entram nas fases seguintes.

## Início rápido

```powershell
npm install
Copy-Item .env.example .env   # configure o token interno
npm run db:migrate
npm run typecheck
npm test
npm run mcp                  # servidor MCP via stdio para o Codex
npm run api                  # API local em 127.0.0.1:4780
cd site-factory; npm install  # dependências da fábrica de sites (uma vez)
```

Instalação automatizada: `powershell -ExecutionPolicy Bypass -File .\scripts\install.ps1`.

## Estado atual

Fases **P0–P3 concluídas**, **P4 base**, **P5 (WhatsApp, núcleo)**, **P6 (prospecção real)**,
**P7/P15 (Brand Intelligence + Site Factory + biblioteca visual com 51 variações)**,
**P8 (Netlify, homologado em demo)**, **P11 (playbook de campanha)** e
**P12 (dashboard administrativo)** implementados, além do núcleo financeiro **PIX manual**.
Código real e testado: domínio comercial, persistência SQLite, fila de tarefas com lease,
72 ferramentas MCP, gateway WhatsApp com outbox e página local de QR, prospecção em fontes
autorizadas, geração de sites Astro com build real, publicação Netlify, dashboard React e API
operacional/administrativa.
Ainda pendentes: homologação integrada de campanha com meta de 30 conversas, sessão real do
WhatsApp, piloto real de 5 empresas e registro real de domínios.

Detalhes e bloqueios externos em `PROJECT_STATUS.md` e `MASTER_DEVELOPMENT_PLAN.md`.

## Documentação

| Documento | Conteúdo |
| --- | --- |
| `AGENTS.md` | Instruções permanentes para sessões do Codex |
| `MASTER_DEVELOPMENT_PLAN.md` | Fases P0–P19 |
| `PROJECT_STATUS.md` | Estado real, próximos passos, bloqueios |
| `ARCHITECTURE.md` | Processos, camadas e fluxo de dados |
| `BUSINESS_RULES.md` | Regras comerciais definitivas |
| `SALES_PLAYBOOK.md` | Conduta comercial e objeções |
| `SECURITY.md` | Modelo de ameaça e controles |
| `OPERATIONS_MANUAL.md` | Instalação, operação, backup, troubleshooting |
| `TEST_MATRIX.md` | Cobertura automatizada e homologações pendentes |

## Aviso

O conector de WhatsApp previsto é **não oficial** e deve ser usado somente com autorização e dentro
das regras aplicáveis, sem evasão de restrições ou disparos não solicitados. O sistema não realiza
contatos, cobranças ou publicações reais sem autorização de produção.
