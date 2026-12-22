# MASTER_DEVELOPMENT_PLAN.md

Plano mestre do Luminor Sales Autopilot. Fases P0–P19. Status vivo em `PROJECT_STATUS.md`.
Regra: nenhuma fase é considerada concluída apenas com interfaces ou protótipos.

## Critérios globais de conclusão

- Código real, testado (`npm run typecheck` + `npm test` verdes).
- Regras comerciais intocáveis e cobertas por testes.
- Auditoria, idempotência e recuperação onde há mutação/integração.
- Documentação atualizada e commit descritivo.

## Fases

### P0 — Fundação, documentação e tooling
Repositório, TypeScript estrito, Vitest, Drizzle, documentação obrigatória, AGENTS.md operacional.
**Saída:** projeto compila, testa e documenta a arquitetura.

### P1 — Domínio comercial
Dinheiro em centavos, regras comerciais (297/148,50/99), máquina de estados do pipeline,
Lead Score 0–100 determinístico.
**Saída:** funções puras com testes exaustivos.

### P2 — Persistência
SQLite WAL + Drizzle, schema completo (leads, conversas, mensagens, deals, sites, pagamentos,
domínios, renovações, tarefas, auditoria, idempotência, eventos), migrações e recuperação.
**Saída:** banco criado por migração, repositórios transacionais, auditoria funcionando.

### P3 — Núcleo MCP
Servidor MCP stdio com ferramentas validadas para leads, campanhas, conversas, mensagens,
tarefas, deals, pagamentos (porta), auditoria e regras.
**Saída:** Codex opera o CRM via MCP; testes de integração via transporte em memória.

### P4 — API local e controle operacional
Fastify em 127.0.0.1, health, status, pausa/retomada geral, endpoints internos autenticados,
base para dashboard e gateway.
**Saída:** operação pausável; health verificável.

### P5 — Gateway WhatsApp
whatsapp-web.js + Chromium, QR, sessão persistida, reconexão controlada, inbound/outbound,
mídias, deduplicação, worker de envio, pausa manual, auditoria.
**Saída:** mensagens recebidas com Codex fechado; envio somente autorizado.

### P6 — Pesquisa e qualificação
Porta `ProspectingSource`, fontes autorizadas, análise de presença digital, deduplicação,
evidências, cálculo de potencial e seleção por cidade/segmento. Pesquisa contínua em lotes
controlados enquanto a meta de conversas não for atingida, com limites de duração, volume e
tentativas, descarte de empresas encerradas/duplicadas/sem canal e priorização de empresas sem
site ou com presença digital deficiente.
**Saída:** pipeline lead novo → qualificado com evidências persistidas e lotes retomáveis.

### P7 — Brand Intelligence e Site Factory
Análise de identidade visual, `brand-profile.json`, Astro + Tailwind, 10 famílias de layout,
50+ componentes, geração de site personalizado, noindex em demonstrações. Brand Intelligence 2.0
extrai cores, fontes, logo e canais do site público; briefing de direção de arte por segmento;
design system premium com fontes reais e composição editorial.
**Saída:** site real gerado por lead, build passando.

### P8 — Hospedagem Netlify
Deploy preview/staging/produção, status, rollback, domínio, HTTPS, limites e custos.
**Saída:** demonstração publicada em preview não indexável.

### P9 — Financeiro PIX manual e transferência para atendimento humano
Pagamento por PIX direto para o Rafael (sem gateway), configuração local da chave (painel + `.env`),
mensagem PIX, registro de instruções enviadas, registro de pagamento informado pelo cliente
(PAYMENT_REPORTED), comprovante, tarefa de confirmação manual, resumo da venda, transferência da
conversa para o Rafael, confirmação/rejeição administrativa auditada, controle de saldo e renovação.
**Saída:** dinheiro só é considerado recebido após confirmação manual do administrador; nenhuma ação
financeira é executável pelo Codex.

### P10 — Domínios e renovações
Abstração de registrador, disponibilidade, registro autorizado, DNS, vínculo Netlify, HTTPS,
titularidade do cliente, renovações anuais de R$ 99.
**Saída:** domínio do cliente funcionando com HTTPS e renovação agendada.

### P11 — CRM e negociação
Máquina de estados completa, follow-ups, resumos, objeções, handoff humano, pós-venda.
Funil persistente de prospecção ativa com 19 etapas principais (empresa → conversa
estabelecida → negociação → PIX → pagamento informado → transferência → venda confirmada) e
estados de exceção (recusa, falha, contato inválido, descarte). Meta calculada em conversas
estabelecidas, com retomada por checkpoint.
**Saída:** negociação retomável ponta a ponta.

### P12 — Dashboard administrativo
React + Vite + Tailwind: campanhas, leads, CRM, conversas, sites, templates, pagamentos,
domínios, renovações, tarefas, relatórios, configurações, logs, monitoramento, pausa e intervenção.
Ações administrativas: confirmar/rejeitar pagamento, assumir atendimento, devolver ao Codex,
registrar saldo, finalizar contratação, publicar site definitivo, registrar domínio e programar
renovação. Relatório de campanha separando prospecção, contato, conversa estabelecida,
negociação e venda (taxas, receita potencial e confirmada).
**Saída:** operação administrável sem terminal.

### P13 — Agendador e recuperação
Worker de tarefas, retry com backoff, checkpoints, retomada após reinício, acompanhamentos.
Inclui reconciliação de campanha (`campaign_sync`) e retomada do último checkpoint de lote/meta.
**Saída:** operação resumível após queda/reboot.

### P14 — Segurança, backups e restauração
Endurecimento, permissões, cofre local de segredos, backup/restauração testados, trilha de auditoria.
**Saída:** teste de restauração documentado.

### P15 — Biblioteca completa de sites
10 famílias e 50+ variações de componentes, acessibilidade, performance, SEO técnico, 10 sites de
referência com screenshots desktop/mobile. Conjunto premium de 5 referências com revisão visual
registrada (notas 0–10 por critério), Lighthouse >= 90 em performance/acessibilidade/boas práticas.
**Saída:** biblioteca validada por build real e checagem responsiva em 360/768/1440.

### P16 — Testes ponta a ponta e qualidade
Playwright para responsividade e screenshots, Lighthouse para performance/acessibilidade/SEO,
testes de contrato, matriz completa, dados de teste realistas. Quality Engine visual: inspeção das
screenshots pelo Codex com notas por critério; Lighthouse não substitui avaliação estética.
**Saída:** `TEST_MATRIX.md` completo com evidências automatizadas. Playwright e Lighthouse
integrados (`site:screenshots`, `site:lighthouse`); SEO de produção depende de domínio real.

### P17 — Instalador e manuais
Instalador PowerShell, configuração guiada, manuais de instalação e operação.
**Saída:** instalação limpa reproduzível em Windows 11.

### P18 — Homologação assistida
Ciclo completo em ambiente controlado (dry-run): pesquisa → site → demo → contato autorizado →
negociação → contratação → instruções PIX → cliente informa pagamento → confirmação manual →
personalização → aprovação → quitação → domínio → publicação → entrega → renovação. Sem contatos,
pagamentos ou compras reais.
**Saída:** relatório de homologação com evidências e pendências externas.

### P19 — Prontidão de produção e entrega
Checklist de produção, limites externos documentados, handover, treinamento e operação assistida.
**Saída:** aplicação operacional entregue ao Rafael.

## Dependências externas (bloqueios possíveis)

- Sessão real do WhatsApp (QR exige o celular do Rafael).
- Chave PIX local configurada (`.env` ou painel) — nunca versionada.
- Token Netlify.
- Credenciais do registrador de domínios.
- Codex conectado ao MCP para operação real.

Quando bloqueado, implementar adaptador + testes de contrato + fakes, registrar e seguir com
atividades independentes (metodologia da missão).
