# BUSINESS_RULES.md

Regras comerciais definitivas da Luminor Software para o Sales Autopilot.
A fonte executável da verdade é `src/domain/business-rules.ts`; qualquer divergência é bug.

## Produto

| Item | Valor |
| --- | --- |
| Produto | Site profissional personalizado |
| Escopo do primeiro ano | Site personalizado + domínio `.com.br` + hospedagem Netlify |
| Preço do primeiro ano | R$ 297,00 (`29700` centavos) |
| Renovação anual | R$ 99,00 (`9900` centavos) |

## Modalidades de pagamento

1. **Integral** (`full`): R$ 297,00 de uma vez.
2. **Entrada + saldo** (`deposit_balance`):
   - entrada de R$ 148,50 (`14850`), devida antes da produção;
   - saldo de R$ 148,50 (`14850`), devido após finalização e aprovação do site pelo cliente.

Soma das parcelas = `29700`. Qualquer proposta fora dessas duas modalidades é inválida.

## Proibições absolutas

- Não oferecer desconto, brinde, cortesia ou parcelamento fora das modalidades acima.
- Não alterar valores por região, prazo, urgência ou objeção.
- Não prometer funcionalidade fora do escopo (loja, sistema, integrações não contratadas, SEO pago...).
- Não publicar definitivamente sem pagamento integral confirmado pelo gateway.
- Não confirmar pagamento por print, áudio, mensagem ou comprovante do cliente.
- Não renovar, registrar domínio definitivo ou alterar titularidade sem pagamento confirmado.

## Gating de publicação

`canPublishDefinitively()` exige:

- pagamento integral aprovado (`full` pago), ou entrada paga **e** saldo pago;
- domínio configurado e HTTPS válido quando a publicação for em domínio próprio;
- aprovação do site registrada quando a modalidade for entrada + saldo.

Demonstrações comerciais (antes do fechamento) são publicadas como preview não indexável
(`robots noindex`, domínio de demonstração), nunca como site oficial do cliente.

## Renovação

- Anual, R$ 99,00, incluindo domínio e hospedagem.
- Gerada como tarefa/registro `renewals` com vencimento na data do domínio.
- Cobrança criada no gateway; confirmação somente por evento autenticado do gateway.
- Domínio em nome do cliente; renovação não paga → alerta e suspensão planejada, nunca transferência silenciosa.

## Valores monetários

- Sempre inteiros em centavos (`29700`), nunca `297.0` ou float.
- Formatação para exibição: `formatBRL(29700) === "R$ 297,00"`.
- Valores recebidos de fora (gateway, planilha) são convertidos para centavos com validação estrita.

## Confirmação de pagamento

- Fonte única: evento/webhook autenticado do gateway (Asaas) ou consulta autenticada de status.
- Idempotência por `external_id` do pagamento e por `gateway_event_id`.
- Divergência de valor → não confirmar; abrir tarefa de revisão manual.
- Estorno/chargeback → reverter estado comercial e pausar publicação.

## Conduta de comunicação

- Português brasileiro, tom natural e profissional.
- Assinatura do Rafael é permitida como assinatura comercial autorizada.
- Se perguntado se é humano/bot: responder com honestidade que é atendimento automatizado da Luminor.
- Recusa/opt-out é imediato e definitivo até nova autorização explícita do cliente.
