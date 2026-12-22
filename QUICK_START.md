# QUICK_START.md

Guia curto para o Rafael instalar, configurar e operar o Luminor Sales Autopilot no Windows.

## 1. Requisitos

- Windows 11
- Node.js LTS **>= 22** e npm
- Git
- Google Chrome (ou Edge) instalado
- Codex conectado a servidores MCP
- Celular com WhatsApp (para a sessão)
- Conta Netlify + token pessoal

## 2. Instalar

```powershell
git clone https://github.com/rafaelvalquer/Luminor-Sales-Autopilot.git
cd Luminor-Sales-Autopilot
npm run install:app
```

O instalador roda `npm ci`, instala Site Factory e dashboard, detecta o navegador, cria o `.env`
com tokens aleatórios, aplica migrações, gera `data/codex-mcp-config.json` e valida com testes.

## 3. Configurar

- **PIX**: abra o painel ou edite `PIX_KEY` no `.env` (nunca versione a chave).
- **Netlify**: `npm run netlify:login` (o token é digitado oculto e salvo no `.env`).
- **WhatsApp**: inicie os serviços e escaneie o QR (veja abaixo).

## 4. Iniciar

```powershell
npm run app:start
```

- Painel: http://127.0.0.1:4780
- Diagnóstico: `npm run doctor`
- Parar: `npm run app:stop`

## 5. Conectar o Codex

Use o conteúdo de `data/codex-mcp-config.json` na configuração de MCP do Codex.

## 6. Conectar o WhatsApp

1. Peça ao Codex para gerar o link de conexão (ferramenta `whatsapp_connect_page`) ou abra o painel em Conversas.
2. Escaneie o QR com o celular do Rafael.
3. A sessão fica salva; não é necessário escanear de novo a cada uso.

## 7. Operar pelo Codex

Exemplos de comandos naturais:

- "Busque 30 clientes." → campanha com meta de **30 conversas comerciais estabelecidas**
  (não 30 empresas nem 30 mensagens).
- "Verifique as mensagens pendentes e continue as negociações."
- "Mostre o relatório da campanha."
- "Mostre os clientes aguardando pagamento."
- "Pause todas as campanhas."

O Codex usa as ferramentas MCP e os checkpoints persistentes. O painel é opcional para acompanhar.

### O que o Codex faz em "Busque 30 clientes"

1. Garante os serviços locais e, se necessário, pede a conexão do WhatsApp (QR).
2. Confere a autorização operacional persistente (`outreach_autonomy_status`).
3. Pesquisa empresas em lotes controlados, deduplica e prioriza sem site/presença fraca.
4. Valida o número comercial no WhatsApp (existir conta não é autorização nem conversa).
5. Registra a autorização do destinatário quando houver.
6. Analisa a identidade visual, cria/valida/publica a demonstração.
7. Envia a primeira abordagem individual com `conversation_start_outreach` ou
   `outreach_start_batch` (cria a conversa se não existir e enfileira a mensagem; o worker envia pelo
   gateway). Um lead inelegível não interrompe o lote.
8. Passa a processar respostas.
9. Só conta cliente quando há resposta humana relevante e conversa estabelecida.
10. Continua até a meta ou até um limite operacional legítimo (duração, volume, tentativas),
    apresentando o resultado parcial.
11. Conduz negociações, envia PIX e transfere para o Rafael quando o pagamento for informado.

### Autorização operacional do Codex (uma vez)
A autonomia operacional é persistente e separada da autorização do destinatário. Sem ela, o Codex
não inicia abordagens. Com `x-admin-token` configurado:

```powershell
Invoke-RestMethod -Method Put -Uri http://127.0.0.1:4780/internal/admin/outreach/autonomy `
  -Headers @{ "x-admin-token" = $env:LUMINOR_ADMIN_TOKEN; "content-type" = "application/json" } `
  -Body '{"enabled":true,"maxPerHour":10,"maxPerDay":50}'
```

Revogar é o mesmo endpoint com `{"enabled":false}`. A autorização do destinatário continua sendo
registrada por lead (`lead_set_contact_authorization`) e nunca é inferida apenas de um telefone público.

O dashboard (Campanhas) mostra meta, estabelecidas, restantes, aguardando, recusadas, inválidas,
descartadas, limites, taxas e receita. Números encontrados, mensagens enviadas/entregues/lidas e
respostas automáticas **não** contam como contato.

### Página de aquisição de interessados

Com a API rodando, abra `http://127.0.0.1:4780/pedir-demonstracao`. O formulário pede uma demonstração
gratuita e registra consentimento explícito para contato pelo WhatsApp (origem, data, finalidade e
texto aceito). É a forma correta de obter autorização do destinatário sem inferi-la de um telefone
público. O endpoint é `POST /public/demo-request` (honeypot + limite por IP).

## 8. Regras que nunca mudam

- Site: R$ 297,00 no primeiro ano (domínio + hospedagem inclusos).
- Ou entrada de R$ 148,50 + saldo de R$ 148,50 após aprovação.
- Renovação: R$ 99,00/ano.
- Sem descontos.
- PIX direto; sem gateway financeiro.
- Pagamento só é confirmado pelo Rafael, manualmente.
- Após o cliente informar pagamento, o atendimento é transferido para o Rafael.
