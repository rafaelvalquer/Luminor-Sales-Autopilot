/**
 * Identidade do agente comercial.
 *
 * Regra: o agente fala no estilo do Rafael e pode usar a assinatura comercial
 * autorizada da Luminor, mas NUNCA afirma ser o Rafael pessoalmente nem finge
 * ser humano. Quando perguntarem, responde com leveza e honestidade.
 *
 * Funções puras: sem banco, sem rede, sem IA.
 */

export const IDENTITY_QUESTION_KINDS = ["is_rafael", "is_human", "is_bot"] as const;
export type IdentityQuestionKind = (typeof IDENTITY_QUESTION_KINDS)[number];

export interface IdentityQuestion {
  asked: boolean;
  kind: IdentityQuestionKind | null;
  matched: string | null;
}

export interface IdentityDisclosure extends IdentityQuestion {
  suggestedReply: string | null;
}

const RAFAEL_PATTERNS: RegExp[] = [
  /(?:^|[\s,.;!?])(?:voc[eê]|vc)\s+[ée]\s+(?:o\s+)?rafael(?=[\s?.,!]|$)/i,
  /[ée]\s+(?:voc[eê]|vc)\s*,?\s*(?:o\s+)?rafael(?=[\s?.,!]|$)/i,
  /[ée]\s+o\s+rafael(?=[\s?.,!]|$)/i,
  /fal(?:a|ando)\s+com\s+(?:o\s+)?rafael(?=[\s?.,!]|$)/i,
  /rafael\s+(?:aqui|falando|quem\s+fala)/i,
];

const BOT_PATTERNS: RegExp[] = [
  /(?:voc[eê]|vc)\s+[ée]\s+(?:um\s+)?(?:rob[ôo]|bot|ia|intelig[êe]ncia\s+artificial)(?=[\s?.,!]|$)/i,
  /[ée]\s+(?:um\s+)?(?:rob[ôo]|bot|ia)(?=[\s?.,!]|$)/i,
  /(?:rob[ôo]|bot|chatbot|atendimento\s+autom[áa]tico)[^\n]{0,15}\?/i,
];

const HUMAN_PATTERNS: RegExp[] = [
  /(?:voc[eê]|vc)\s+[ée]\s+(?:uma?\s+)?(?:pessoa|humano|humana|gente)(?=[\s?.,!]|$)/i,
  /[ée]\s+(?:uma?\s+)?(?:pessoa|humano|humana)\s+de\s+verdade/i,
  /quem\s+est[áa]\s+faland[od]/i,
  /posso\s+falar\s+com\s+(?:uma?\s+)?(?:pessoa|humano|atendente)/i,
];

function firstMatch(patterns: RegExp[], text: string): string | null {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) return match[0];
  }
  return null;
}

export function detectIdentityQuestion(text: string): IdentityQuestion {
  const normalized = (text ?? "").replace(/\s+/g, " ").trim();
  if (normalized.length === 0) return { asked: false, kind: null, matched: null };

  const rafael = firstMatch(RAFAEL_PATTERNS, normalized);
  if (rafael) return { asked: true, kind: "is_rafael", matched: rafael };

  const bot = firstMatch(BOT_PATTERNS, normalized);
  if (bot) return { asked: true, kind: "is_bot", matched: bot };

  const human = firstMatch(HUMAN_PATTERNS, normalized);
  if (human) return { asked: true, kind: "is_human", matched: human };

  return { asked: false, kind: null, matched: null };
}

/**
 * Resposta honesta e natural para cada tipo de pergunta.
 * Nunca contém "sou o Rafael" ou "aqui é o Rafael".
 */
export function buildIdentityDisclosure(
  text: string,
  options: { operatorName?: string } = {},
): IdentityDisclosure {
  const question = detectIdentityQuestion(text);
  if (!question.asked) return { ...question, suggestedReply: null };
  const operator = options.operatorName ?? "Rafael";

  let suggestedReply: string;
  switch (question.kind) {
    case "is_rafael":
      suggestedReply =
        `Oi! Aqui é o atendimento automatizado da Luminor, no estilo do ${operator}. ` +
        `Ele acompanha as conversas, mas quem fala com você agora é a automação da Luminor. ` +
        `Posso te mostrar a proposta do site?`;
      break;
    case "is_bot":
      suggestedReply =
        `Sou sim uma automação da Luminor, supervisionada pelo ${operator}. ` +
        `Mas te atendo de verdade: posso te mostrar como ficou a proposta do site para a sua empresa?`;
      break;
    case "is_human":
    default:
      suggestedReply =
        `Sou o atendimento automatizado da Luminor Software, supervisionado pelo ${operator}. ` +
        `Posso te ajudar com a proposta do site?`;
      break;
  }
  return { ...question, suggestedReply };
}
