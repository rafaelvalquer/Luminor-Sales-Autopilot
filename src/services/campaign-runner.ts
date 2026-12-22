import { and, asc, desc, eq, gt, inArray, notInArray } from "drizzle-orm";
import { BusinessRuleError, NotFoundError, ValidationError } from "../core/errors.js";
import { ID_PREFIX, newId } from "../core/ids.js";
import {
  CAMPAIGN_PLAYBOOK,
  CAMPAIGN_STAGES,
  canAdvanceCampaign,
  isTerminalCampaignStage,
  nextCampaignStage,
  type CampaignStage,
} from "../domain/campaign-playbook.js";
import {
  brandProfiles,
  campaignLeads,
  conversations,
  deals,
  handoffs,
  leads,
  messages,
  payments,
  siteBuilds,
  sites,
} from "../db/schema.js";
import { recordAudit, recordEvent } from "./audit.js";
import type { CampaignService } from "./campaigns.js";
import type { ServiceContext } from "./context.js";

export type CampaignLeadRow = typeof campaignLeads.$inferSelect;

export interface CampaignCheckpoint {
  stage: CampaignStage;
  evidence: Record<string, unknown>;
  note: string | null;
  updatedAt: number;
  history: Array<{ stage: CampaignStage; at: number }>;
}

function parseCheckpoint(raw: string): CampaignCheckpoint | null {
  try {
    return JSON.parse(raw) as CampaignCheckpoint;
  } catch {
    return null;
  }
}

export function createCampaignRunnerService(ctx: ServiceContext, deps: { campaigns: CampaignService }) {
  function getCampaign(campaignId: string) {
    return deps.campaigns.get(campaignId);
  }

  function getCampaignLead(campaignId: string, leadId: string): CampaignLeadRow {
    const row = ctx.db
      .select()
      .from(campaignLeads)
      .where(and(eq(campaignLeads.campaignId, campaignId), eq(campaignLeads.leadId, leadId)))
      .get();
    if (!row) throw new NotFoundError("lead na campanha", `${campaignId}/${leadId}`);
    return row;
  }

  function latestBrand(leadId: string) {
    return ctx.db.select().from(brandProfiles).where(eq(brandProfiles.leadId, leadId)).get();
  }

  function latestSite(leadId: string) {
    return ctx.db.select().from(sites).where(eq(sites.leadId, leadId)).orderBy(desc(sites.updatedAt)).limit(1).get();
  }

  function latestDeal(leadId: string) {
    return ctx.db.select().from(deals).where(eq(deals.leadId, leadId)).orderBy(desc(deals.updatedAt)).limit(1).get();
  }

  function outboundMessages(leadId: string) {
    return ctx.db
      .select()
      .from(messages)
      .where(and(eq(messages.leadId, leadId), eq(messages.direction, "outbound")))
      .all();
  }

  /** Evidência objetiva no banco para cada checkpoint. Nada é aceito por declaração. */
  function validateEvidence(leadId: string, stage: CampaignStage): string[] {
    const missing: string[] = [];
    switch (stage) {
      case "brand_profiled":
        if (!latestBrand(leadId)) missing.push("brand_profile");
        break;
      case "brand_validated":
        if (latestBrand(leadId)?.status !== "validated") missing.push("brand_profile_validated");
        break;
      case "site_created":
        if (!latestSite(leadId)) missing.push("site");
        break;
      case "site_built": {
        const site = latestSite(leadId);
        const build = site
          ? ctx.db
              .select()
              .from(siteBuilds)
              .where(and(eq(siteBuilds.siteId, site.id), eq(siteBuilds.environment, "demo")))
              .orderBy(desc(siteBuilds.createdAt))
              .limit(1)
              .get()
          : undefined;
        if (!build || build.status !== "built") missing.push("site_build_demo");
        break;
      }
      case "demo_published": {
        const site = latestSite(leadId);
        if (!site || !["demo_published", "staging_published", "production_published"].includes(site.deployStatus)) {
          missing.push("demo_published");
        }
        break;
      }
      case "outreach_prepared":
        if (!outboundMessages(leadId).some((message) => ["queued", "sent"].includes(message.status))) {
          missing.push("outbound_message");
        }
        break;
      case "outreach_sent":
        if (!outboundMessages(leadId).some((message) => message.status === "sent")) missing.push("outbound_sent");
        break;
      case "negotiating": {
        const lead = ctx.db.select().from(leads).where(eq(leads.id, leadId)).get();
        if (!lead || !["engaged", "negotiating"].includes(lead.status)) missing.push("lead_engaged");
        break;
      }
      case "pix_sent":
        if (!ctx.db.select().from(payments).where(eq(payments.leadId, leadId)).get()) missing.push("payment_instructions");
        break;
      case "payment_reported": {
        const reported = ctx.db
          .select()
          .from(payments)
          .where(and(eq(payments.leadId, leadId), inArray(payments.status, ["reported", "confirmed"])))
          .get();
        const handoff = ctx.db.select().from(handoffs).where(eq(handoffs.leadId, leadId)).get();
        if (!reported && !handoff) missing.push("payment_reported_or_handoff");
        break;
      }
      case "handoff":
        if (!ctx.db.select().from(handoffs).where(eq(handoffs.leadId, leadId)).get()) missing.push("handoff");
        break;
      case "closed_won": {
        const deal = latestDeal(leadId);
        const lead = ctx.db.select().from(leads).where(eq(leads.id, leadId)).get();
        if (deal?.stage !== "delivered" && lead?.status !== "won") missing.push("deal_delivered_or_lead_won");
        break;
      }
      case "registered":
      case "closed_lost":
        break;
    }
    return missing;
  }

  function playbook() {
    return CAMPAIGN_STAGES.map((stage) => ({ stage, ...(CAMPAIGN_PLAYBOOK[stage] ?? {}) }));
  }

  return {
    playbook,

    start(input: {
      name: string;
      targetCity: string;
      targetState?: string;
      targetSegment: string;
      goalLeads?: number;
      notes?: string;
    }) {
      const campaign = deps.campaigns.create(input);
      recordAudit(ctx, {
        actor: "codex",
        action: "campaign.workflow_started",
        entityType: "campaign",
        entityId: campaign.id,
        detail: { goalLeads: campaign.goalLeads, city: campaign.targetCity, segment: campaign.targetSegment },
      });
      return { campaign, playbook: playbook() };
    },

    addLeads(input: { campaignId: string; leadIds: string[] }) {
      getCampaign(input.campaignId);
      if (input.leadIds.length === 0) throw new ValidationError("Informe ao menos um lead.");
      if (input.leadIds.length > 100) throw new ValidationError("Máximo de 100 leads por chamada.");
      return ctx.db.transaction(() => {
        const now = ctx.clock();
        const added: string[] = [];
        const existing: string[] = [];
        for (const leadId of input.leadIds) {
          const lead = ctx.db.select().from(leads).where(eq(leads.id, leadId)).get();
          if (!lead) throw new NotFoundError("lead", leadId);
          const already = ctx.db
            .select()
            .from(campaignLeads)
            .where(and(eq(campaignLeads.campaignId, input.campaignId), eq(campaignLeads.leadId, leadId)))
            .get();
          if (already) {
            existing.push(leadId);
            continue;
          }
          const checkpoint: CampaignCheckpoint = {
            stage: "registered",
            evidence: {},
            note: null,
            updatedAt: now,
            history: [{ stage: "registered", at: now }],
          };
          ctx.db
            .insert(campaignLeads)
            .values({
              id: newId(ID_PREFIX.campaignLead),
              campaignId: input.campaignId,
              leadId,
              stage: "registered",
              checkpointJson: JSON.stringify(checkpoint),
              lastError: null,
              createdAt: now,
              updatedAt: now,
            })
            .run();
          added.push(leadId);
        }
        recordAudit(ctx, {
          actor: "codex",
          action: "campaign.leads_added",
          entityType: "campaign",
          entityId: input.campaignId,
          detail: { added: added.length, existing: existing.length },
        });
        return { added, existing };
      });
    },

    nextActions(input: { campaignId: string; limit?: number }) {
      getCampaign(input.campaignId);
      const limit = Math.min(Math.max(input.limit ?? 10, 1), 50);
      const rows = ctx.db
        .select()
        .from(campaignLeads)
        .where(
          and(
            eq(campaignLeads.campaignId, input.campaignId),
            notInArray(campaignLeads.stage, ["closed_won", "closed_lost"]),
          ),
        )
        .orderBy(asc(campaignLeads.updatedAt))
        .limit(limit)
        .all();

      return {
        campaignId: input.campaignId,
        remaining: rows.filter((row) => !isTerminalCampaignStage(row.stage as CampaignStage)).length,
        actions: rows.map((row) => {
          const lead = ctx.db.select().from(leads).where(eq(leads.id, row.leadId)).get();
          const stage = row.stage as CampaignStage;
          return {
            campaignLeadId: row.id,
            leadId: row.leadId,
            companyName: lead?.companyName ?? "?",
            phone: lead?.phoneE164 ?? lead?.whatsappId ?? null,
            contactAuthorized: lead?.contactAuthorized ?? false,
            stage,
            nextStage: nextCampaignStage(stage),
            checkpoint: parseCheckpoint(row.checkpointJson),
            action: CAMPAIGN_PLAYBOOK[stage],
          };
        }),
      };
    },

    checkpoint(input: {
      campaignId: string;
      leadId: string;
      stage: CampaignStage;
      evidence?: Record<string, unknown>;
      note?: string;
    }) {
      getCampaign(input.campaignId);
      return ctx.db.transaction(() => {
        const row = getCampaignLead(input.campaignId, input.leadId);
        if (row.stage === input.stage) {
          return { advanced: false, campaignLead: row };
        }
        if (!canAdvanceCampaign(row.stage as CampaignStage, input.stage)) {
          throw new BusinessRuleError("Transição de campanha inválida.", {
            from: row.stage,
            to: input.stage,
            next: nextCampaignStage(row.stage as CampaignStage),
          });
        }
        const missing = validateEvidence(input.leadId, input.stage);
        if (missing.length > 0) {
          throw new BusinessRuleError("Evidências ausentes para o checkpoint.", { stage: input.stage, missing });
        }
        const now = ctx.clock();
        const previous = parseCheckpoint(row.checkpointJson);
        const checkpoint: CampaignCheckpoint = {
          stage: input.stage,
          evidence: input.evidence ?? {},
          note: input.note ?? null,
          updatedAt: now,
          history: [...(previous?.history ?? []), { stage: input.stage, at: now }],
        };
        ctx.db
          .update(campaignLeads)
          .set({ stage: input.stage, checkpointJson: JSON.stringify(checkpoint), lastError: null, updatedAt: now })
          .where(eq(campaignLeads.id, row.id))
          .run();
        recordAudit(ctx, {
          actor: "codex",
          action: "campaign.checkpoint",
          entityType: "campaign_lead",
          entityId: row.id,
          detail: { campaignId: input.campaignId, leadId: input.leadId, from: row.stage, to: input.stage },
        });
        recordEvent(ctx, {
          type: "campaign.checkpoint",
          entityType: "campaign_lead",
          entityId: row.id,
          payload: { campaignId: input.campaignId, stage: input.stage },
        });
        return { advanced: true, campaignLead: ctx.db.select().from(campaignLeads).where(eq(campaignLeads.id, row.id)).get()! };
      });
    },

    progress(campaignId: string) {
      const campaign = getCampaign(campaignId);
      const rows = ctx.db.select().from(campaignLeads).where(eq(campaignLeads.campaignId, campaignId)).all();
      const counts: Record<string, number> = Object.fromEntries(CAMPAIGN_STAGES.map((stage) => [stage, 0]));
      for (const row of rows) counts[row.stage] = (counts[row.stage] ?? 0) + 1;
      const won = counts.closed_won ?? 0;
      const lost = counts.closed_lost ?? 0;
      return {
        campaign,
        goalLeads: campaign.goalLeads,
        total: rows.length,
        active: rows.length - won - lost,
        won,
        lost,
        counts,
      };
    },

    /** "Verifique as mensagens pendentes e continue as negociações": contexto agregado. */
    negotiationInbox(input: { limit?: number } = {}) {
      const limit = Math.min(Math.max(input.limit ?? 20, 1), 50);
      const rows = ctx.db
        .select({ conversation: conversations, lead: leads })
        .from(conversations)
        .innerJoin(leads, eq(conversations.leadId, leads.id))
        .where(
          and(
            gt(conversations.unreadCount, 0),
            eq(leads.codexAccessBlocked, false),
            inArray(leads.classification, ["business", "existing_client"]),
          ),
        )
        .orderBy(desc(conversations.lastMessageAt))
        .limit(limit)
        .all();

      return rows.map(({ conversation, lead }) => {
        const deal = latestDeal(lead.id);
        const site = latestSite(lead.id);
        const pendingHandoff = ctx.db
          .select()
          .from(handoffs)
          .where(and(eq(handoffs.leadId, lead.id), eq(handoffs.status, "pending")))
          .get();
        const recent = ctx.db
          .select()
          .from(messages)
          .where(eq(messages.conversationId, conversation.id))
          .orderBy(desc(messages.createdAt))
          .limit(5)
          .all()
          .reverse();

        let suggestedAction = "Ler o contexto e responder mantendo as regras comerciais.";
        if (lead.doNotContact) suggestedAction = "Respeitar opt-out: nenhuma resposta comercial.";
        else if (pendingHandoff) suggestedAction = "Transferência pendente: aguardar o Rafael; não responder comercialmente.";
        else if (deal?.stage === "awaiting_balance") suggestedAction = "Saldo: confirmar aprovação e enviar instruções PIX do saldo.";
        else if (deal?.stage === "awaiting_payment") suggestedAction = "Acompanhar pagamento; se o cliente informar pagamento, registrar e transferir.";

        return {
          conversationId: conversation.id,
          leadId: lead.id,
          companyName: lead.companyName,
          classification: lead.classification,
          unreadCount: conversation.unreadCount,
          conversationSummary: conversation.summary,
          dealStage: deal?.stage ?? null,
          dealId: deal?.id ?? null,
          demoUrl: site?.previewUrl ?? null,
          pendingHandoff: Boolean(pendingHandoff),
          recentMessages: recent.map((message) => ({
            direction: message.direction,
            body: message.body,
            at: message.createdAt,
            untrusted: message.isUntrusted,
          })),
          suggestedAction,
        };
      });
    },
  };
}

export type CampaignRunnerService = ReturnType<typeof createCampaignRunnerService>;
