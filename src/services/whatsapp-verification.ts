import { and, desc, eq } from "drizzle-orm";
import { NotFoundError, ValidationError } from "../core/errors.js";
import { normalizePhoneE164BR } from "../core/phone.js";
import { ID_PREFIX, newId } from "../core/ids.js";
import { campaignLeads, conversations, deals, leads, messages, whatsappChecks } from "../db/schema.js";
import { recordAudit } from "./audit.js";
import type { ServiceContext } from "./context.js";
import type { TaskService } from "./tasks.js";

export type WhatsAppChannelState = "unknown" | "unverified" | "available" | "invalid";

export interface WhatsAppContactState {
  leadId: string;
  phone: string | null;
  channel: WhatsAppChannelState;
  checkedAt: number | null;
  states: {
    phoneFound: boolean;
    phoneInvalid: boolean;
    whatsappUnverified: boolean;
    whatsappAvailable: boolean;
    contactAuthorized: boolean;
    messageSent: boolean;
    messageDelivered: boolean;
    messageRead: boolean;
    responseReceived: boolean;
    conversationEstablished: boolean;
    contactRefused: boolean;
    negotiationStarted: boolean;
  };
  /** Estado mais avançado, para leitura rápida. */
  primary: string;
  conversationId?: string;
}

/**
 * Verificação de canal WhatsApp e leitura dos estados de contato.
 *
 * Regra inviolável: verificar um número NUNCA conta como contato comercial.
 * A verificação apenas responde "existe conta neste número?"; autorização,
 * envio, entrega, leitura, resposta e conversa são estados distintos.
 */
export function createWhatsAppVerificationService(ctx: ServiceContext, deps: { tasks: TaskService }) {
  function getLead(leadId: string) {
    const lead = ctx.db.select().from(leads).where(eq(leads.id, leadId)).get();
    if (!lead) throw new NotFoundError("lead", leadId);
    return lead;
  }

  function latestCheck(leadId: string) {
    return ctx.db
      .select()
      .from(whatsappChecks)
      .where(eq(whatsappChecks.leadId, leadId))
      .orderBy(desc(whatsappChecks.checkedAt))
      .limit(1)
      .get();
  }

  function recordCheck(input: {
    leadId?: string | null;
    phone: string;
    registered: boolean | null;
    source?: string;
    error?: string | null;
    evidence?: Record<string, unknown>;
  }) {
    const phone = normalizePhoneE164BR(input.phone) ?? input.phone;
    const state: WhatsAppChannelState =
      input.registered === true ? "available" : input.registered === false ? "invalid" : "unverified";
    const now = ctx.clock();
    const id = newId(ID_PREFIX.whatsappCheck);
    ctx.db
      .insert(whatsappChecks)
      .values({
        id,
        leadId: input.leadId ?? null,
        phoneE164: phone,
        state,
        source: input.source ?? "channel",
        evidenceJson: JSON.stringify({
          registered: input.registered,
          error: input.error ?? null,
          ...(input.evidence ?? {}),
        }),
        checkedAt: now,
      })
      .run();
    if (input.leadId && state !== "unverified") {
      ctx.db
        .update(leads)
        .set({ whatsappStatus: state, whatsappCheckedAt: now, updatedAt: now })
        .where(eq(leads.id, input.leadId))
        .run();
    }
    recordAudit(ctx, {
      actor: "whatsapp-gateway",
      action: "whatsapp.number_checked",
      entityType: "lead",
      entityId: input.leadId ?? phone,
      detail: { phone: phone.replace(/\d(?=\d{4})/g, "*"), state, source: input.source ?? "channel" },
    });
    return { id, leadId: input.leadId ?? null, phone, state, checkedAt: now };
  }

  return {
    /**
     * Enfileira a verificação no worker do WhatsApp (o processo MCP não tem a sessão).
     * Retorna imediatamente: o resultado aparece em whatsapp_contact_state.
     */
    requestCheck(input: { leadId: string; actor?: string }) {
      const lead = getLead(input.leadId);
      const phone = normalizePhoneE164BR(lead.whatsappId ?? lead.phoneE164);
      if (!phone) throw new ValidationError("Lead sem telefone válido para verificação.", { leadId: input.leadId });
      const hour = Math.floor(ctx.clock() / 3_600_000);
      const task = deps.tasks.enqueue({
        type: "whatsapp.check_number",
        payload: { leadId: lead.id, phone },
        priority: 60,
        dedupeKey: `whatsapp.check:${lead.id}:${phone}:${hour}`,
      });
      recordAudit(ctx, {
        actor: input.actor ?? "codex",
        action: "whatsapp.check_requested",
        entityType: "lead",
        entityId: lead.id,
        detail: { taskId: task.id },
      });
      return {
        leadId: lead.id,
        phone,
        state: "unverified" as WhatsAppChannelState,
        taskId: task.id,
        note: "Verificação agendada. Existir WhatsApp não autoriza contato nem estabelece conversa.",
      };
    },

    recordCheck,

    /** Resultado de uma checagem síncrona feita na API (canal local). */
    recordExternalCheck(input: { phone: string; registered: boolean | null; source?: string; error?: string | null }) {
      const phone = normalizePhoneE164BR(input.phone);
      const lead = phone ? ctx.db.select().from(leads).where(eq(leads.phoneE164, phone)).get() : undefined;
      return recordCheck({
        leadId: lead?.id ?? null,
        phone: input.phone,
        registered: input.registered,
        source: input.source ?? "api",
        ...(input.error ? { error: input.error } : {}),
      });
    },

    /** Diferencia todos os estados exigidos: canal, autorização, envio, entrega, leitura, resposta, conversa, recusa e negociação. */
    getState(input: { leadId: string }): WhatsAppContactState {
      const lead = getLead(input.leadId);
      const phone = normalizePhoneE164BR(lead.whatsappId ?? lead.phoneE164);
      const check = latestCheck(lead.id);
      const channel: WhatsAppChannelState =
        (check?.state as WhatsAppChannelState | undefined) ??
        ((lead.whatsappStatus as WhatsAppChannelState | undefined) ?? "unknown");

      const outbound = ctx.db
        .select()
        .from(messages)
        .where(and(eq(messages.leadId, lead.id), eq(messages.direction, "outbound")))
        .all();
      const inbound = ctx.db
        .select()
        .from(messages)
        .where(and(eq(messages.leadId, lead.id), eq(messages.direction, "inbound")))
        .all();
      const campaignLead = ctx.db
        .select()
        .from(campaignLeads)
        .where(eq(campaignLeads.leadId, lead.id))
        .orderBy(desc(campaignLeads.updatedAt))
        .limit(1)
        .get();
      const deal = ctx.db.select().from(deals).where(eq(deals.leadId, lead.id)).orderBy(desc(deals.updatedAt)).limit(1).get();
      const conversation = ctx.db
        .select()
        .from(conversations)
        .where(eq(conversations.leadId, lead.id))
        .orderBy(desc(conversations.lastMessageAt))
        .limit(1)
        .get();

      const states = {
        phoneFound: Boolean(phone),
        phoneInvalid: channel === "invalid",
        whatsappUnverified: channel === "unverified" || channel === "unknown",
        whatsappAvailable: channel === "available",
        contactAuthorized: lead.contactAuthorized && !lead.doNotContact,
        messageSent: outbound.some((message) => message.status === "sent"),
        messageDelivered: outbound.some((message) => ["delivered", "read"].includes(message.deliveryStatus)),
        messageRead: outbound.some((message) => message.deliveryStatus === "read"),
        responseReceived: inbound.some((message) =>
          ["human_interest", "human_neutral", "human_refusal", "opt_out"].includes(message.responseKind ?? ""),
        ),
        conversationEstablished:
          Boolean(campaignLead?.establishedAt) ||
          inbound.some((message) => message.responseKind === "human_interest"),
        contactRefused: lead.doNotContact || campaignLead?.stage === "refused",
        negotiationStarted: Boolean(deal) || ["negotiating", "proposal_accepted", "pix_sent"].includes(campaignLead?.stage ?? ""),
      };

      let primary = "unknown";
      if (states.contactRefused) primary = "contact_refused";
      else if (states.negotiationStarted) primary = "negotiation_started";
      else if (states.conversationEstablished) primary = "conversation_established";
      else if (states.responseReceived) primary = "response_received";
      else if (states.messageRead) primary = "message_read";
      else if (states.messageDelivered) primary = "message_delivered";
      else if (states.messageSent) primary = "message_sent";
      else if (states.contactAuthorized) primary = "contact_authorized";
      else if (states.whatsappAvailable) primary = "whatsapp_available";
      else if (states.whatsappUnverified) primary = "whatsapp_unverified";
      else if (states.phoneInvalid) primary = "phone_invalid";
      else if (states.phoneFound) primary = "phone_found";

      return {
        leadId: lead.id,
        phone,
        channel,
        checkedAt: check?.checkedAt ?? lead.whatsappCheckedAt ?? null,
        states,
        primary,
        ...(conversation ? { conversationId: conversation.id } : {}),
      };
    },

    history(input: { leadId: string; limit?: number }) {
      getLead(input.leadId);
      const limit = Math.min(Math.max(input.limit ?? 20, 1), 100);
      return ctx.db
        .select()
        .from(whatsappChecks)
        .where(eq(whatsappChecks.leadId, input.leadId))
        .orderBy(desc(whatsappChecks.checkedAt))
        .limit(limit)
        .all();
    },
  };
}

export type WhatsAppVerificationService = ReturnType<typeof createWhatsAppVerificationService>;
