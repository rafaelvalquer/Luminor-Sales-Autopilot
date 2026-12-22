# RELEASE_CHECKLIST.md

Checklist da versão candidata **v1.0.0-rc.1** (Luminor Sales Autopilot 1.0).
Status verificável, sem porcentagens subjetivas.

## Obrigatório

- [x] `npm run typecheck` limpo.
- [x] `npm test` verde (26 arquivos, 189 testes).
- [x] Dashboard compila (`dashboard/ npm run build`).
- [x] Site Factory operacional (10 famílias, 51 variações, build Astro real).
- [x] Quality Engine executado nos 10 sites de referência (Playwright + Lighthouse).
- [x] 10 sites de referência validados (0 overflow, 0 erros de console, Lighthouse ≥ 90 nas categorias aplicáveis).
- [x] Netlify homologado em demonstração real (deploy HTTP 200, noindex, artefato demo recusado em produção).
- [x] Instalador atualizado (npm ci, Site Factory, dashboard, Chromium, MCP config).
- [x] `doctor`, `app:start`, `app:stop` e `backup` executados localmente.
- [x] Documentação consolidada (README, manuais, matriz de testes, changelog).
- [x] Bloqueios externos registrados.

## Pendente para liberar o RC

- [ ] Homologação integrada de campanha com meta de 30 conversas controladas (inclui reinício, falhas e retomada).
- [ ] Validação dos dois comandos operacionais de ponta a ponta via MCP.
- [ ] Quality Engine (Playwright/Lighthouse) integrado como gate automático de publicação por build.
- [ ] Teste de restauração de backup em ambiente controlado.
- [ ] Validação visual autenticada do dashboard nas telas principais.
- [ ] Sessão real do WhatsApp (QR) e testes com contatos autorizados.
- [ ] Piloto real com 5 empresas (sem comunicação comercial).
- [ ] Integração real de registrador de domínios (adiada, documentada).

## Bloqueios externos

- Celular do Rafael para sessão do WhatsApp.
- Token Netlify rotacionado (o anterior foi exposto em conversa).
- Credenciais do registrador de domínios.
- Autorização de produção para contatos/pagamentos reais.

## Regra

A tag `v1.0.0-rc.1` só deve ser criada quando todos os itens obrigatórios acima estiverem
marcados. A tag `v1.0.0` definitiva exige as homologações externas e autorização de produção.
