/**
 * Outreach Policy Engine (núcleo puro).
 *
 * Fonte única das decisões de comunicação comercial. Separa explicitamente:
 * - autorização OPERACIONAL do Rafael (Codex pode agir sem aprovar cada mensagem);
 * - classificação comercial do contato;
 * - disponibilidade do canal WhatsApp;
 * - permissão do DESTINATÁRIO;
 * - bloqueios, recusas, atendimento humano e estado da conversa;
 * - primeira abordagem x continuação de negociação x resposta a inbound.
 *
 * Não fabrica consentimento: apenas avalia o que está registrado.
 */

export const OUTREACH_ACTIONS = ["initiate_outreach", "continue_negotiation", "reply_inbound"] as const;
export type OutreachAction = (typeof OUTREACH_ACTIONS)[number];

export const OUTREACH_DECISION_CODES = [
  "allowed",
  "operational_authorization_missing",
  "contact_not_commercial",
  "codex_access_blocked",
  "do_not_contact",
  "recipient_authorization_missing",
  "no_phone",
  "whatsapp_invalid",
  "whatsapp_unverified",
  "conversation_paused",
  "conversation_human",
  "conversation_closed",
  "prior_outreach_pending",
  "prior_outreach_exists",
  "prior_send_uncertain",
  "rate_limited_hour",
  "rate_limited_day",
  "attempt_limit",
  "campaign_limit",
  "no_inbound_message",
] as const;

export type OutreachDecisionCode = (typeof OUTREACH_DECISION_CODES)[number];

export interface OutreachDecision {
  allowed: boolean;
  action: OutreachAction;
  code: OutreachDecisionCode;
  reason: string;
  details?: Record<string, unknown>;
}

export type WhatsAppChannelStatus = "unknown" | "unverified" | "available" | "invalid";

export interface OutreachPolicyContext {
  action: OutreachAction;
  operationalAutonomy: { enabled: boolean; maxPerHour: number; maxPerDay: number };
  contact: {
    classification: string;
    codexAccessBlocked: boolean;
    doNotContact: boolean;
    recipientAuthorized: boolean;
    whatsappStatus: WhatsAppChannelStatus;
    phone: string | null;
  };
  conversation: { status: string; assignedTo: string } | null;
  outreach: {
    /** Status de todas as mensagens outbound já registradas para o lead. */
    priorOutboundStatuses: string[];
    sentLastHour: number;
    sentLastDay: number;
    attemptCount: number;
    maxAttemptsPerLead: number;
    campaignOutreach: number;
    campaignMaxOutreach: number;
  };
  inbound: { received: boolean };
}

const COMMERCIAL_CLASSIFICATIONS = new Set(["business", "existing_client"]);
const SENT_STATUSES = new Set(["sent", "delivered", "read"]);

function decision(
  context: OutreachPolicyContext,
  allowed: boolean,
  code: OutreachDecisionCode,
  reason: string,
  details?: Record<string, unknown>,
): OutreachDecision {
  return { allowed, action: context.action, code, reason, ...(details ? { details } : {}) };
}

/**
 * Avalia a elegibilidade para qualquer modalidade de comunicação.
 * A ordem dos bloqueios é intencional: segurança/privacidade antes de regras de canal.
 */
export function evaluateOutreachEligibility(context: OutreachPolicyContext): OutreachDecision {
  const { contact, conversation, outreach } = context;

  if (contact.doNotContact) {
    return decision(context, false, "do_not_contact", "Lead marcado do_not_contact: nenhuma comunicação comercial.");
  }
  if (contact.codexAccessBlocked) {
    return decision(context, false, "codex_access_blocked", "Acesso do Codex bloqueado pelo administrador.");
  }
  if (!COMMERCIAL_CLASSIFICATIONS.has(contact.classification)) {
    return decision(context, false, "contact_not_commercial", "Contato pessoal ou não classificado: fora da operação comercial do Codex.", {
      classification: contact.classification,
    });
  }
const isFirstContact =
  context.action === "initiate_outreach";

if (!contact.recipientAuthorized) {
  return decision(
    context,
    false,
    "recipient_authorization_missing",
    isFirstContact
      ? "Primeira abordagem sem autorização do destinatário."
      : "Comunicação não autorizada."
  );
}
  if (!contact.phone) {
    return decision(context, false, "no_phone", "Lead sem telefone comercial válido.");
  }
  if (conversation?.status === "paused") {
    return decision(context, false, "conversation_paused", "Conversa pausada: envio bloqueado até retomada.");
  }
  if (conversation?.status === "closed") {
    return decision(context, false, "conversation_closed", "Conversa encerrada.");
  }
  if (conversation?.status === "human" || conversation?.assignedTo === "human") {
    return decision(context, false, "conversation_human", "Conversa em atendimento humano: o Codex não responde.");
  }

  switch (context.action) {
    case "initiate_outreach": {
      if (!context.operationalAutonomy.enabled) {
        return decision(
          context,
          false,
          "operational_authorization_missing",
          "Autorização operacional do Rafael não concedida. Peça a concessão única no painel/API administrativa.",
        );
      }
      if (outreach.sentLastHour >= context.operationalAutonomy.maxPerHour) {
        return decision(context, false, "rate_limited_hour", "Limite de abordagens por hora atingido.", {
          maxPerHour: context.operationalAutonomy.maxPerHour,
        });
      }
      if (outreach.sentLastDay >= context.operationalAutonomy.maxPerDay) {
        return decision(context, false, "rate_limited_day", "Limite de abordagens por dia atingido.", {
          maxPerDay: context.operationalAutonomy.maxPerDay,
        });
      }
      if (contact.whatsappStatus === "invalid") {
        return decision(context, false, "whatsapp_invalid", "Número inválido no WhatsApp: primeira abordagem bloqueada.");
      }
      if (contact.whatsappStatus !== "available") {
        return decision(
          context,
          false,
          "whatsapp_unverified",
          "WhatsApp ainda não validado. Use whatsapp_validate_number antes de abordar.",
        );
      }
      if (outreach.priorOutboundStatuses.includes("unknown")) {
        return decision(context, false, "prior_send_uncertain", "Envio anterior incerto: reconcilie antes de nova abordagem.");
      }
      if (outreach.priorOutboundStatuses.some((status) => ["queued", "sending"].includes(status))) {
        return decision(context, false, "prior_outreach_pending", "Já existe primeira mensagem na fila: reutilize-a.");
      }
      if (outreach.priorOutboundStatuses.some((status) => SENT_STATUSES.has(status))) {
        return decision(context, false, "prior_outreach_exists", "Primeiro contato já realizado: continue pela conversa existente.");
      }
      if (outreach.attemptCount >= outreach.maxAttemptsPerLead) {
        return decision(context, false, "attempt_limit", "Máximo de tentativas por empresa atingido.");
      }
      if (outreach.campaignOutreach >= outreach.campaignMaxOutreach) {
        return decision(context, false, "campaign_limit", "Limite de abordagens da campanha atingido.");
      }
      return decision(context, true, "allowed", "Primeira abordagem elegível: criar conversa e enfileirar mensagem.");
    }

    case "reply_inbound": {
      if (!context.inbound.received) {
        return decision(context, false, "no_inbound_message", "Não há mensagem recebida deste contato para responder.");
      }
      return decision(context, true, "allowed", "Resposta a mensagem recebida permitida (sem depender de histórico de envio).");
    }

    case "continue_negotiation":
    default: {
      if (outreach.priorOutboundStatuses.includes("unknown")) {
        return decision(context, false, "prior_send_uncertain", "Envio anterior incerto: reconcilie antes de continuar.");
      }
      return decision(context, true, "allowed", "Continuação de negociação permitida.");
    }
  }
}

export function canInitiateOutreach(context: Omit<OutreachPolicyContext, "action">): OutreachDecision {
  return evaluateOutreachEligibility({ ...context, action: "initiate_outreach" });
}

export function canContinueNegotiation(context: Omit<OutreachPolicyContext, "action">): OutreachDecision {
  return evaluateOutreachEligibility({ ...context, action: "continue_negotiation" });
}

export function canReplyToInbound(context: Omit<OutreachPolicyContext, "action">): OutreachDecision {
  return evaluateOutreachEligibility({ ...context, action: "reply_inbound" });
}
