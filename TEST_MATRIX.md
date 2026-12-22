# TEST_MATRIX.md

**Execução:** `npm test` (Vitest) e `npm run typecheck`.
**Último resultado:** 37 arquivos, 278 testes (271 passando; 7 falham por divergência do commit `e8f210e` sobre autorização do destinatário), 2026-12-22.

## Testes automatizados

| Suíte | Camada | O que valida | Status |
| --- | --- | --- | --- |
| `tests/unit/money.test.ts` | Unitário | Centavos inteiros, formatação BRL, parse, rejeição de float | ✅ |
| `tests/unit/business-rules.test.ts` | Unitário | Preços oficiais, modalidades, desconto proibido, gating de publicação, renovação, configuração divergente recusada | ✅ |
| `tests/unit/pipeline.test.ts` | Unitário | Transições válidas/inválidas de lead e negócio, estados terminais | ✅ |
| `tests/unit/lead-score.test.ts` | Unitário | Score 0-100, breakdown, faixas hot/warm/cold, WhatsApp validado x identificado x inválido | ✅ |
| `tests/unit/untrusted-text.test.ts` | Segurança | Sanitização, truncamento, flags de injeção, empacotamento como dado | ✅ |
| `tests/unit/opt-out.test.ts` | Segurança | Detecção de opt-out sem confundir recusa comercial | ✅ |
| `tests/unit/phone.test.ts` | Unitário | Normalização E.164 BR e rejeição de inválidos | ✅ |
| `tests/integration/leads.test.ts` | Integração | Deduplicação, consentimento, DNC definitivo, transições, score persistido | ✅ |
| `tests/integration/conversations.test.ts` | Integração | Inbound sanitizado, dedupe, opt-out automático, bloqueio de envio, outbox, handoff e retorno ao Codex, paginação de não lidas, cancelamento de envios pendentes, primeiro contato outbound (cria conversa, enfileira, idempotência, autonomia operacional, limites, bloqueios, lote sem abortar por inelegível) | ✅ |
| `tests/integration/tasks.test.ts` | Integração | Dedupe, claim atômico, retry/backoff, dead letter, dueAt, lease, heartbeat, recuperação de abandonadas, propriedade por token, worker antigo, cancelamento concorrente | ✅ |
| `tests/integration/payments.test.ts` | Integração | Condições/PIX, instruções idempotentes, pagamento informado → handoff, sem confirmação automática, confirmação/rejeição administrativa autorizada, entrada+saldo, bloqueio sem aprovação, domínio/HTTPS na publicação e entrega | ✅ |
| `tests/integration/mcp.test.ts` | Integração | Ferramentas expostas, ausência de ferramentas de confirmação/admin, chamadas reais em memória, erro estruturado | ✅ |
| `tests/integration/api.test.ts` | Integração | Health, autenticação operacional x administrativa, pausa/retomada, configuração PIX, confirmação manual via endpoint admin, assumir/devolver atendimento, 503 sem token, conta conectada, aquisição pública com consentimento/honeypot, importação autorizada com DNC/privacidade | ✅ |
| `tests/integration/whatsapp.test.ts` | Integração | Ingestão inbound, dedupe, grupo, mídia, worker de envio, revalidação, falha temporária/definitiva, resultado incerto com reconciliação, interrupção durante envio, pausa global (canal fake) | ✅ |
| `tests/integration/privacy.test.ts` | Segurança | Contato desconhecido não vira lead autorizado; não classificadas/pessoais ocultas do Codex; classificação business libera; bloqueio administrativo; resposta automática negada | ✅ |
| `tests/integration/campaign-runner.test.ts` | Integração | Playbook, início de campanha com meta de conversas, vínculo/dedupe de leads, checkpoint sem evidência recusado, salto de estágio recusado, WhatsApp validado + autorização com evidência real, evidência anterior à campanha recusada, fila exata/paginação, exclusão de atendimento humano, bloqueio/retomada, auditoria PIX, descarte, portão de site, caixa de retomada | ✅ |
| `tests/unit/outreach-funnel.test.ts` | Unitário | 19 etapas na ordem, transições, exceções terminais, meta só a partir de conversa estabelecida, mapeamento legado | ✅ |
| `tests/unit/response-classification.test.ts` | Unitário | Auto-resposta, ausência, bot, número inválido, recusa, opt-out, interesse humano, saudação neutra, ambíguo não contabilizado | ✅ |
| `tests/unit/campaign-goal.test.ts` | Unitário | Meta de conversas, restantes, backlog de respostas, meta atingida, limites, pausa, mescla de limites e rodízio de lotes | ✅ |
| `tests/integration/campaign-automation.test.ts` | Integração | Resposta automática/ausência/bot não contam; recusa e opt-out; número inválido; sem resposta reconcilia para aguardando; interesse estabelece uma vez; duplicidade; resposta neutra; meta atingida mantém negociações; retomada em outro processo; lote contínuo com dedupe/limites; ingestão real do WhatsApp | ✅ |
| `tests/integration/whatsapp-verification.test.ts` | Integração | Verificação de número pelo worker, estado inválido, ack de entrega/leitura monotônico, estados de contato (autorização, envio, resposta, conversa) | ✅ |
| `tests/unit/gateway-control.test.ts` | Unitário | Cliente local de status/página QR com token operacional, erro HTTP estruturado e exigência de token | ✅ |
| `tests/unit/contact-extractor.test.ts` | Unitário | Extração de `wa.me`, `tel:`, `mailto:` e telefone anunciado; descarte de inválidos; busca de página de contato; bloqueio SSRF | ✅ |
| `tests/unit/identity-disclosure.test.ts` | Unitário | Detecção de pergunta de identidade (Rafael/humano/bot), não confundir dúvida comercial, resposta honesta que nunca afirma ser o Rafael | ✅ |
| `tests/unit/outreach-policy.test.ts` | Unitário | Política central: autonomia operacional, autorização do destinatário, classificação, DNC/bloqueio, WhatsApp não verificado/inválido, duplicidade/incerteza, limites, conversa pausada/humana, negociação e resposta inbound | ✅ |
| `tests/integration/campaign-30-leads.test.ts` | Integração controlada | Campanha com 36 leads: 33 abordagens, 30 conversas, recusas, inválido, aguardando consentimento, duplicidade, reinício, negociação preservada e transferência após pagamento | ✅ |
| `tests/unit/prospecting-sources.test.ts` | Unitário | Mapeamento de segmentos OSM, consulta Overpass, parsing/dedupe, fallback entre endpoints, Google Places (corpo, parsing, chave, headers) | ✅ |
| `tests/unit/website-analyzer.test.ts` | Segurança/Unitário | Bloqueio SSRF, site moderno/antigo, redirect privado, falha de rede, limite de HTML, pistas de identidade (cores/fontes/logo/canais) | ✅ |
| `tests/integration/prospecting.test.ts` | Integração | Busca com fonte fake, análise de presença, score, duplicidade, registro em lote/dedupe com classificação automática, fonte desconhecida, enriquecimento de telefone/e-mail pelo site institucional | ✅ |
| `tests/integration/brand-intelligence.test.ts` | Integração | Perfil versionado, validação, contraste, avisos de confiança/fotos, lead inexistente | ✅ |
| `tests/integration/site-factory.test.ts` | Integração | Perfil validado obrigatório, portão comercial (WhatsApp viável + autorização), builds demo/staging/produção com marcador de ambiente, noindex x canonical, produção exige domínio, idempotência, imutabilidade, isolamento de mídia concorrente, falha de build e reprovação de qualidade | ✅ |
| `tests/integration/site-factory-real-build.test.ts` | E2E local | Build Astro + Tailwind real do site gerado, saída com `index.html` e página de agradecimento (executa quando a fábrica está instalada) | ✅ |
| `tests/unit/build-lock.test.ts` | Unitário | Exclusão mútua do lock entre builds, timeout e recuperação de lock órfão (stale) | ✅ |
| `tests/unit/layout-families.test.ts` | Unitário | Dez famílias, seções válidas, 50+ variações visuais, sugestão por segmento, briefing de direção de arte por segmento e família inválida | ✅ |
| `tests/unit/csv.test.ts` | Unitário | CSV com `;`, BOM, aspas, campos multilinha, aspas duplicadas e linhas vazias | ✅ |
| `tests/unit/netlify-client.test.ts` | Contrato | Token obrigatório, criação de site, deploy por digest (manifesto/upload/polling), domínio, SSL, rollback, mapeamento de erros | ✅ |
| `tests/integration/netlify-hosting.test.ts` | Integração | Publicação de demo idempotente, build obrigatório, gating de produção (pagamento + domínio + HTTPS), domínio registrado, rollback, validação SSL | ✅ |

## Segurança coberta por teste

- Conteúdo inbound é tratado como não confiável e sinalizado.
- Opt-out pausa conversa e marca `do_not_contact`.
- Envio bloqueado sem autorização, com DNC, conversa pausada ou em atendimento humano.
- Pagamento informado **não** é confirmado; só a ação administrativa confirma.
- Ação administrativa exige autorização humana criada pela API; objeto forjado é recusado.
- Ações administrativas e de confirmação não aparecem entre as ferramentas MCP.
- API interna separa token operacional de administrativo.
- Tarefas abandonadas são recuperadas por lease; heartbeats renovam a reserva.
- Envios pendentes são invalidados após handoff, pausa, opt-out ou DNC.
- Preços divergentes na configuração impedem o sistema de iniciar.

## Homologações reais pendentes (NÃO declaradas como feitas)

| Item | Depende de | Estado |
| --- | --- | --- |
| Consulta real Overpass/Google Places | Rede e chave Google (opcional) | Pendente (adaptadores prontos e testados com HTTP injetado) |
| Sessão real do WhatsApp (QR, recebimento, envio, comprovante) | Celular do Rafael + Chromium no Windows | QR autenticado em 2026-12-22 (sessão conectada); envio/recebimento com contatos autorizados pendente |
| Campanha real de 30 conversas estabelecidas | Sessão WhatsApp + autorizações de contato + oportunidades reais | Pendente: código e testes prontos; nenhuma conversa real declarada |
| Primeiro envio real de abordagem ao aparelho destinatário | Número de teste autorizado + sessão WhatsApp | ✅ Homologado em 2026-12-22 no próprio número do Rafael (`+5511****0795`): conversa criada, fila, worker, `sendMessage`, identificador externo e `ack 3` entregue. Sem terceiros contatados. |
| Resposta inbound de outro aparelho e retomada da negociação | Segundo número/aparelho autorizado | Pendente: o autoenvio não gera resposta de terceiro |
| Entrega/leitura real (ack) | Sessão WhatsApp real | Pendente: implementado no adaptador e testado com canal fake |
| Recebimento PIX real e conferência bancária | Chave PIX já configurada localmente + operação do Rafael | Pendente de operação real |
| Deploy real Netlify (demo) | Token Netlify | ✅ Homologado em 2026-12-22: `https://luminor-homolog-site-barbearia-exemplo-77d460.netlify.app` — HTTP 200, noindex, ambiente demo; produção recusada para artefato demo. Token deve ser rotacionado (exposto em conversa). |
| Registro de domínio real | Registrador + autorização | Pendente |
| Ciclo E2E completo (P18) | Todos acima + autorização de produção | Pendente |
| Lighthouse/Playwright do site gerado | Site Factory (P7) | Pendente |

## Testes estendidos (fora do npm test por duração)

| Comando | O que executa | Último resultado |
| --- | --- | --- |
| `npm run site:references` | Build Astro real dos 10 sites de referência | 10/10 gerados (2026-12-22) |
| `npm run site:screenshots` | Screenshots desktop/mobile + overflow 360/768/1440 via Playwright/Chrome | 10 sites, 0 overflow, 0 erros de console (2026-12-22) |
| `npm run site:lighthouse` | Lighthouse (performance, acessibilidade, boas práticas, SEO) nos 10 sites | 10/10: performance 100, boas práticas 100, acessibilidade 96–100; SEO demo noindex (2026-12-22) |
| `npm run site:references:premium` | Build Astro real de 5 referências premium | 5/5 gerados (2026-12-22) |
| `npm run site:screenshots:premium` | Screenshots desktop/mobile + overflow 360/768/1440 + carregamento de imagens | 5 sites, 0 overflow, 0 erros de console, 0 imagens quebradas (2026-12-22) |
| `npm run site:lighthouse:premium` | Lighthouse das 5 referências premium | Performance 99–100, acessibilidade 96, boas práticas 100; SEO 66 por noindex intencional (2026-12-22) |

Revisão visual e notas por critério: `docs/reference-premium-review.md`.

Esses comandos devem ser executados na homologação final; resultados ficam em `sites-out/reference/`.

Regra: teste com fake/mock **não** conta como homologação real.
