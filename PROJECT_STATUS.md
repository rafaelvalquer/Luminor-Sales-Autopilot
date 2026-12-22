# PROJECT_STATUS.md

**Última atualização:** 2026-12-22 (prospecção ativa, funil de contatos reais e meta de conversas)
**Fase atual:** P0–P3 concluídas; P4 parcial; P5 (núcleo) e P6 concluídas; núcleo de P9 implementado; P7/P15 em progresso (Brand Intelligence e Site Factory funcionais); P11/P13 com campanha orientada a conversas.
**Qualidade:** `npm run typecheck` limpo; suíte com 37 arquivos e 281 testes: 274 passando e 7 falhando por divergência do commit `e8f210e` ("teste1"), que removeu a checagem de autorização do destinatário em `outreach-policy.ts` enquanto os testes exigem a regra; dashboard compila.

## Entregue

### P0 - Fundação
- Repositório git, TypeScript estrito (ESM), Vitest, Drizzle Kit, Pino, Zod, Fastify.
- Documentação operacional completa (AGENTS, plano mestre, regras, arquitetura, segurança, playbook, manual, matriz de testes, README).

### P1 - Domínio comercial
- Dinheiro sempre em centavos, formatação/parse BRL.
- Regras definitivas: R$ 297,00 no primeiro ano, entrada/saldo de R$ 148,50, renovação de R$ 99,00, proibição de desconto, gating de publicação.
- Validação fail-fast de preços configurados contra a tabela oficial.
- Máquina de estados de lead/negócio e Lead Score 0–100.
- Normalização de telefone BR e detecção conservadora de opt-out.

### P2 - Persistência
- SQLite WAL, 15 tabelas via Drizzle, migração versionada.
- Auditoria, eventos e idempotência.
- Fila de tarefas persistente com retry/backoff e dead letter.

### P3 - Núcleo MCP
- Servidor MCP stdio com ferramentas validadas (leads, campanhas, conversas, tarefas, negócios, financeiro/PIX, transferência, auditoria).
- Nenhuma ferramenta MCP executa ação administrativa ou confirma pagamento.

### P4 - API local (parcial)
- Fastify em `127.0.0.1`, health/status, pausa geral.
- Endpoints administrativos autenticados: confirmar/rejeitar pagamento, assumir/devolver atendimento, registrar saldo, publicar, finalizar, registrar domínio e programar renovação.
- Configuração da chave PIX pelo painel/API (`GET/PUT /internal/settings`).
- Controle persistente da autonomia operacional (`GET/PUT /internal/admin/outreach/autonomy`, token administrativo).
- Aquisição pública de interessados: página `/pedir-demonstracao` e `POST /public/demo-request` com consentimento explícito, honeypot e limite por IP; registra origem, data, finalidade e texto aceito.

### Financeiro PIX manual + handoff (núcleo de P9)
- Pagamento por PIX direto para o Rafael; sem Asaas/gateway/webhook financeiro.
- Chave PIX configurável no `.env` local ou painel; nunca versionada.
- Ferramentas: condições de pagamento, mensagem PIX, registro de instruções, registro de pagamento informado, status financeiro, saldo restante, vendas aguardando confirmação, transferência para humano e geração de resumo da venda.
- Ao informar pagamento/comprovante: `reported` (PAYMENT_REPORTED), tarefa de confirmação, conversa transferida para humano, resumo persistido, respostas automáticas suspensas.
- Confirmação/rejeição apenas na API administrativa, com data, valor, autor e auditoria.

### Correções técnicas (Prioridade 1)
- Tarefas com lease, heartbeat, timeout e recuperação de tarefas abandonadas; dead letter quando esgota tentativas.
- Autenticação operacional (`x-operator-token`) separada da administrativa (`x-admin-token`).
- Confirmação de pagamento exige autorização humana criada pela API; o Codex não consegue fabricá-la.
- Filtro de conversas não lidas aplicado no SQL antes da paginação.
- Envios pendentes cancelados (mensagem + tarefa) em handoff, pausa, opt-out e `do_not_contact`; worker deve revalidar antes de enviar.
- Publicação e entrega definitivas exigem domínio ativo e HTTPS válido.
- Testes de regressão para cada correção.

### P5 - Gateway WhatsApp (núcleo implementado)
- Adaptador whatsapp-web.js com QR Code no terminal, sessão persistida (`LocalAuth`), reconexão controlada com backoff, status e envio textual.
- Ingestão de mensagens inbound no SQLite com Codex fechado: lead criado/atualizado, conversa, histórico, deduplicação e mídias salvas em `data/media` (fora do git).
- Worker de outbox consumindo `whatsapp.send_message` com revalidação de autorização/DNC/pausa/handoff, heartbeat de tarefa e marcação de enviado/falhou.
- API operacional: status/start/stop do gateway (`x-operator-token`).
- Homologação real pendente: sessão QR exige o celular do Rafael e Chromium instalado no Windows.
- Sessão real autenticada em 2026-12-22 pelo QR local (`/connect/whatsapp`); envio/recebimento com contatos de teste ainda pendente.
- Pesquisa real via Overpass bloqueada em 2026-12-22 por capacidade do servidor público (HTTP 502); o adaptador agora tenta múltiplos endpoints com backoff. Nenhuma empresa foi inventada.

### P6 - Prospecção real
- Porta `ProspectingSource` com fontes autorizadas: OpenStreetMap/Overpass (real, sem chave) e Google Places (adaptador pronto; exige `GOOGLE_PLACES_API_KEY`).
- Ferramentas MCP: `prospect_sources_list`, `prospect_search`, `prospect_analyze_website`, `prospect_register`.
- Análise de presença digital com bloqueio de SSRF, limite de HTML e conteúdo tratado como não confiável.
- Lead Score e deduplicação integrados; registro em lote de até 30 candidatos, sem consentimento automático de contato.
- Testes com HTTP injetado (sem rede) cobrindo consulta, parsing, análise e registro.

### P7/P15 - Brand Intelligence e Site Factory (núcleo funcional)
- Brand profile versionado por lead, com schema Zod, origem/evidência/confiança por fato, validação de contraste e liberação explícita (`brand_profile_*` no MCP).
- Brand Intelligence 2.0: o analisador de site extrai pistas reais de identidade (cores predominantes, famílias tipográficas, logo/ícone, Instagram/Facebook/WhatsApp, formulário de contato) sem executar HTML.
- Briefing de direção de arte por segmento (`design_brief_get`): tipografia, paleta, movimentos de layout, direção de fotos, foco de conversão e o que evitar.
- Aplicação Astro compartilhada (`site-factory/`) com Tailwind, design system premium, fontes reais da marca com fallback, layout por família, 10 famílias de seção/estilo, componentes de hero, serviços, sobre, diferenciais, galeria, depoimentos reais, horários, localização, CTA, contato (form Netlify) e rodapé.
- Geração por cliente: validação de conteúdo, cópia segura de imagens (raízes permitidas), `site.json`, build Astro real, validação pós-build (links internos, noindex obrigatório, varredura de segredos).
- Toda demonstração é `noindex` e identificada como proposta não oficial; sem fotos/depoimentos inventados.
- Ferramentas MCP: `site_create`, `site_update_content`, `site_generate`, `site_get`, `site_list`, `layout_families_list`, `design_brief_get`.
- Teste automatizado executa um build Astro real quando as dependências da fábrica estão instaladas.

### P7/P15 - Ambientes e isolamento de builds
- Ambientes explícitos: `demo`, `staging` e `production`, com marcador `<meta name="luminor-environment">` validado no artefato.
- DEMO: noindex, aviso de proposta não oficial. STAGING: noindex e faixa de aprovação. PRODUCTION: sem noindex, canonical obrigatório, `robots.txt` e `sitemap.xml`, exigindo domínio registrado.
- Builds imutáveis em `sites-out/<siteId>/<ambiente>/v<versão>-<hash>-<sufixo>`, com manifesto SHA-1 por arquivo.
- Isolamento por build: diretório de trabalho e pasta pública próprios (`SITE_PUBLIC`), sem vazamento de mídia entre clientes.
- Concorrência protegida dentro do processo e entre processos por lock de arquivo com recuperação de lock órfão.
- Idempotência por conteúdo + marca + ambiente; falhas registradas sem sobrescrever artefatos anteriores.
- Limpeza controlada da pasta pública temporária; metadados do build preservados para auditoria.

### P15 - Biblioteca visual ampliada e sites de referência
- 51 variações visuais distintas em 16 grupos de componentes (header, hero, serviços, galeria, sobre, depoimentos, CTA, contato, rodapé, localização, horários, diferenciais, portfólio, métricas, FAQ e botão WhatsApp).
- As 10 famílias foram preservadas; cada uma usa uma combinação própria de seções e variantes.
- `npm run site:references`: gera os 10 sites de referência com build Astro real (um por família).
- `npm run site:screenshots`: captura desktop/mobile e verifica overflow em 360/768/1440 com Playwright usando o Chrome instalado.
- Conjunto premium de 5 referências (`site:references:premium`): barbearia, clínica, restaurante, oficina e beleza, com design system refinado, fontes reais, galeria corrigida e revisão visual registrada em `docs/reference-premium-review.md`.
- Resultado registrado: 10/10 builds, 0 overflow, 0 erros de console; manifesto e relatório em `sites-out/reference/`.
- Lighthouse executado em 2026-12-22: 10/10 sites com Performance 100, Boas Práticas 100 e Acessibilidade 96–100 (meta 90 atingida). SEO fica 63–66 em demonstrações por causa do `noindex` intencional; deve ser auditado em produção com domínio real. Relatório em `sites-out/reference/lighthouse-report.json`.
### Correções do WhatsApp e privacidade de contatos
- Envio com estados consistentes: falha temporária mantém a mensagem na fila; definitiva encerra; incerta vira `unknown` e exige reconciliação (nunca reenvia sozinho).
- Lease com heartbeat periódico, `workerId` único e validação de propriedade em complete/fail/heartbeat.
- Revalidação de autorização imediatamente antes do envio; cancelamento em handoff, pausa, opt-out e DNC.
- Ferramenta MCP `message_reconcile_send` para resolver envio incerto com base no histórico.
- Contatos desconhecidos no WhatsApp entram como `unclassified`, sem consentimento automático.
- O Codex só acessa conversas `business`/`existing_client` não bloqueadas; pessoais e não classificadas ficam restritas ao administrador.
- Classificação e bloqueio administrativos via API; conversas pessoais nunca são expostas ao Codex nem respondidas automaticamente.

### Confiabilidade do envio (lease e reconciliação)
- Estado `sending` persistido ANTES da chamada externa ao WhatsApp.
- Se o processo morrer durante o envio, a mensagem vira `unknown` e é reconciliada; nunca é reenviada às cegas.
- Token único por lease; `heartbeat`, `complete` e `fail` validam atomicamente dono, token, estado e expiração.
- Worker antigo não altera tarefa recuperada; cancelamentos concorrentes não são sobrescritos.
- Cancelamento não interrompe chamada externa em andamento (evita estado inconsistente).

### P11/P18 - Playbook de campanha e retomada de negociações
- Playbook persistente por lead no funil de prospecção ativa (19 etapas + exceções), com evidência obrigatória em cada avanço.
- Checkpoints só avançam com evidência real no banco; transições fora de ordem são recusadas.
- Ferramentas MCP: `campaign_playbook_get`, `campaign_start`, `campaign_add_leads`, `campaign_next_actions`, `campaign_checkpoint`, `campaign_progress`, `negotiation_inbox`.
- `negotiation_inbox` agrega conversas comerciais não lidas com resumo, estágio do negócio, demo, pendência de transferência, últimas mensagens e próxima ação sugerida.
- A meta de 30 oportunidades não autoriza contato: a autorização continua individual.
- Consolidação: evidências precisam ter sido produzidas após a entrada do lead na campanha (nada de reutilizar artefatos antigos); contagem da fila é exata e independe da paginação; atendimentos humanos saem da fila do Codex; estados de espera por resposta/pagamento; bloqueio e retomada por lead; mensagens recebidas têm prioridade sobre novas campanhas; instruções PIX exigem auditoria de envio.

### Prospecção ativa e meta de contatos reais (substitui a interpretação anterior)
- **Meta = conversas estabelecidas.** "Busque 30 clientes" cria campanha com meta de 30 conversas; `goalLeads` é alias legado. Empresas, telefones, mensagens enviadas/entregues/lidas não contam.
- Funil persistente de 19 etapas + exceções em `src/domain/outreach-funnel.ts` (empresa → WhatsApp identificado/validado → autorização → identidade → demo → abordagem → aguardando → resposta humana → conversa estabelecida → negociação → proposta → PIX → pagamento informado → handoff → venda).
- Classificação determinística de respostas inbound (`src/domain/response-classification.ts`): interesse humano, neutra, recusa, automática, ausência, bot, número inválido, opt-out. Só interesse humano relevante estabelece conversa automaticamente.
- Controle de meta e limites (`src/domain/campaign-goal.ts`): lotes, empresas, abordagens, tentativas por empresa e duração. Ao atingir a meta: para a aquisição, mantém negociações. Ao atingir limites: registra motivo e resultado parcial.
- Pesquisa contínua em lotes (`campaign_next_batch`) com rodízio de cidade/segmento/fonte, deduplicação, descarte de empresas já contatadas/sem telefone e priorização por Lead Score (sem site/presença fraca).
- Verificação real de WhatsApp pelo worker (`whatsapp.check_number`) com histórico em `whatsapp_checks`; estados de contato diferenciados (`whatsapp_contact_state`). Verificação nunca é contato.
- Entrega/leitura via ack do provedor, monotônica (nunca regride).
- Portão de desenvolvimento de site: dentro de campanha, exige WhatsApp validado + autorização registrada.
- Retomada por `campaign_sync` a partir das mensagens persistidas; cada empresa conta uma vez por campanha (`established_at`).
- Relatório completo (`campaign_report`) e dashboard de campanhas com meta, estabelecidas, restantes, aguardando, recusadas, inválidas, descartadas, limites, taxas e receita.
- Ferramentas MCP novas: `campaign_control`, `campaign_next_batch`, `campaign_report`, `campaign_sync`, `campaign_record_response`, `campaign_set_goal`, `whatsapp_validate_number`, `whatsapp_contact_state`, `whatsapp_check_history`.
- Migração aditiva `0001_fair_starjammers.sql`, preservando dados e mapeando estágios legados.
- **Pendente de homologação real:** atingir 30 conversas reais depende de sessão do WhatsApp, contatos autorizados e operação do Rafael. Nenhuma conversa real foi declarada.

### Primeiro contato comercial iniciado pelo Codex (correção 2026-12-22)
- **Investigação do banco real:** 28 leads registrados, 0 campanhas, 0 vínculos de campanha, 0 conversas,
  0 mensagens, 0 tarefas, 0 autorizações de contato e 0 pagamentos. A prospecção parou no cadastro
  de leads; nada foi enfileirado ou enviado.
- **Causa estrutural:** não existia ferramenta MCP para criar conversa nem para iniciar o primeiro
  contato outbound. `message_queue_reply` só funcionava se a conversa já existisse (normalmente por
  mensagem recebida). Além disso, nenhum lead tinha autorização do destinatário registrada.
- **Canal:** a sessão do WhatsApp estava conectada. Dos 5 telefones do lote com número, a verificação
  real do provedor retornou sem WhatsApp para todos; não há canal comercial válido nesse lote.
- **Implementado:** `conversation_start_outreach` (cria a conversa se necessário, valida DNC,
  classificação, autorização do destinatário, WhatsApp validado e duplicidade; enfileira a mensagem
  individual para o worker) e autorização operacional persistente do Rafael
  (`outreach.autonomy`, com limites por hora/dia, concedida/revogada por API administrativa e
  consultável por MCP). Enfileirado não é enviado: o worker registra identificador externo.
- **Testes:** primeiro envio sem histórico inbound, idempotência após reinício, bloqueio sem
  autorização/WhatsApp validado/número inválido/DNC, recusa de duplicidade e de envio incerto,
  campanha avançando para aguardando após o envio real pelo worker fake, entrega/leitura.
- **Identidade:** perguntas "é você, Rafael?", "é humano?" ou "é um robô?" são detectadas e o
  contexto/caixa de retomada traz uma resposta honesta e natural (`identityDisclosure`). O agente fala
  no estilo do Rafael, mas nunca se passa por ele nem nega a automação.
- **Portão de desenvolvimento de site:** fora ou dentro de campanha, o site comercial exige WhatsApp
  viável (validado ou inbound comprovado) e autorização registrada; lead sem canal não recebe
  demonstração completa. A criação para outra finalidade exige `purpose: authorized_other` e autorização.
- **Pesquisa multi-fonte:** quando a fonte não traz telefone, o site institucional da empresa é
  consultado (links `wa.me`, `tel:`, `mailto:` e telefones anunciados), com origem registrada.
- **Lote de primeiros contatos:** `outreach_start_batch` processa cada lead isoladamente; erro em um
  não cancela os demais.
- **Homologação real do primeiro envio (2026-12-22):** executada no próprio número conectado do Rafael
  (`+5511****0795`, sem contatar terceiros). O lead foi criado, o canal verificado pelo provedor como
  disponível, a autorização operacional estava concedida, a conversa foi criada pelo sistema, a
  mensagem entrou na fila, o worker a enviou e o provedor retornou o identificador externo
  `true_269668279394491@lid_3EB0A9A687B4A56117AC77_out` com `ack 3` (entregue). Não houve erro.
- **Ainda pendente:** resposta inbound de um segundo aparelho/conta autorizada e retomada da
  negociação; o autoenvio não exercita mensagem recebida de terceiro. Nenhuma conversa comercial
  real com cliente foi declarada.

### Outreach Policy Engine e campanha controlada de 30 conversas (2026-12-22)
- Camada central `src/domain/outreach-policy.ts` + `src/services/outreach-policy.ts` com
  `canInitiateOutreach`, `canContinueNegotiation`, `canReplyToInbound` e `evaluateOutreachEligibility`,
  retornando código e motivo específicos. `canAutoReply` ficou restrito a resposta reativa inbound.
- Separação explícita: autonomia operacional do Rafael (persistente), classificação comercial,
  disponibilidade do WhatsApp, autorização do destinatário, bloqueios, recusa, atendimento humano,
  primeira abordagem e continuação de negociação.
- Classificação comercial automática de leads prospectados com base na pesquisa verificada
  (`autoClassification`), nunca sobre contatos pessoais; inbound desconhecido continua não classificado.
- Importação administrativa de contatos autorizados (indicações, clientes existentes, bases
  autorizadas) com `consentSource`, `consentText`, `consentAt`, preservando DNC e privacidade.
- `outreach_start_batch` agora registra falhas por lead no estado da campanha: inválido vira contato
  inválido, DNC vira recusa e falta de autorização fica bloqueado aguardando consentimento, sem
  interromper as demais oportunidades.
- Teste integrado controlado (fonte/canal fake, **não homologação real**): 36 leads, 33 abordagens,
  30 conversas estabelecidas, recusas, número inválido, aguardando consentimento, duplicidade,
  retomada em outro processo, negociação preservada e transferência após pagamento informado.

### P8 - Netlify (núcleo implementado)
- Cliente da API Netlify: criação de site, consulta, listagem, deploy por digest (upload só do necessário), polling, rollback, domínio próprio e SSL.
- Serviço com idempotência local: reutiliza o projeto Netlify do site; demonstração noindex; produção bloqueada sem quitação confirmada + domínio ativo + HTTPS.
- Ferramentas MCP: `netlify_account_overview`, `site_publish_demo`, `site_publish_production`, `site_deploy_status`, `site_rollback`, `site_set_domain`, `site_validate_https`.
- Script `npm run netlify:login` para conectar a conta sem expor o token no chat.
- Homologação real (2026-12-22): demonstração publicada em
  `https://luminor-homolog-site-barbearia-exemplo-77d460.netlify.app` com HTTP 200, `noindex` e
  marcador de ambiente demo. A publicação de produção foi recusada para o artefato demo mesmo com
  negócio pago e domínio ativo. Evidência em `TEST_MATRIX.md`.
- O token usado na homologação foi exposto em conversa: deve ser revogado e substituído via
  `npm run netlify:login` antes da operação real.

### P12 - Dashboard administrativo (implementado)
- Painel React + Vite + Tailwind em `dashboard/`, com autenticação por tokens operacional/administrativo em `sessionStorage`.
- Telas: visão geral, campanhas, leads/CRM, conversas WhatsApp (status + QR + classificação/bloqueio), sites e referências com screenshots, financeiro/transferências, configurações/diagnóstico/backups/logs.
- APIs administrativas reais no Fastify: overview, leads, campanhas, sites, renovações, contexto administrativo, auditoria, diagnóstico e manutenção.
- Indicadores calculados diretamente do SQLite (sem dados fictícios).
- Página local `/connect/whatsapp` com QR auto-atualizável, protegida por token efêmero (não usa o token operacional).
- O dashboard é servido pela própria API quando compilado (`dashboard/dist`); em desenvolvimento usa Vite com proxy.

### Integração com a Central de Prospecção
- Importador `scripts/import-prospeccao.ts` lê `D:\Projetos\Luminor-Prospeccao\base\leads.csv` (482 registros).
- Dry-run por padrão; `--apply` grava; `--all` inclui descartados/perdidos.
- Preserva `nao_contatar` como do_not_contact, evidências, score/prioridade originais e status anterior.
- Nunca infere consentimento: só clientes com status `cliente` entram como `existing_client` autorizado; os demais ficam sem autorização de contato.
- Execução real: **423 considerados → 412 criados + 11 mesclados (dedupe), 0 erros**. Nenhuma mensagem enviada.
- Parser CSV extraído para `src/core/csv.ts` com testes.
- Correção de identidade: lead enriquecido com telefone/site depois não é duplicado (fallback por site e empresa+cidade); reimportação agora resulta em 0 criados e 423 mesclados.
- Base do CRM após consolidação: 451 leads (422 importados + 29 anteriores).
- 30 abordagens preparadas como tarefas `outreach.draft` e em `sites-out/outreach-drafts/imported-leads.md` (nenhuma enviada).
## Próximos passos

1. **P15 - Biblioteca visual**: ampliar de 10 famílias/12 componentes para 50+ componentes e variações, com testes de responsividade.
2. **P10 - Domínios**: integração real de registrador e renovação.
3. **P12 - Dashboard React**: confirmação manual, transferências, CRM, WhatsApp, sites, prospecção, Netlify e configurações.
4. **Playbook operacional (P11/P18)**: operar uma campanha real de 30 conversas ponta a ponta (depende de WhatsApp autenticado, autorizações e contatos reais).
5. **P16-P19**: E2E, instalador, homologação assistida.

## Bloqueios externos (registrados)

| Dependência | Necessário para | Estado |
| --- | --- | --- |
| Sessão WhatsApp (celular do Rafael) | P5, contatos reais | ✅ Autenticada em 2026-12-22 (status connected); envio/recebimento com contatos autorizados pendente |
| `NETLIFY_AUTH_TOKEN` | P8, publicação | Pendente (use `npm run netlify:login`) |
| Credenciais do registrador de domínio | P10 | Pendente |
| Interface do dashboard | confirmação visual das ações administrativas | Pendente (API já pronta) |
| Autorização de produção | Contatos/pagamentos/publicação reais | Pendente por regra |

A chave PIX real está configurada apenas no `.env` local (ignorado pelo git), conforme a regra de não versionamento.

## Decisões técnicas registradas

- ESM + `tsx`; `tsc --noEmit` para tipos.
- `better-sqlite3` + Drizzle; WAL permite MCP, API e worker no mesmo arquivo.
- Sem gateway financeiro: PIX manual com confirmação exclusiva do administrador.
- O Codex nunca recebe ferramenta de confirmação financeira; `payments.admin*` só na API autenticada.
- Envio WhatsApp será por fila persistente (`tasks`), não pelo processo MCP.
- Conteúdo externo é sanitizado e sinalizado; nunca vira instrução.
- Testes usam banco em memória e transporte MCP em memória; nenhuma homologação real é declarada.

## Operação

`AGENTS.md` contém as instruções de retomada. `TEST_MATRIX.md` lista cobertura e pendências de homologação.
