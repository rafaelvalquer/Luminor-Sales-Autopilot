/**
 * Gera os 10 sites de referência (um por família) usando a Site Factory real.
 * Uso: npm run site:references
 * Saída: sites-out/reference/** + manifest em sites-out/reference/manifest.json
 * Não versionar artefatos (sites-out é ignorado).
 */
import "dotenv/config";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { openDatabase } from "../src/db/client.js";
import { listLayoutFamilies } from "../src/domain/layout-families.js";
import { createServices } from "../src/services/app.js";

interface ReferenceSpec {
  family: string;
  company: string;
  segment: string;
  city: string;
  phone: string;
  palette: { primary: string; secondary: string; background: string; text: string };
  fonts: { heading: string; body: string };
  hero: string;
  subtitle: string;
  intro: string;
  services: Array<[string, string]>;
  highlight: string;
  stats: Array<[string, string]>;
  portfolio: Array<[string, string]>;
  faq: Array<[string, string]>;
}

const SPECS: ReferenceSpec[] = [
  {
    family: "barbearia", company: "Barbearia Navalha", segment: "Barbearia", city: "Campinas - SP", phone: "11999990001",
    palette: { primary: "#1c1917", secondary: "#c2853b", background: "#faf8f5", text: "#2d2a26" },
    fonts: { heading: "Oswald", body: "Inter" },
    hero: "Tradição no corte, precisão no acabamento", subtitle: "Corte masculino, barba e cuidado com hora marcada.",
    intro: "Uma barbearia de bairro com atendimento próximo, ambiente climatizado e profissionais experientes.",
    services: [["Corte masculino", "Tesoura e máquina com finalização."], ["Barba completa", "Toalha quente, navalha e hidratação."], ["Combo corte + barba", "O pacote completo para o dia a dia."]],
    highlight: "Hora marcada sem espera",
    stats: [["+12", "anos de estrada"], ["4.9", "avaliação média"], ["+3 mil", "clientes atendidos"]],
    portfolio: [["Corte clássico", "Acabamento na tesoura."], ["Barba desenhada", "Contorno e hidratação."]],
    faq: [["Precisa agendar?", "Recomendamos hora marcada pelo WhatsApp."], ["Atende crianças?", "Sim, a partir de 6 anos."]],
  },
  {
    family: "beleza_estetica", company: "Studio Aurora Beauty", segment: "Salão de beleza e estética", city: "Belo Horizonte - MG", phone: "11999990002",
    palette: { primary: "#7c2d5b", secondary: "#e7b4c9", background: "#fffafc", text: "#2a1a22" },
    fonts: { heading: "Playfair Display", body: "Nunito Sans" },
    hero: "Sua beleza com um olhar autoral", subtitle: "Cabelo, unhas, maquiagem e skincare em um só lugar.",
    intro: "Um estúdio acolhedor que combina técnica e escuta para realçar o que é seu, com produtos de qualidade.",
    services: [["Cabelo", "Corte, coloração e tratamento."], ["Unhas", "Manicure, pedicure e alongamento."], ["Skincare", "Limpeza de pele e hidratação."]],
    highlight: "Atendimento por hora marcada",
    stats: [["+8", "anos de studio"], ["+2 mil", "clientes"], ["5", "especialistas"]],
    portfolio: [["Transformação de cor", "Louro iluminado."], ["Noiva", "Penteado e maquiagem."]],
    faq: [["Como agendar?", "Chame no WhatsApp e escolha o horário."], ["Tem estacionamento?", "Sim, em frente ao salão."]],
  },
  {
    family: "clinica_odontologia", company: "Clínica Sorriso Vivo", segment: "Odontologia", city: "Curitiba - PR", phone: "11999990003",
    palette: { primary: "#0f5f6b", secondary: "#7cc6c0", background: "#f7fbfb", text: "#123033" },
    fonts: { heading: "Sora", body: "Inter" },
    hero: "Cuidar do seu sorriso é o nosso ofício", subtitle: "Clínica geral, estética e ortodontia com tecnologia atual.",
    intro: "Equipe multidisciplinar, diagnóstico cuidadoso e planos de tratamento explicados sem pressa.",
    services: [["Clínica geral", "Prevenção, limpeza e restauração."], ["Ortodontia", "Alinhadores e aparelho fixo."], ["Estética dental", "Clareamento e lentes."]],
    highlight: "Diagnóstico sem pressa",
    stats: [["+15", "anos"], ["+9 mil", "sorrisos"], ["6", "especialidades"]],
    portfolio: [["Lentes de contato", "Harmonização do sorriso."], ["Clareamento", "Protocolo conservador."]],
    faq: [["Atende convênios?", "Consulte pelo WhatsApp os convênios atendidos."], ["Primeira avaliação?", "Agende uma consulta de diagnóstico."]],
  },
  {
    family: "oficina_automotiva", company: "Oficina Torque Certo", segment: "Oficina automotiva", city: "São Paulo - SP", phone: "11999990004",
    palette: { primary: "#111827", secondary: "#f59e0b", background: "#f8fafc", text: "#1f2937" },
    fonts: { heading: "Barlow Condensed", body: "Barlow" },
    hero: "Seu carro em boas mãos", subtitle: "Diagnóstico, manutenção preventiva e reparos com transparência.",
    intro: "Oficina com equipamentos atuais, orçamento claro antes do serviço e garantia no que fazemos.",
    services: [["Revisão preventiva", "Checklist completo por quilometragem."], ["Freios e suspensão", "Segurança em primeiro lugar."], ["Diagnóstico eletrônico", "Leitura de falhas e injeção."]],
    highlight: "Orçamento antes do serviço",
    stats: [["+10", "anos"], ["+7 mil", "veículos"], ["12", "meses de garantia"]],
    portfolio: [["Motor revisado", "Retífica e montagem."], ["Suspensão completa", "Troca de conjunto."]],
    faq: [["Precisa agendar?", "Sim, para diagnóstico e revisão."], ["Dá garantia?", "Sim, 12 meses nos serviços."]],
  },
  {
    family: "restaurante", company: "Casa Trovador", segment: "Restaurante", city: "Porto Alegre - RS", phone: "11999990005",
    palette: { primary: "#7f1d1d", secondary: "#eab308", background: "#fffbeb", text: "#292524" },
    fonts: { heading: "Fraunces", body: "Work Sans" },
    hero: "Comida de verdade, feita no ritmo da casa", subtitle: "Almoço executivo, pratos autorais e sobremesas caseiras.",
    intro: "Um restaurante de bairro com ingredientes frescos, receitas próprias e ambiente para ir em família.",
    services: [["Almoço executivo", "Prato do dia com entrada e sobremesa."], ["Pratos autorais", "Receitas da casa para jantar."], ["Sobremesas", "Tortas e doces feitos aqui."]],
    highlight: "Ingredientes frescos",
    stats: [["+9", "anos"], ["4.8", "no Google"], ["+120", "lugares"]],
    portfolio: [["Menu degustação", "Cinco tempos da casa."], ["Eventos", "Aniversários e confraternizações."]],
    faq: [["Precisa reservar?", "Para grupos, sim. Chame no WhatsApp."], ["Tem opções vegetarianas?", "Sim, todos os dias."]],
  },
  {
    family: "servicos_gerais", company: "Reforma Certa Serviços", segment: "Reformas e elétrica", city: "Guarulhos - SP", phone: "11999990006",
    palette: { primary: "#1d4ed8", secondary: "#f97316", background: "#f8fafc", text: "#0f172a" },
    fonts: { heading: "Archivo", body: "Inter" },
    hero: "Reforma sem dor de cabeça", subtitle: "Elétrica, hidráulica, pintura e pequenos reparos com orçamento claro.",
    intro: "Equipe própria, prazo combinado e limpeza no fim do serviço. Atendemos residências e comércios.",
    services: [["Elétrica", "Tomadas, quadros e iluminação."], ["Hidráulica", "Vazamentos e instalações."], ["Pintura e reparos", "Ambientes internos e externos."]],
    highlight: "Prazo combinado",
    stats: [["+6", "anos"], ["+900", "serviços"], ["24h", "retorno de orçamento"]],
    portfolio: [["Apartamento completo", "Reforma de 60 m²."], ["Loja comercial", "Elétrica e pintura."]],
    faq: [["Atende fim de semana?", "Emergências, sim."], ["Emite nota?", "Sim, para pessoa física e jurídica."]],
  },
  {
    family: "arquitetura_marcenaria", company: "Estúdio Linha & Madeira", segment: "Arquitetura e marcenaria", city: "Florianópolis - SC", phone: "11999990007",
    palette: { primary: "#3f3f37", secondary: "#b08968", background: "#faf9f6", text: "#2b2b26" },
    fonts: { heading: "Cormorant Garamond", body: "Karla" },
    hero: "Espaços que envelhecem bem", subtitle: "Projeto de interiores e marcenaria sob medida.",
    intro: "Desenhamos e executamos com atenção ao detalhe, madeira de origem responsável e uso real de cada espaço.",
    services: [["Projeto de interiores", "Do conceito ao detalhamento."], ["Marcenaria sob medida", "Móveis planejados."], ["Execução e obra", "Acompanhamento completo."]],
    highlight: "Projeto e execução juntos",
    stats: [["+11", "anos"], ["+180", "projetos"], ["2", "prêmios"]],
    portfolio: [["Cozinha integrada", "Madeira e pedra natural."], ["Home office", "Marcenaria compacta."]],
    faq: [["Quanto tempo leva?", "Depende do escopo; o prazo é combinado no projeto."], ["Atende fora da cidade?", "Sim, mediante avaliação."]],
  },
  {
    family: "petshop", company: "Bicho Amigo Pet", segment: "Pet shop e veterinária", city: "Ribeirão Preto - SP", phone: "11999990008",
    palette: { primary: "#0e7490", secondary: "#fbbf24", background: "#f8fdfd", text: "#0f3038" },
    fonts: { heading: "Baloo 2", body: "Nunito" },
    hero: "Cuidado de verdade para o seu melhor amigo", subtitle: "Banho, tosa, veterinária e produtos selecionados.",
    intro: "Uma equipe que ama bichos e trata cada pet com paciência, do banho de rotina à consulta veterinária.",
    services: [["Banho e tosa", "Produtos hipoalergênicos."], ["Veterinária", "Consultas e vacinação."], ["Loja", "Ração, brinquedos e acessórios."]],
    highlight: "Equipe que ama bichos",
    stats: [["+5", "anos"], ["+4 mil", "pets"], ["3", "veterinários"]],
    portfolio: [["Tosa bebê", "Resultado e cuidados."], ["Day care", "Espaço e recreação."]],
    faq: [["Precisa vacina para banho?", "Sim, vacinas em dia são obrigatórias."], ["Busca e leva?", "Consulte disponibilidade."]],
  },
  {
    family: "corporativo", company: "Vaquer & Associados", segment: "Advocacia", city: "Brasília - DF", phone: "11999990009",
    palette: { primary: "#1e293b", secondary: "#94a3b8", background: "#f8fafc", text: "#0f172a" },
    fonts: { heading: "Libre Baskerville", body: "Source Sans 3" },
    hero: "Estratégia jurídica com clareza", subtitle: "Direito empresarial, trabalhista e consultoria preventiva.",
    intro: "Atuação consultiva e contenciosa com comunicação objetiva e acompanhamento próximo do cliente.",
    services: [["Empresarial", "Contratos e governança."], ["Trabalhista", "Prevenção e defesa."], ["Consultoria", "Pareceres e auditoria."]],
    highlight: "Comunicação objetiva",
    stats: [["+18", "anos"], ["+300", "casos"], ["6", "advogados"]],
    portfolio: [["Reestruturação societária", "Holding familiar."], ["Compliance trabalhista", "Programa de prevenção."]],
    faq: [["Como funciona a consulta?", "Primeira conversa para entender o caso."], ["Atende remotamente?", "Sim, com reuniões online."]],
  },
  {
    family: "pousada_turismo", company: "Pousada Serra Serena", segment: "Pousada", city: "Monte Verde - MG", phone: "11999990010",
    palette: { primary: "#365314", secondary: "#d4a373", background: "#fbfaf6", text: "#27321a" },
    fonts: { heading: "Lora", body: "Mulish" },
    hero: "Sua pausa na serra, sem pressa", subtitle: "Chalés com lareira, café da manhã mineiro e trilhas por perto.",
    intro: "Uma pousada pequena e acolhedora, feita para descansar, olhar a montanha e comer bem.",
    services: [["Chalés", "Lareira, varanda e vista."], ["Café da manhã", "Produtos locais, feito na hora."], ["Experiências", "Trilhas e passeios guiados."]],
    highlight: "Café da manhã mineiro",
    stats: [["+7", "anos"], ["4.9", "avaliação"], ["8", "chalés"]],
    portfolio: [["Chalé Mineiro", "Lareira e varanda."], ["Trilha do Mirante", "Passeio guiado."]],
    faq: [["Aceita pets?", "Sim, em chalés selecionados."], ["Tem estacionamento?", "Sim, gratuito."]],
  },
];

function svg(color: string, accent: string, _label: string, variant = 0): string {
  const gid = `g${variant}`;
  const rid = `r${variant}`;
  const fid = `f${variant}`;
  const sid = `s${variant}`;
  const compositions = [
    `<circle cx="620" cy="140" r="210" fill="url(#${rid})" filter="url(#${sid})"/><circle cx="150" cy="500" r="160" fill="#ffffff" opacity="0.10"/><path d="M0 470 Q 260 360 520 470 T 800 430" stroke="#ffffff" stroke-opacity="0.28" fill="none" stroke-width="1.5"/>`,
    `<rect x="70" y="90" width="310" height="400" rx="6" fill="#ffffff" opacity="0.06"/><circle cx="600" cy="340" r="170" fill="url(#${rid})" filter="url(#${sid})"/><path d="M70 520 H730" stroke="#ffffff" stroke-opacity="0.22"/>`,
    `<path d="M-40 520 L280 160 L520 420 L840 90" stroke="#ffffff" stroke-opacity="0.24" fill="none" stroke-width="2"/><circle cx="280" cy="160" r="120" fill="url(#${rid})" filter="url(#${sid})"/><circle cx="520" cy="420" r="7" fill="#ffffff" opacity="0.7"/>`,
    `<circle cx="400" cy="300" r="230" fill="none" stroke="#ffffff" stroke-opacity="0.18"/><circle cx="400" cy="300" r="150" fill="url(#${rid})" filter="url(#${sid})"/><circle cx="400" cy="300" r="70" fill="#ffffff" opacity="0.08"/>`,
  ];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 800 600">
  <defs>
    <linearGradient id="${gid}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${color}"/>
      <stop offset="0.65" stop-color="${accent}" stop-opacity="0.85"/>
      <stop offset="1" stop-color="${color}"/>
    </linearGradient>
    <radialGradient id="${rid}">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.55"/>
      <stop offset="1" stop-color="${accent}" stop-opacity="0"/>
    </radialGradient>
    <filter id="${sid}"><feGaussianBlur stdDeviation="34"/></filter>
    <filter id="${fid}"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="3" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/><feComponentTransfer><feFuncA type="linear" slope="0.22"/></feComponentTransfer></filter>
  </defs>
  <rect width="800" height="600" fill="url(#${gid})"/>
  ${compositions[variant % compositions.length]}
  <rect width="800" height="600" filter="url(#${fid})" opacity="0.55"/>
</svg>`;
}

const premiumMode = process.argv.includes("--premium");
const PREMIUM_FAMILIES = ["barbearia", "clinica_odontologia", "restaurante", "oficina_automotiva", "beleza_estetica"];
const SPECS_TO_BUILD = premiumMode ? SPECS.filter((spec) => PREMIUM_FAMILIES.includes(spec.family)) : SPECS;
const referenceDir = resolve(process.argv.find((arg) => arg.startsWith("--dir="))?.slice("--dir=".length) ?? "sites-out/reference");

const dbPath = resolve(premiumMode ? "data/reference-premium.db" : "data/reference-sites.db");
rmSync(dbPath, { force: true });
const handle = openDatabase({ path: dbPath });
const services = createServices({
  db: handle.db,
  pixKeyType: "PHONE",
  pixKey: "+5511999999999",
  siteFactory: {
    config: {
      factoryDir: resolve("site-factory"),
      workDir: resolve("data/site-work"),
      outputDir: resolve("sites-out"),
      assetRoots: [resolve("data/reference-assets"), resolve("data/media")],
      buildTimeoutMs: 180_000,
    },
  },
});

const assetsDir = resolve("data/reference-assets");
mkdirSync(assetsDir, { recursive: true });
const manifest: Array<{ family: string; label: string; siteId: string; buildId: string; outputPath: string }> = [];

try {
  for (const spec of SPECS_TO_BUILD) {
    const images = ["01", "02", "03", "04", "05"].map((n, index) => {
      const path = join(assetsDir, `${spec.family}-${n}.svg`);
      writeFileSync(path, svg(spec.palette.primary, spec.palette.secondary, `${spec.company.split(" ")[0]} ${n}`, index));
      return path;
    });

    const lead = services.leads.upsert({
      companyName: spec.company,
      phone: spec.phone,
      source: "reference_site",
      city: spec.city,
      segment: spec.segment,
      contactAuthorized: true,
      consentSource: "referência interna (site de demonstração)",
      notes: "Site de referência visual (dados de demonstração).",
    });

    services.brand.upsert(lead.id, {
      companyName: { value: spec.company, source: "referência interna", confidence: "provided" },
      segment: { value: spec.segment, source: "referência interna", confidence: "provided" },
      logoPath: null,
      colors: { primary: spec.palette.primary, secondary: spec.palette.secondary, background: spec.palette.background, text: spec.palette.text },
      typography: spec.fonts,
      style: spec.family === "corporativo" ? "classic" : spec.family === "petshop" ? "playful" : "modern",
      positioning: { value: spec.subtitle, source: "referência interna", confidence: "provided" },
      productsServices: spec.services.map(([name]) => ({ value: name, source: "referência interna", confidence: "provided" })),
      photos: images.map((path, index) => ({ path, alt: `Elemento gráfico ${index + 1}`, authorized: true, source: "gerado pela Luminor" })),
      openingHours: [{ label: "Seg-Sex", value: "09:00-19:00" }, { label: "Sábado", value: "09:00-14:00" }],
      social: {},
      differentiators: [{ value: spec.highlight, source: "referência interna", confidence: "provided" }],
      verifiedInfo: [],
    });
    services.brand.validate(lead.id);

    const site = services.siteFactory.create({
      leadId: lead.id,
      name: `[REF] ${spec.company}`,
      templateFamily: spec.family,
      purpose: "authorized_other",
      content: {
        hero: { title: spec.hero, subtitle: spec.subtitle, ctaLabel: "Falar no WhatsApp", eyebrow: spec.segment },
        about: { title: `Sobre ${spec.company}`, paragraphs: [spec.intro] },
        services: spec.services.map(([name, description]) => ({ name, description })),
        differentiators: [spec.highlight, "Atendimento próximo", "Orçamento claro"],
        stats: spec.stats.map(([value, label]) => ({ value, label })),
        portfolio: spec.portfolio.map(([title, description]) => ({ title, description })),
        gallery: images.map((path, index) => ({ path, alt: `Elemento gráfico ${index + 1} de ${spec.company}` })),
        testimonials: [],
        hours: [{ label: "Segunda a sexta", value: "09:00 às 19:00" }, { label: "Sábado", value: "09:00 às 14:00" }],
        location: { addressLine: "Rua de Referência, 100 - Centro", city: spec.city, mapsUrl: "https://maps.google.com/?q=Rua+de+Referencia+100" },
        faq: spec.faq.map(([question, answer]) => ({ question, answer })),
        contact: { whatsapp: spec.phone, email: "contato@example.com", formEnabled: true },
        seo: {
          title: `${spec.company} - ${spec.segment}`,
          description: `${spec.subtitle} Referência visual gerada pela Luminor Software.`,
          keywords: [spec.segment.toLowerCase(), spec.city.split(" - ")[0]!.toLowerCase()],
        },
      },
    });

    const build = await services.siteFactory.generate(site.id, { environment: "demo" });
    manifest.push({
      family: spec.family,
      label: listLayoutFamilies().find((family) => family.id === spec.family)?.label ?? spec.family,
      siteId: site.id,
      buildId: build.build.id,
      outputPath: build.outputPath,
    });
    console.log(`[ok] ${spec.family} -> ${build.outputPath}`);
  }

  mkdirSync(referenceDir, { recursive: true });
  writeFileSync(join(referenceDir, "manifest.json"), JSON.stringify(manifest, null, 2));
  console.log(`\n${manifest.length} sites de referência gerados em ${referenceDir}.`);
} finally {
  handle.close();
}
