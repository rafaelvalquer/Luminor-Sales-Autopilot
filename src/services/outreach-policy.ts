import { and, desc, eq, gte, inArray } from "drizzle-orm";
import { parseCampaignConfig } from "../domain/campaign-config.js";
import {
  canContinueNegotiation,
  canInitiateOutreach,
  canReplyToInbound,
  evaluateOutreachEligibility,
  type OutreachAction,
  type OutreachDecision,
  type OutreachPolicyContext,
  type WhatsAppChannelStatus,
} from "../domain/outreach-policy.js";
import { campaignLeads, campaigns, conversations, leads, messages } from "../db/schema.js";
import type { ServiceContext } from "./context.js";
import type { SettingsService } from "./settings.js";

/**
 * Adaptador do Outreach Policy Engine: carrega o estado persistido
 * (lead, conversa, campanha, mensagens, autonomia) e delega a decisão ao núcleo puro.
 */
export function createOutreachPolicyService(ctx: ServiceContext, deps: { settings: SettingsService }) {
  function evaluate(input: { leadId: string; action: OutreachAction; conversationId?: string }): OutreachDecision {
    const lead = ctx.db.select().from(leads).where(eq(leads.id, input.leadId)).get();
    if (!lead) {
      return {
        allowed: false,
        action: input.action,
        code: "contact_not_commercial",
        reason: `Lead inexistente: ${input.leadId}`,
      };
    }
    const conversation = input.conversationId
      ? ctx.db.select().from(conversations).where(eq(conversations.id, input.conversationId)).get()
      : ctx.db
          .select()
          .from(conversations)
          .where(eq(conversations.leadId, lead.id))
          .orderBy(desc(conversations.lastMessageAt), desc(conversations.updatedAt))
          .limit(1)
          .get();
    const outbound = ctx.db
      .select({ status: messages.status })
      .from(messages)
      .where(and(eq(messages.leadId, lead.id), eq(messages.direction, "outbound")))
      .all();
    const inbound = ctx.db
      .select({ id: messages.id })
      .from(messages)
      .where(and(eq(messages.leadId, lead.id), eq(messages.direction, "inbound")))
      .limit(1)
      .get();

    const now = ctx.clock();
    const sentLastHour = ctx.db
      .select({ id: messages.id })
      .from(messages)
      .where(and(eq(messages.direction, "outbound"), gte(messages.createdAt, now - 3_600_000)))
      .all().length;
    const sentLastDay = ctx.db
      .select({ id: messages.id })
      .from(messages)
      .where(and(eq(messages.direction, "outbound"), gte(messages.createdAt, now - 86_400_000)))
      .all().length;

    const campaignLead = ctx.db
      .select()
      .from(campaignLeads)
      .where(eq(campaignLeads.leadId, lead.id))
      .orderBy(desc(campaignLeads.updatedAt))
      .limit(1)
      .get();
    const campaign = campaignLead
      ? ctx.db.select().from(campaigns).where(eq(campaigns.id, campaignLead.campaignId)).get()
      : undefined;
    const config = parseCampaignConfig(campaign?.limitsJson, {
      city: campaign?.targetCity,
      segment: campaign?.targetSegment,
    });
    const campaignLeadIds = campaign
      ? ctx.db
          .select({ leadId: campaignLeads.leadId })
          .from(campaignLeads)
          .where(eq(campaignLeads.campaignId, campaign.id))
          .all()
          .map((row) => row.leadId)
      : [];
    const campaignOutreach =
      campaignLeadIds.length > 0
        ? ctx.db
            .select({ id: messages.id })
            .from(messages)
            .where(
              and(
                inArray(messages.leadId, campaignLeadIds),
                eq(messages.direction, "outbound"),
                eq(messages.status, "sent"),
              ),
            )
            .all().length
        : 0;

    const autonomy = deps.settings.getOutreachAutonomy();
    const context: OutreachPolicyContext = {
      action: input.action,
      operationalAutonomy: {
        enabled: autonomy.enabled,
        maxPerHour: autonomy.maxPerHour,
        maxPerDay: autonomy.maxPerDay,
      },
      contact: {
        classification: lead.classification,
        codexAccessBlocked: lead.codexAccessBlocked,
        doNotContact: lead.doNotContact,
        recipientAuthorized: lead.contactAuthorized,
        whatsappStatus: lead.whatsappStatus as WhatsAppChannelStatus,
        phone: lead.phoneE164 ?? lead.whatsappId ?? null,
      },
      conversation: conversation ? { status: conversation.status, assignedTo: conversation.assignedTo } : null,
      outreach: {
        priorOutboundStatuses: outbound.map((message) => message.status),
        sentLastHour,
        sentLastDay,
        attemptCount: campaignLead?.attemptCount ?? 0,
        maxAttemptsPerLead: config.limits.maxAttemptsPerLead,
        campaignOutreach,
        campaignMaxOutreach: config.limits.maxOutreach,
      },
      inbound: { received: Boolean(inbound) },
    };
    return evaluateOutreachEligibility(context);
  }

  return {
    evaluate,
    canInitiate: (leadId: string) => {
      const decision = evaluate({ leadId, action: "initiate_outreach" });
      return decision;
    },
    canContinue: (leadId: string, conversationId?: string) => {
      const decision = evaluate({ leadId, action: "continue_negotiation", ...(conversationId ? { conversationId } : {}) });
      return decision;
    },
    canReplyInbound: (leadId: string, conversationId?: string) => {
      const decision = evaluate({ leadId, action: "reply_inbound", ...(conversationId ? { conversationId } : {}) });
      return decision;
    },
    // Reexporta as funções puras para uso direto (testes/Codex).
    pure: { canInitiateOutreach, canContinueNegotiation, canReplyToInbound },
  };
}

export type OutreachPolicyService = ReturnType<typeof createOutreachPolicyService>;
