/**
 * Classificação determinística de respostas recebidas no WhatsApp.
 *
 * Regra de ouro: uma resposta automática, de ausência, de bot, de número
 * inválido ou uma recusa NÃO pode ser contabilizada como contato comercial
 * real. Só uma resposta humana relevante pode estabelecer conversa.
 *
 * Heurística conservadora: na dúvida, a resposta NÃO é contabilizada
 * automaticamente; o Codex pode revisar o contexto e reclassificar via MCP.
 */

export const RESPONSE_KINDS = [
  "human_interest",
  "human_neutral",
  "human_refusal",
  "auto_reply",
  "absence",
  "bot",
  "invalid_number",
  "opt_out",
  "unknown",
] as const;

export type ResponseKind = (typeof RESPONSE_KINDS)[number];

export interface ResponseClassification {
  kind: ResponseKind;
  /** Escrito por uma pessoa? (automáticas/ausência/bot/número inválido = false) */
  isHuman: boolean;
  /** Resposta automática, ausência, bot ou número inválido. */
  isAutomatic: boolean;
  /** Recusa explícita do produto/abordagem. */
  isRefusal: boolean;
  /** Pedido de interrupção definitivo. */
  isOptOut: boolean;
  /** Número inexistente no WhatsApp. */
  isInvalidNumber: boolean;
  /** Resposta humana relevante que pode estabelecer conversa. */
  establishesConversation: boolean;
  /** Evidências textuais que motivaram a classificação (auditabilidade). */
  matched: string[];
}

interface Rule {
  kind: ResponseKind;
  pattern: RegExp;
}

// Ordem importa: primeiro sinais automáticos/ inválidos, depois recusa/opt-out,
// por último interesse humano. A primeira regra vencedora define o tipo base.
const AUTOMATIC_RULES: Rule[] = [
  {
    kind: "invalid_number",
    pattern:
      /\b(n[úu]mero|telefone|contato)\b[^\n]{0,40}\b(inv[áa]lido|incorreto|inexistente|n[ãa]o existe)\b|\bn[ãa]o (existe|est[áa]) (nesse|neste) n[úu]mero\b|\bwhatsapp\b[^\n]{0,30}\bn[ãa]o (existe|est[áa] dispon[íi]vel)\b/i,
  },
  {
    kind: "absence",
    pattern:
      /\b(fora do (escrit[óo]rio|hor[áa]rio)|aus[êe]ncia|de f[ée]rias|em f[ée]rias|volt(arei|amos)|retorno (em|no dia)|estamos fechados|n[ãa]o estamos dispon[íi]veis)\b/i,
  },
  {
    kind: "bot",
    pattern:
      /\b(chatbot|robozinho|rob[ôo] de atendimento|assistente virtual|atendimento eletr[ôo]nico|sou um (bot|rob[ôo]))\b/i,
  },
  {
    kind: "auto_reply",
    pattern:
      /\b(hor[áa]rio de atendimento|responda com|digite \d|escolha uma op[çc][ãa]o|menu de op[çc][õo]es|recebemos sua mensagem|sua mensagem foi recebida|retornaremos (em breve|assim que poss[íi]vel)|equipe responder[áa]|mensagem autom[áa]tica|resposta autom[áa]tica|gerada automaticamente|n[ãa]o responda a esta mensagem)\b/i,
  },
];

const OPT_OUT_RULE: Rule = {
  kind: "opt_out",
  pattern:
    /\b(n[ãa]o quero (mais )?(receber|mensagens|contato|nada)|n[ãa]o me (mande|envie|chame|perturbe)|me (tire|remova|exclua) da lista|descadastr\w*|pare de me (mandar|enviar)|bloqueei|unsubscribe|opt[\s-]?out|do not contact)\b/i,
};

const REFUSAL_RULE: Rule = {
  kind: "human_refusal",
  pattern:
    /\b(n[ãa]o tenho interesse|sem interesse|n[ãa]o quero (o site|o servi[çc]o|contratar)|dispenso|n[ãa]o preciso|agora n[ãa]o|n[ãa]o [ée] o momento|j[áa] tenho (site|quem fa[çc]a)|vou pensar|n[ãa]o obrigado)\b/i,
};

const INTEREST_RULES: Rule[] = [
  {
    kind: "human_interest",
    pattern:
      /\b(quanto (custa|fica|sai|é)|qual (o )?(valor|pre[çc]o)|valor|pre[çc]o|or[çc]amento|tenho interesse|me interessou|me interessa|pode (me )?(mandar|enviar|mostrar)|quero (saber|ver|contratar)|gostei|achei (legal|interessante|bacana)|faz sentido|mais informa[çc][õo]es|como funciona|me conta mais|quando (podemos|posso)|como fa[çz]emos|dispon[íi]vel)\b/i,
  },
  {
    kind: "human_interest",
    pattern: /\b(sim|claro|beleza|show|bora|vamos)\b[^\n]{0,40}\b(pode|quero|manda|envia|contratar|fechar)\b/i,
  },
];

const GREETING_RULE: Rule = {
  kind: "human_neutral",
  pattern:
    /^(oi|ol[áa]|bom dia|boa tarde|boa noite|tudo bem|opa|e a[íi])([,\s]+(tudo bem|tudo certo|beleza|por a[íi]))?[!.,?\s]*$/i,
};

function firstMatch(rules: Rule[], text: string): { kind: ResponseKind; matched: string } | null {
  for (const rule of rules) {
    const match = text.match(rule.pattern);
    if (match) return { kind: rule.kind, matched: match[0] };
  }
  return null;
}

export function classifyInboundResponse(text: string): ResponseClassification {
  const normalized = (text ?? "").replace(/\s+/g, " ").trim();
  const base = {
    isHuman: false,
    isAutomatic: false,
    isRefusal: false,
    isOptOut: false,
    isInvalidNumber: false,
    establishesConversation: false,
    matched: [] as string[],
  };

  if (normalized.length === 0) {
    return { ...base, kind: "unknown" };
  }

  const automatic = firstMatch(AUTOMATIC_RULES, normalized);
  if (automatic) {
    return {
      ...base,
      kind: automatic.kind,
      isAutomatic: true,
      isInvalidNumber: automatic.kind === "invalid_number",
      matched: [automatic.matched],
    };
  }

  const optOut = firstMatch([OPT_OUT_RULE], normalized);
  if (optOut) {
    return {
      ...base,
      kind: "opt_out",
      isHuman: true,
      isRefusal: true,
      isOptOut: true,
      matched: [optOut.matched],
    };
  }

  const refusal = firstMatch([REFUSAL_RULE], normalized);
  if (refusal) {
    return { ...base, kind: "human_refusal", isHuman: true, isRefusal: true, matched: [refusal.matched] };
  }

  const interest = firstMatch(INTEREST_RULES, normalized);
  if (interest) {
    return {
      ...base,
      kind: "human_interest",
      isHuman: true,
      establishesConversation: true,
      matched: [interest.matched],
    };
  }

  const greeting = firstMatch([GREETING_RULE], normalized);
  if (greeting) {
    return { ...base, kind: "human_neutral", isHuman: true, matched: [greeting.matched] };
  }

  // Texto livre sem sinal claro: NÃO conta automaticamente. O Codex decide no contexto.
  return { ...base, kind: "unknown" };
}

/** Uma resposta pode ser considerada humana relevante para a meta? */
export function isRelevantHumanResponse(kind: ResponseKind): boolean {
  return kind === "human_interest";
}

/** O contato pode avançar para "resposta humana recebida" (mesmo sem interesse)? */
export function isHumanResponse(kind: ResponseKind): boolean {
  return kind === "human_interest" || kind === "human_neutral" || kind === "human_refusal" || kind === "opt_out";
}

/** Reações automáticas não alteram o funil para frente, mas são auditadas. */
export function isAutomaticResponse(kind: ResponseKind): boolean {
  return kind === "auto_reply" || kind === "absence" || kind === "bot";
}
