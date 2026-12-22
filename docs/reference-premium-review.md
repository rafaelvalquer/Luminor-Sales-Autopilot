# Revisão visual - 5 sites de referência premium

Data: 2026-12-22. Revisão feita pelo Codex (inspeção das screenshots reais).
Regra: somente evidência real. Nenhuma aprovação estética foi inventada.

## Como reproduzir

```powershell
npm run site:references:premium   # 5 builds Astro reais
npm run site:screenshots:premium  # desktop 1440 + mobile 390, overflow 360/768/1440
npm run site:lighthouse:premium   # performance/acessibilidade/boas práticas/SEO
```

Artefatos (não versionados, em `sites-out/reference-premium/`):

- `manifest.json`
- `quality-report.json` (overflow, erros de console e carregamento de imagens)
- `screenshots/<família>-desktop.png` e `<família>-mobile.png`
- `lighthouse-report.json` + `lighthouse/<família>.json`

## Checagens objetivas

- 5/5 builds Astro reais concluídos.
- 0 overflow horizontal em 360, 768 e 1440 em todos os sites.
- 0 erros de console em todos os sites.
- 0 imagens não carregadas (o harness força o carregamento antes do screenshot full-page).
- Responsividade mobile revisada em 390px.

## Notas visuais (0-10) - inspeção do Codex

Critérios da missão: fidelidade à identidade, modernidade, profissionalismo, diferenciação,
hierarquia, tipografia, imagens, responsividade, clareza da oferta e conversão.

| Site | Identidade | Modernidade | Profissionalismo | Diferenciação | Hierarquia | Tipografia | Imagens | Responsivo | Oferta | Conversão | Média |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Barbearia Navalha | 8,0 | 8,5 | 8,5 | 8,0 | 8,5 | 8,5 | 7,5 | 9,0 | 8,5 | 8,5 | **8,35** |
| Clínica Sorriso Vivo | 8,5 | 8,5 | 9,0 | 8,0 | 8,5 | 8,5 | 7,5 | 9,0 | 8,5 | 8,5 | **8,45** |
| Casa Trovador | 8,5 | 8,5 | 8,5 | 8,5 | 9,0 | 9,0 | 7,5 | 9,0 | 8,5 | 8,5 | **8,55** |
| Oficina Torque Certo | 8,0 | 8,5 | 8,5 | 8,0 | 8,5 | 8,0 | 7,5 | 9,0 | 8,5 | 8,0 | **8,25** |
| Studio Aurora Beauty | 8,5 | 9,0 | 9,0 | 8,5 | 9,0 | 9,0 | 7,5 | 9,0 | 8,5 | 8,5 | **8,65** |

## O que foi significativamente melhorado

- Fontes reais da marca carregadas com fallback (antes as famílias eram declaradas, mas não carregadas).
- Design system com escala tipográfica fluida, ritmo de seções, `@layer base` correto (utilitários
  vencem resets), foco visível, seleção, `prefers-reduced-motion`.
- Hero com hierarquia maior, metadados de credibilidade, card de destaque sobre a imagem.
- Serviços com numeração, hover, variações distintas (linhas, cards, features, compacta).
- Galeria corrigida: imagens preenchem de fato as caixas (bug de `height: auto` sobre `h-full`),
  grid masonry com altura consistente, variantes uniform/strip/feature.
- About, diferenciais, estatísticas, FAQ, CTA, horários, localização e contato redesenhados.
- Imagens de referência com composição abstrata autoral, gradientes e grão (sem texto de placeholder).

## Ressalvas honestas

- Os critérios de **imagens** e, em parte, **identidade** ficam abaixo de 8,5: os dados de referência
  não têm fotografias reais nem logotipo oficial. A alternativa seria inventar fotos/logo, o que é
  proibido. As imagens são arte abstrata autorizada, coerente com a marca.
- Nenhuma avaliação real ou depoimento foi inventado; a seção de depoimentos permanece vazia quando
  não há conteúdo real.
- Portanto, os 5 são **referências aprovadas com ressalvas**, não sites de cliente aprovados para
  produção. Produção exige identidade e fotos autorizadas do cliente.

## Lighthouse (resultado final)

`npm run site:lighthouse:premium` (2026-12-22):

| Site | Performance | Acessibilidade | Boas práticas | SEO |
| --- | --- | --- | --- | --- |
| Barbearia | 99 | 96 | 100 | 66 |
| Beleza | 100 | 96 | 100 | 66 |
| Clínica | 99 | 96 | 100 | 66 |
| Oficina | 100 | 96 | 100 | 66 |
| Restaurante | 100 | 96 | 100 | 66 |

Todos acima da meta de 90 em performance, acessibilidade e boas práticas. SEO de demonstração é 66
por `noindex, nofollow` intencional; deve ser revalidado em build de produção com domínio real.

Nota técnica: a primeira execução da Oficina ficou em 87 de performance por causa do carregamento
bloqueante das fontes externas. O carregamento foi postergado para depois do evento `load`, com
`display=optional`; a Oficina passou a 99/100 sem perder as fontes da marca.
