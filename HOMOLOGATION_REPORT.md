# HOMOLOGATION_REPORT.md

Relatório de homologação do Luminor Sales Autopilot.
Data: 2026-12-22. Regra: somente evidência real conta.

## Homologado localmente (com evidência)

| Item | Método | Evidência |
| --- | --- | --- |
| Suíte automatizada | `npm test` | 26 arquivos / 189 testes verdes |
| Tipos | `npm run typecheck` | sem erros |
| Build Astro real de site | teste de integração | `index.html` + `obrigado/index.html` gerados |
| 10 sites de referência | `npm run site:references` | 10/10 builds Astro reais |
| Responsividade | `npm run site:screenshots` (Playwright + Chrome) | 360/768/1440 sem overflow; screenshots desktop/mobile |
| Console | idem | 0 erros em 10 sites |
| Lighthouse | `npm run site:lighthouse` | Performance 100, Boas práticas 100, Acessibilidade 96–100 |
| Dashboard | `dashboard/ npm run build` + API servindo `dist` | compilação Vite ok |
| API local | `app:start` + `GET /health` + `app:stop` | serviço respondeu e encerrou |
| Backup SQLite | `npm run backup` | arquivo .zip gerado |
| Netlify (demo) | deploy real | `https://luminor-homolog-site-barbearia-exemplo-77d460.netlify.app` HTTP 200, noindex, ambiente demo |
| Separação demo/produção | tentativa real | produção recusada para artefato demo mesmo com negócio pago e domínio ativo |
| PIX manual | testes de integração | pagamento informado não confirma; admin confirma com autorização |
| Privacidade | testes | pessoais/não classificadas inacessíveis ao Codex |

## Homologação externa pendente

| Item | Depende de | Estado |
| --- | --- | --- |
| Sessão real do WhatsApp (QR, envio, recebimento, comprovante) | Celular do Rafael + Chromium | QR autenticado em 2026-12-22 (sessão conectada); envio/recebimento com contatos autorizados pendente |
| Rotação do token Netlify | Rafael executar `npm run netlify:login` | Pendente |
| Piloto real de 5 empresas | Autorização de produção + credenciais | Pendente |
| Registro real de domínio + HTTPS | Registrador | Adiado |
| Campanha integrada com meta de 30 conversas | Implementação do cenário de homologação | Pendente |
| Validação dos dois comandos via MCP | Depende dos itens acima | Pendente |

## Não declarado como homologado

- Envio real de mensagens pelo WhatsApp (apenas canal fake nos testes).
- Recebimento real de PIX (confirmação é humana e não foi testada com dinheiro real).
- Publicação definitiva em domínio de cliente.
- Restauração de backup (procedimento existe, não foi executado em teste destrutivo).

## Conclusão

A versão local está funcional e testada nos itens acima, mas **não** atende ainda todos os
critérios para a tag `v1.0.0-rc.1`. Ver `RELEASE_CHECKLIST.md`.
