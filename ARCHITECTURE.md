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
`payments`, `domains`, `renewals`, `handoffs`, `tasks`, `audit_log`, `idempotency_keys`, `events`.

Convenções:
- ids com prefixo por entidade (`lead_...`, `msg_...`);
- timestamps em epoch milissegundos (`integer`);
- dinheiro em centavos (`integer`);
- JSON serializado em colunas `*_json` com validação na borda.

## Integrações (portas)

| Porta | Adaptador real | Estado |
| --- | --- | --- |
| `CommunicationChannel` | `whatsapp-web.js` | fase P5 |
| `HostingProvider` | Netlify | implementado (token pendente) |
| `DomainRegistrar` | registrador manual/API | fase P10 |
| `ProspectingSource` | fontes autorizadas | fase P6 |

Não existe porta de gateway financeiro: o pagamento é PIX direto para o Rafael e a confirmação é
manual (administrador), com auditoria de data, valor e autor.

Adaptadores externos nunca são exigidos pelos testes unitários: as portas têm fakes determinísticos.
Homologação real é registrada em `TEST_MATRIX.md` somente com evidência.

## Pagamentos e transferência de atendimento

```
Codex: payment_conditions_get / payment_prepare_pix_message
   → payment_instructions_sent (cria cobrança esperada, status pending)
Cliente informa pagamento / manda comprovante
   → payment_report_received
       payment.status = reported        (PAYMENT_REPORTED)
       task payment.confirm_manual      (fila persistente)
       handoff registrado + resumo      (empresa, valor, modalidade, pendências...)
       conversation.status = human     (respostas automáticas suspensas)
Rafael (API administrativa / painel)
   → confirmar (data, valor, autor, auditoria) ou rejeitar
   → devolver atendimento ao Codex ou finalizar contratação
```

O Codex não tem ferramenta de confirmação: `payments.admin*` só é exposto na API local autenticada.
A chave PIX vem do `.env` local ou do painel (`settings`), nunca do repositório.

## Gateway WhatsApp

```
WhatsApp Web (Chromium) → whatsapp-web.js → ingestão → leads/conversations/messages (SQLite)
Codex → message_queue_reply → messages(status queued) + task whatsapp.send_message
       → worker: revalida autorização/DNC/pausa/handoff → channel.sendText → markMessageSent
```

- O processo da API mantém a sessão (LocalAuth) e o worker; independente do Codex.
- Inbound é sanitizado, deduplicado por id externo e mídias ficam em `data/media` (ignorado pelo git).
- Envios pendentes são cancelados em handoff, pausa, opt-out ou DNC; o worker revalida antes de enviar.
- Grupos são ignorados. Sem mecanismos de evasão ou disparo em massa.
- Envio incerto (`unknown`) nunca é repetido sozinho: exige reconciliação.

## Privacidade de contatos

- Contato inbound desconhecido entra como `unclassified`, sem consentimento automático.
- O Codex acessa apenas `business`/`existing_client` não bloqueados; classificação e bloqueio são administrativos.
- Conversas pessoais não são expostas ao Codex nem respondidas automaticamente.
- QR/status disponíveis na API operacional; homologação real depende do celular do Rafael.

## Prospecção

```
Codex → prospect_search → ProspectingSource (OSM/Overpass ou Google Places)
      → análise do site público (HTTP, SSRF bloqueado, HTML como dado)
      → Lead Score + deduplicação
      → prospect_register → leads (SQLite; consentimento NÃO é automático)
```

- Fontes são portas (`ProspectingSource`): OSM/Overpass é real e sem chave; Google Places exige chave.
- A análise de site segue no máximo 3 redirecionamentos, sempre revalidando o host (bloqueia locais/privados).
- `prospect_search` é somente leitura; o registro é decisão explícita do Codex.

## Dashboard e página de conexão

```
dashboard (React/Vite) → /internal/admin/* (x-admin-token) e /internal/whatsapp/* (x-operator-token)
Codex → POST /internal/whatsapp/connect-page → URL /connect/whatsapp?token=<efêmero>
       → página local com QR auto-atualizável → Rafael escaneia → sessão conectada
```

- Os tokens do painel ficam em `sessionStorage`; nunca são enviados ao MCP do Codex.
- `/connect/whatsapp` usa token temporário de 30 min, sem expor o token operacional na URL.
- A API serve `dashboard/dist` e os artefatos de site (`/artifacts`) localmente.
- Em produção local, o Codex pode operar sem o dashboard; ele é complementar.

## Brand Intelligence e Site Factory

```
Codex → brand_profile_upsert (fatos com origem/confiança) → brand_profile_validate
      → site_create (família de layout + conteúdo validado)
      → site_generate
          site.json em data/site-work/<siteId>
          cópia segura de imagens (data/media | assets)
          build Astro compartilhado (site-factory/) → sites-out/<siteId>
          validação pós-build: links, noindex, segredos
```

- A fábrica é uma aplicação Astro única; cada cliente é um conjunto de dados + mídia.
- Famílias de layout são receitas de seções/variante; componentes são compartilhados.
- Sem material autorizado, usa-se composição gráfica com a marca — nunca fotos falsas.
- Depoimentos só existem quando fornecidos com fonte; nada é inventado.
- O perfil visual é versionado e qualquer alteração volta para `draft` até nova validação.

## Netlify (hospedagem)

```
site_generate → sites-out/<siteId>
site_publish_demo → HostingProvider (Netlify API): cria/reutiliza site → deploy por digest
                  → previewUrl (noindex, proposta não oficial)
site_publish_production → gating: quitação confirmada + aprovação + domínio ativo + HTTPS
                        → deploy → produção indexável
```

- `NETLIFY_AUTH_TOKEN` vem do `.env` local (script `npm run netlify:login`); nunca versionado.
- Deploy idempotente no projeto do site; rollback restaura deploy anterior e é auditado.
- Sem token, o adaptador falha com mensagem clara; testes usam provedor fake e fetch injetado.

## Campanha comercial

```
campaign_start (cidade/segmento/meta)
  → prospect_search → prospect_register → campaign_add_leads
  → campaign_next_actions (playbook por lead)
  → brand/ site/ netlify/ whatsapp/ payment (ferramentas das fases)
  → campaign_checkpoint (só com evidência real no banco)
  → ... até handoff/closed_won ou closed_lost
negotiation_inbox → retomada das mensagens pendentes
```

- Checkpoints são persistidos por lead (`campaign_leads.checkpoint_json`) e sobrevivem a reinícios.
- O playbook tem 14 estágios; saltos e checkpoints sem evidência são recusados.
- Evidência só vale se produzida após a entrada do lead na campanha; fila do Codex exclui atendimento humano e respeita bloqueios.
- A meta de oportunidades não substitui consentimento individual de contato.

## Ambientes e isolamento de builds

- `demo`, `staging` e `production` geram artefatos separados e imutáveis
  (`sites-out/<siteId>/<ambiente>/v<versão>-<hash>-<sufixo>`).
- O artefato carrega `<meta name="luminor-environment">`; a validação pós-build confere.
- Demo/staging: `noindex`. Produção: canonical, `robots.txt` e `sitemap.xml`, sem noindex, exigindo domínio.
- Cada build tem `site.json` e pasta pública próprios; mídia nunca é compartilhada entre clientes.
- Builds são serializados no processo e entre processos por lock de arquivo (`.build.lock`),
  com recuperação de lock órfão.
- Manifesto SHA-1 registra cada arquivo do artefato; builds iguais são reutilizados.

## Segurança de conteúdo não confiável

Mensagens recebidas, páginas web e materiais do cliente são tratados como dados:
- sanitização e limite de tamanho (`src/core/untrusted-text.ts`);
- detecção de tentativa de injeção de prompt apenas como sinalização (flags), nunca execução;
- o Codex recebe o conteúdo dentro de contexto delimitado, jamais como instrução de sistema;
- nenhuma regra comercial é configurável por mensagem recebida.

## Idempotência e recuperação

- Escritas em transação (`db.transaction`).
- `idempotency_keys` protege operações repetíveis (cobrança esperada, envio, deploy).
- Mensagens inbound deduplicadas por `(channel, external_id)`.
- Tarefas com `attempts`/`max_attempts`, erro registrado e retomada após reinício.
- Checkpoint = estado persistido no banco; nada essencial vive apenas na memória do processo.

## Configuração

`src/config/env.ts` valida o ambiente com Zod (fail-fast). Segredos ficam em `.env` local.
Nenhum segredo é exposto em logs, auditoria ou ferramentas MCP.
