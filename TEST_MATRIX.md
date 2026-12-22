# TEST_MATRIX.md

**Execução:** `npm test` (Vitest) e `npm run typecheck`.
**Último resultado:** 13 arquivos, 73 testes, todos passando (2026-12-22).

## Testes automatizados

| Suíte | Camada | O que valida | Status |
| --- | --- | --- | --- |
| `tests/unit/money.test.ts` | Unitário | Centavos inteiros, formatação BRL, parse, rejeição de float | ✅ |
| `tests/unit/business-rules.test.ts` | Unitário | Preços oficiais, modalidades, desconto proibido, gating de publicação, renovação | ✅ |
| `tests/unit/pipeline.test.ts` | Unitário | Transições válidas/inválidas de lead e negócio, estados terminais | ✅ |
| `tests/unit/lead-score.test.ts` | Unitário | Score 0-100, breakdown soma, faixas hot/warm/cold | ✅ |
| `tests/unit/untrusted-text.test.ts` | Segurança | Sanitização, truncamento, flags de injeção, empacotamento como dado | ✅ |
| `tests/unit/opt-out.test.ts` | Segurança | Detecção de opt-out sem confundir recusa comercial | ✅ |
| `tests/unit/phone.test.ts` | Unitário | Normalização E.164 BR e rejeição de inválidos | ✅ |
| `tests/integration/leads.test.ts` | Integração | Deduplicação, consentimento, DNC definitivo, transições, score persistido | ✅ |
| `tests/integration/conversations.test.ts` | Integração | Inbound sanitizado, dedupe por externalId, opt-out automático, bloqueio de envio, outbox | ✅ |
| `tests/integration/tasks.test.ts` | Integração | Dedupe, claim atômico, retry/backoff, dead letter, dueAt | ✅ |
| `tests/integration/payments.test.ts` | Integração | Cobrança idempotente, confirmação só com valor correto, divergência abre revisão, entrada+saldo, gating | ✅ |
| `tests/integration/mcp.test.ts` | Integração | Listagem de ferramentas, chamadas reais via transporte em memória, erros estruturados | ✅ |
| `tests/integration/api.test.ts` | Integração | Health, autenticação por token, pausa/retomada, 503 sem token configurado | ✅ |

## Segurança coberta por teste

- Conteúdo inbound é tratado como não confiável e sinalizado.
- Opt-out pausa conversa e marca `do_not_contact`.
- Envio bloqueado sem autorização, com DNC ou conversa pausada.
- Pagamento divergente **não** é confirmado e gera tarefa de revisão.
- Evento de pagamento desconhecido é ignorado.
- API interna exige token.

## Homologações reais pendentes (NÃO declaradas como feitas)

| Item | Depende de | Estado |
| --- | --- | --- |
| Sessão real do WhatsApp (QR, recebimento, envio) | Celular do Rafael + gateway P5 | Pendente |
| Cobrança real/sandbox Asaas | Chave Asaas + webhook | Pendente |
| Deploy real Netlify | Token Netlify | Pendente |
| Registro de domínio real | Registrador + autorização | Pendente |
| Ciclo E2E completo (P18) | Todos acima + autorização de produção | Pendente |
| Lighthouse/Playwright do site gerado | Site Factory (P7) | Pendente |

Regra: teste com fake/mock **não** conta como homologação real.
