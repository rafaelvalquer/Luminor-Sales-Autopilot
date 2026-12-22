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

1. Peça ao Codex para gerar o link de conexão (ferramenta/rota `connect-page`), ou abra o painel em Conversas.
2. Escaneie o QR com o celular do Rafael.
3. A sessão fica salva; não é necessário escanear de novo a cada uso.

## 7. Operar pelo Codex

Exemplos de comandos naturais:

- "Busque 30 potenciais clientes e inicie uma campanha comercial."
- "Verifique as mensagens pendentes e continue as negociações."
- "Mostre os clientes aguardando pagamento."
- "Pause todas as campanhas."

O Codex usa as ferramentas MCP e os checkpoints persistentes. O painel é opcional para acompanhar.

## 8. Regras que nunca mudam

- Site: R$ 297,00 no primeiro ano (domínio + hospedagem inclusos).
- Ou entrada de R$ 148,50 + saldo de R$ 148,50 após aprovação.
- Renovação: R$ 99,00/ano.
- Sem descontos.
- PIX direto; sem gateway financeiro.
- Pagamento só é confirmado pelo Rafael, manualmente.
- Após o cliente informar pagamento, o atendimento é transferido para o Rafael.
