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

## Meio de pagamento

- PIX direto para a conta do Rafael (Luminor Software). Sem gateway financeiro externo.
- Chave PIX configurável no `.env` local (`PIX_KEY_TYPE`, `PIX_KEY`) ou pelo painel administrativo.
- A chave PIX **nunca** é versionada no GitHub, registrada em log ou auditoria sem máscara.
- O Codex pode consultar as condições e montar a mensagem de PIX, mas **nunca** confirma recebimento.

## Proibições absolutas

- Não oferecer desconto, brinde, cortesia ou parcelamento fora das modalidades acima.
- Não alterar valores por região, prazo, urgência ou objeção.
- Não prometer funcionalidade fora do escopo (loja, sistema, integrações não contratadas, SEO pago...).
- Não publicar definitivamente sem pagamento integral confirmado manualmente pelo Rafael.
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
- Pagamento por PIX/manual; confirmação exclusiva do Rafael, com auditoria.
- Domínio em nome do cliente; renovação não paga → alerta e suspensão planejada, nunca transferência silenciosa.

## Valores monetários

- Sempre inteiros em centavos (`29700`), nunca `297.0` ou float.
- Formatação para exibição: `formatBRL(29700) === "R$ 297,00"`.
- Valores recebidos de fora (planilha, mensagem, comprovante) são convertidos para centavos com validação estrita.

## Confirmação de pagamento (manual, exclusiva do Rafael)

1. O cliente informa o pagamento (texto ou comprovante).
2. O Codex registra a informação, guarda o comprovante quando disponível e muda o pagamento para `reported` (PAYMENT_REPORTED).
3. O Codex cria a tarefa de confirmação manual, pausa as respostas comerciais automáticas e transfere a conversa para o Rafael.
4. O Rafael confere o comprovante **e o extrato bancário** e confirma ou rejeita no painel/API administrativa.
5. A confirmação manual grava data, valor recebido, autor e auditoria.
6. Somente após a confirmação o negócio avança para pago/entrada paga.

- O Codex nunca confirma que o dinheiro foi recebido.
- Divergência de valor → não confirmar; registrar a divergência para revisão humana.
- Estorno/chargeback → reverter estado comercial e pausar publicação (controle manual auditado).

## Comunicação com clientes

- Português brasileiro, tom natural e profissional.
- Assinatura do Rafael é permitida como assinatura comercial autorizada.
- Se perguntado se é humano/bot: responder com honestidade que é atendimento automatizado da Luminor.
- Recusa/opt-out é imediato e definitivo até nova autorização explícita do cliente.

## Prospecção e contato comercial

- A autorização do Rafael para prospectar **não substitui** a autorização do destinatário.
- Nenhuma abordagem sem canal de WhatsApp validado e autorização de contato registrada.
- A autorização **operacional** do Rafael (Codex agir sem aprovar cada mensagem) é persistente e
  separada da autorização do destinatário, da elegibilidade do lead, de bloqueios e do estado da
  conversa. Ela é concedida/revogada por ação administrativa e vale entre campanhas.
- A decisão de comunicação é centralizada no Outreach Policy Engine
  (`canInitiateOutreach`, `canContinueNegotiation`, `canReplyToInbound`,
  `evaluateOutreachEligibility`); `canAutoReply` vale apenas para resposta reativa inbound.
- A classificação comercial de leads prospectados pode ser automática com base na pesquisa
  verificada; contatos pessoais nunca são reclassificados e inbound desconhecido permanece restrito.
- Contatos com autorização verificável (indicação, cliente existente, base autorizada) entram pela
  página de aquisição ou por importação administrativa, com origem, data e texto da autorização.
- O primeiro contato comercial pode ser iniciado pelo Codex: cria a conversa no CRM se não existir,
  enfileira a mensagem individual e o worker do gateway enfileirado → enviado → entregue/lido.
  Não depende de mensagem recebida, histórico anterior ou intervenção do Rafael na conversa.
- Enfileirar não é enviar. Só o identificador externo do provedor comprova envio.
- A meta de campanha ("busque 30 clientes") é de **conversas comerciais estabelecidas**, não de
  empresas encontradas, telefones, mensagens enviadas, entregues ou lidas.
- Só conta como contato real: empresa real + WhatsApp válido + autorização + mensagem enviada +
  resposta humana relevante + conversa estabelecida. Cada empresa conta uma vez por campanha.
- Respostas automáticas, de ausência, de bot, número inválido, recusa imediata e duplicidade não contam.
- Pesquisa em lotes controlados com limites de duração, volume, custo e tentativas; ao atingir a meta,
  encerra-se a aquisição, mas não as negociações abertas.
- Verificação de número no WhatsApp **nunca** é contato comercial.
- Não desenvolver site completo antes de validar o canal e registrar a autorização.
- A ausência de telefone em uma fonte (ex.: OpenStreetMap) não é ausência definitiva de canal:
  consulte site institucional, páginas de contato públicas e outras fontes autorizadas, registrando a origem.
- Um lead inelegível não interrompe o processamento dos demais; registre o motivo e siga.
- Não contornar bloqueios, limites ou proteções anti-spam do WhatsApp.
