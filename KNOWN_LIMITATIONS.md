# KNOWN_LIMITATIONS.md

Limitações conhecidas da versão atual (2026-12-22). Nada aqui deve ser escondido na operação.

## Bloqueios externos

- **WhatsApp real**: a sessão por QR exige o celular do Rafael; a homologação real de envio/recebimento não foi executada. O adaptador `whatsapp-web.js`, a ingestão e o worker estão implementados e testados com canal fake.
- **Token Netlify**: o token anterior foi exposto em conversa e precisa ser rotacionado com `npm run netlify:login`. O deploy demo real já foi homologado.
- **Registrador de domínios**: integração automática adiada. O CRM registra domínio, DNS/HTTPS manual, titularidade e renovação de R$ 99,00.
- **Autorização de produção**: nenhum contato comercial real, cobrança real ou publicação definitiva deve ocorrer sem autorização.

## Funcionalidades incompletas

- Quality Engine (Playwright/Lighthouse) executado por scripts nos sites de referência; ainda **não é um gate automático** dentro de `site_generate`/publicação por build.
- Homologação integrada de campanha com meta de 30 conversas ainda não implementada como cenário automatizado com contatos reais.
- Os dois comandos operacionais ("busque 30 clientes" e "verifique mensagens") têm ferramentas, funil e playbook, mas não foram validados ponta a ponta via MCP com WhatsApp real.
- Inicialização 100% automática de serviços pelo Codex: existem scripts (`app:start`, `doctor`) e a página `/connect/whatsapp`, mas o Codex ainda depende de o serviço estar rodando para o gateway.
- Dashboard: compila e é servido pela API; validação visual autenticada das telas ainda pendente.
- Restauração de backup não foi testada de forma destrutiva.
- Google Places exige chave própria; a prospecção padrão usa Overpass.
- Análise de site: proteção SSRF básica (hosts literais/privados, redirects revalidados); mitigação completa de DNS rebinding pendente.
- Lighthouse SEO de demonstração é baixo por noindex intencional; SEO de produção depende de domínio real.

## Adiado por decisão de escopo

- Gateway financeiro externo (removido por decisão: PIX direto + confirmação humana).
- SaaS multiempresa.
- Outros provedores de IA (Codex é a única IA).
