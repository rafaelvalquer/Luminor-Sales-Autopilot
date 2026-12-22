# CHANGELOG.md

Formato inspirado em Keep a Changelog. A versão definitiva só é liberada após homologações externas.
A tag `v1.0.0-rc.1` ainda **não** foi criada: ver `RELEASE_CHECKLIST.md`.

## [Unreleased]

### Adicionado
- Dashboard administrativo React + Vite + Tailwind (visão geral, campanhas, leads, conversas/WhatsApp,
  sites e referências, financeiro/transferências, configurações/diagnóstico/backups/logs).
- APIs administrativas no Fastify: overview, leads, campanhas, sites, renovações, contexto admin,
  auditoria, diagnóstico e manutenção (backup).
- Página local `/connect/whatsapp` com QR auto-atualizável e token efêmero.
- 51 variações visuais em 10 famílias de layout; seções de portfólio, métricas e FAQ.
- 10 sites de referência gerados com build Astro real.
- Playwright (screenshots e overflow 360/768/1440) e Lighthouse.
- Ambientes DEMO/STAGING/PRODUCTION com artefatos imutáveis, canonical, robots e sitemap.
- Isolamento de builds por site/ambiente/versão com lock entre processos.
- Campanha orientada a CONVERSAS REAIS: funil persistente de 19 etapas + exceções, meta por conversas
  estabelecidas, limites operacionais, lotes contínuos de prospecção e retomada por checkpoint.
- Relatório de campanha separando prospecção, contato, conversa, negociação e venda.
- Validação real de WhatsApp por worker com histórico, estados de contato e ack de entrega/leitura.
- Cliente MCP local para status do gateway e geração da página de conexão (QR).
- Primeiro contato comercial iniciado pelo Codex (`conversation_start_outreach`) sem depender de mensagem recebida ou histórico.
- Autorização operacional persistente do Rafael (`outreach.autonomy`) separada da autorização do destinatário.
- Detecção de perguntas de identidade com resposta honesta e natural sugerida no contexto e na caixa de retomada; o agente mantém o estilo do Rafael sem se passar por ele.
- Enriquecimento de contato pelo site institucional da empresa (`wa.me`, `tel:`, `mailto:` e telefones anunciados), com origem registrada e proteção SSRF.
- Portão comercial na criação de site: sem WhatsApp viável e autorização registrada, nenhuma demonstração completa é desenvolvida.
- `outreach_start_batch`: primeiros contatos em lote, isolando falhas por lead.
- Instruções permanentes de autonomia: não perguntar o óbvio; registrar bloqueio individual e seguir com outra oportunidade/fonte/cidade/segmento.
- Página de aquisição `/pedir-demonstracao` + `POST /public/demo-request`: consentimento explícito, origem/finalidade registradas, honeypot e limite por IP.
- Brand Intelligence 2.0: pistas de identidade do site público (cores, fontes, logo, canais, formulário).
- Briefing de direção de arte por segmento (`design_brief_get`).
- Design system premium da Site Factory: fontes reais com fallback, tipografia fluida, `@layer base`, acessibilidade, hero/serviços/galeria/sobre/diferenciais/CTA/contato redesenhados.
- Conjunto premium de 5 sites de referência com screenshots desktop/mobile, revisão visual do Codex e Lighthouse >= 90.
- Outreach Policy Engine central (primeira abordagem, negociação e resposta inbound com motivos específicos).
- Classificação comercial automática de leads prospectados e importação administrativa de contatos autorizados.
- Lote de abordagem com registro automático de falhas por lead, sem interromper a campanha.
- Teste integrado controlado de campanha com 36 leads e 30 conversas estabelecidas.
- Gateway WhatsApp com ingestão, outbox, lease/heartbeat, reconciliação de envios incertos.
- Brand Intelligence versionada com origem, evidência e confiança por fato.
- Prospecção OpenStreetMap/Overpass e adaptador Google Places; análise de presença digital com SSRF básico.
- Integração Netlify (deploy por digest, rollback, domínio, SSL) com gating comercial.
- Financeiro PIX manual: instruções, registro de pagamento, transferência humana e confirmação exclusiva do admin.
- Proteção de conversas pessoais e classificação de contatos.
- Instalador Windows, start/stop, backup, restauração e diagnóstico.

### Corrigido
- Interop ESM do `whatsapp-web.js` (CommonJS via `createRequire`, carga tardia).
- URL de preview do Netlify (usa a URL estável do site, não a URL por deploy com rótulo DNS inválido).
- Estado de envio persistido antes da chamada externa; sem reenvio cego após interrupção.
- Filtro de não lidas antes da paginação; exclusão de atendimento humano da fila.
- Contraste de rodapé/botões WhatsApp; fechamento de conexões keep-alive no servidor de testes.

### Segurança
- Separação de tokens operacional/administrativo; autorização administrativa em memória.
- Conteúdo externo tratado como não confiável; flags de injeção sem execução.
- O Codex nunca confirma pagamento; nenhuma ferramenta MCP executa ação administrativa.

## [0.1.0] - 2026-12-22

Primeira base funcional: domínio comercial, SQLite, MCP, fila de tarefas, PIX manual, WhatsApp,
prospecção, Site Factory, Netlify, campanhas e dashboard.
