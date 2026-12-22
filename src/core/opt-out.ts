/**
 * Detecção conservadora de pedido de interrupção (opt-out).
 * Segurança jurídica e respeito ao cliente: na dúvida forte, pare o contato.
 * Retornar true NÃO apaga dados; apenas marca do_not_contact e pausa a conversa.
 */

const OPT_OUT_PATTERNS: ReadonlyArray<RegExp> = [
  /\b(pare|parar|encerre|encerrar)\b[^\n]{0,30}\b(de\s+)?(me\s+)?(mandar|enviar|receber|mensagens?)\b/i,
  /\bn[ãa]o\s+quero\s+(mais\s+)?(receber|mensagens|contato|nada)\b/i,
  /\bn[ãa]o\s+me\s+(mande|envie|perturbe|chame)\b/i,
  /\b(me\s+)?(tire|remova|exclua)\b[^\n]{0,20}\b(lista|contato|cadastro)\b/i,
  /\bdescadastr\w*/i,
  /\bbloque(ei|ar|ado)\b/i,
  /\b(stop|unsubscribe|opt[\s-]?out|do not contact|don't contact me)\b/i,
];

export interface OptOutDetection {
  optOut: boolean;
  matchedPattern?: string;
}

export function detectOptOut(text: string): OptOutDetection {
  for (const pattern of OPT_OUT_PATTERNS) {
    if (pattern.test(text)) {
      return { optOut: true, matchedPattern: pattern.source };
    }
  }
  return { optOut: false };
}
