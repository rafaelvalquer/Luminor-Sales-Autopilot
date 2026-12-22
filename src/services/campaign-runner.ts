import { and, asc, desc, eq, gt, gte, inArray, ne, notInArray, sql } from "drizzle-orm";
import { BusinessRuleError, NotFoundError, ValidationError } from "../core/errors.js";
import { ID_PREFIX, newId } from "../core/ids.js";
import {
  CAMPAIGN_PLAYBOOK,
  CAMPAIGN_STAGES,
  canAdvanceCampaign,
  nextCampaignStage,
  type CampaignStage,
  type PlaybookEntry,
} from "../domain/campaign-playbook.js";
import {
  auditLog,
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
  blocked?: { reason: string; at: number; by: string } | null;
}

export interface CampaignActionItem {
  campaignLeadId: string;
  leadId: string;
  companyName: string;
  phone: string | null;
  contactAuthorized: boolean;
  stage: CampaignStage;
  nextStage: CampaignStage | null;
  waitingOn: string | null;
  checkpoint: CampaignCheckpoint | null;
  action: PlaybookEntry | null;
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

  function conversationForLead(leadId: string) {
    return ctx.db
      .select()
      .from(conversations)
      .where(eq(conversations.leadId, leadId))
      .orderBy(desc(conversations.lastMessageAt))
      .limit(1)
      .get();
  }

  /**
   * Evidência válida é a produzida DURANTE a campanha (>= entrada do lead nela)
   * e vinculada ao lead correto. Evita reutilizar artefatos de campanhas antigas.
   */
  function validateEvidence(leadId: string, stage: CampaignStage, since: number): string[] {
    const missing: string[] = [];
    const brand = latestBrand(leadId);
    const site = latestSite(leadId);
    switch (stage) {
      case "brand_profiled":
        if (!brand || brand.updatedAt < since) missing.push("brand_profile_after_campaign_start");
        break;
      case "brand_validated":
        if (!brand || brand.status !== "validated" || brand.updatedAt < since) {
          missing.push("brand_profile_validated_after_campaign_start");
        }
        break;
      case "site_created":
        if (!site || site.updatedAt < since) missing.push("site_after_campaign_start");
        break;
      case "site_built": {
        const build = site
          ? ctx.db
              .select()
              .from(siteBuilds)
              .where(and(eq(siteBuilds.siteId, site.id), eq(siteBuilds.environment, "demo")))
              .orderBy(desc(siteBuilds.createdAt))
              .limit(1)
              .get()
          : undefined;
        if (!build || build.status !== "built" || build.createdAt < since) missing.push("site_build_demo_after_campaign_start");
        break;
      }
      case "demo_published": {
        if (!site || site.updatedAt < since || !["demo_published", "staging_published", "production_published"].includes(site.deployStatus)) {
          missing.push("demo_published_after_campaign_start");
        }
        break;
      }
      case "outreach_prepared":
        if (!outboundMessages(leadId).some((message) => message.createdAt >= since && ["queued", "sent"].includes(message.status))) {
          missing.push("outbound_message_after_campaign_start");
        }
        break;
      case "outreach_sent":
        if (!outboundMessages(leadId).some((message) => message.createdAt >= since && message.status === "sent")) {
          missing.push("outbound_sent_after_campaign_start");
        }
        break;
      case "negotiating": {
        const lead = ctx.db.select().from(leads).where(eq(leads.id, leadId)).get();
        if (!lead || lead.updatedAt < since || !["engaged", "negotiating"].includes(lead.status)) missing.push("lead_engaged_after_campaign_start");
        break;
      }
      case "pix_sent": {
        const paymentRows = ctx.db
          .select()
          .from(payments)
          .where(and(eq(payments.leadId, leadId), gte(payments.createdAt, since)))
          .all();
        if (paymentRows.length === 0) {
          missing.push("payment_after_campaign_start");
        } else {
          const sentAudit = ctx.db
            .select()
            .from(auditLog)
            .where(
              and(
                eq(auditLog.action, "payment.instructions_sent"),
                inArray(auditLog.entityId, paymentRows.map((row) => row.id)),
                gte(auditLog.createdAt, since),
              ),
            )
            .get();
          if (!sentAudit) missing.push("payment_instructions_sent_audit");
        }
        break;
      }
      case "payment_reported": {
        const reported = ctx.db
          .select()
          .from(payments)
          .where(and(eq(payments.leadId, leadId), inArray(payments.status, ["reported", "confirmed"]), gte(payments.createdAt, since)))
          .get();
        const handoff = ctx.db
          .select()
          .from(handoffs)
          .where(and(eq(handoffs.leadId, leadId), gte(handoffs.createdAt, since)))
          .get();
        if (!reported && !handoff) missing.push("payment_reported_or_handoff_after_campaign_start");
        break;
      }
      case "handoff":
        if (!ctx.db.select().from(handoffs).where(and(eq(handoffs.leadId, leadId), gte(handoffs.createdAt, since))).get()) {
          missing.push("handoff_after_campaign_start");
        }
        break;
      case "closed_won": {
        const deal = latestDeal(leadId);
        const lead = ctx.db.select().from(leads).where(eq(leads.id, leadId)).get();
        const wonAfter =
          (deal?.stage === "delivered" && deal.updatedAt >= since) ||
          (lead?.status === "won" && lead.updatedAt >= since);
        if (!wonAfter) missing.push("deal_delivered_or_lead_won_after_campaign_start");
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
        .all();

      const inboxUnread =
        ctx.db
          .select({ count: sql<number>`count(*)` })
          .from(conversations)
          .innerJoin(leads, eq(conversations.leadId, leads.id))
          .where(
            and(
              gt(conversations.unreadCount, 0),
              eq(leads.codexAccessBlocked, false),
              inArray(leads.classification, ["business", "existing_client"]),
              ne(conversations.status, "human"),
            ),
          )
          .get()?.count ?? 0;

      const actions: CampaignActionItem[] = [];
      const blockedLeads: Array<{ leadId: string; companyName: string; reason: string }> = [];
      const waitingHumanLeads: Array<{ leadId: string; companyName: string; conversationId: string | null }> = [];

      for (const row of rows) {
        const lead = ctx.db.select().from(leads).where(eq(leads.id, row.leadId)).get();
        const stage = row.stage as CampaignStage;
        const checkpoint = parseCheckpoint(row.checkpointJson);
        const conversation = conversationForLead(row.leadId);

        if (checkpoint?.blocked) {
          blockedLeads.push({ leadId: row.leadId, companyName: lead?.companyName ?? "?", reason: checkpoint.blocked.reason });
          continue;
        }
        if (conversation?.status === "human" || conversation?.assignedTo === "human") {
          waitingHumanLeads.push({
            leadId: row.leadId,
            companyName: lead?.companyName ?? "?",
            conversationId: conversation?.id ?? null,
          });
          continue;
        }

        let waitingOn: string | null = null;
        if (stage === "outreach_sent") {
          const lastOutbound = outboundMessages(row.leadId)
            .filter((message) => message.status === "sent")
            .sort((a, b) => b.createdAt - a.createdAt)[0];
          if (lastOutbound) {
            const replied = ctx.db
              .select()
              .from(messages)
              .where(
                and(
                  eq(messages.leadId, row.leadId),
                  eq(messages.direction, "inbound"),
                  gt(messages.createdAt, lastOutbound.createdAt),
                ),
              )
              .get();
            if (!replied) waitingOn = "client_response";
          }
        } else if (stage === "pix_sent") {
          waitingOn = "payment";
        } else if (stage === "payment_reported" || stage === "handoff") {
          waitingOn = "human";
        }

        actions.push({
          campaignLeadId: row.id,
          leadId: row.leadId,
          companyName: lead?.companyName ?? "?",
          phone: lead?.phoneE164 ?? lead?.whatsappId ?? null,
          contactAuthorized: lead?.contactAuthorized ?? false,
          stage,
          nextStage: nextCampaignStage(stage),
          waitingOn,
          checkpoint,
          action: CAMPAIGN_PLAYBOOK[stage],
        });
      }

      return {
        campaignId: input.campaignId,
        // Mensagens recebidas têm prioridade sobre novas campanhas.
        priority: inboxUnread > 0 ? "messages" : "campaign",
        inboxUnread,
        remaining: rows.length,
        codexQueue: actions.length,
        blocked: blockedLeads.length,
        waitingHuman: waitingHumanLeads.length,
        actions: actions.slice(0, limit),
        blockedLeads: blockedLeads.slice(0, 20),
        waitingHumanLeads: waitingHumanLeads.slice(0, 20),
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
        const previous = parseCheckpoint(row.checkpointJson);
        if (previous?.blocked) {
          throw new BusinessRuleError("Lead bloqueado na campanha. Retome antes de avançar.", {
            reason: previous.blocked.reason,
          });
        }
        if (!canAdvanceCampaign(row.stage as CampaignStage, input.stage)) {
          throw new BusinessRuleError("Transição de campanha inválida.", {
            from: row.stage,
            to: input.stage,
            next: nextCampaignStage(row.stage as CampaignStage),
          });
        }
        const missing = validateEvidence(input.leadId, input.stage, row.createdAt);
        if (missing.length > 0) {
          throw new BusinessRuleError("Evidências ausentes para o checkpoint.", { stage: input.stage, missing });
        }
        const now = ctx.clock();
        const checkpoint: CampaignCheckpoint = {
          stage: input.stage,
          evidence: input.evidence ?? {},
          note: input.note ?? null,
          updatedAt: now,
          blocked: null,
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

    /** Bloqueia o lead na campanha (falta de dado, erro externo, revisão humana). */
    blockLead(input: { campaignId: string; leadId: string; reason: string; actor?: string }) {
      getCampaign(input.campaignId);
      const row = getCampaignLead(input.campaignId, input.leadId);
      const now = ctx.clock();
      const checkpoint: CampaignCheckpoint = parseCheckpoint(row.checkpointJson) ?? {
        stage: row.stage as CampaignStage,
        evidence: {},
        note: null,
        updatedAt: now,
        history: [],
      };
      checkpoint.blocked = { reason: input.reason, at: now, by: input.actor ?? "codex" };
      checkpoint.updatedAt = now;
      ctx.db
        .update(campaignLeads)
        .set({ checkpointJson: JSON.stringify(checkpoint), lastError: input.reason, updatedAt: now })
        .where(eq(campaignLeads.id, row.id))
        .run();
      recordAudit(ctx, {
        actor: input.actor ?? "codex",
        action: "campaign.lead_blocked",
        entityType: "campaign_lead",
        entityId: row.id,
        detail: { campaignId: input.campaignId, leadId: input.leadId, reason: input.reason },
      });
      return ctx.db.select().from(campaignLeads).where(eq(campaignLeads.id, row.id)).get()!;
    },

    /** Retoma um lead bloqueado, preservando o histórico. */
    resumeLead(input: { campaignId: string; leadId: string; note?: string; actor?: string }) {
      getCampaign(input.campaignId);
      const row = getCampaignLead(input.campaignId, input.leadId);
      const now = ctx.clock();
      const checkpoint = parseCheckpoint(row.checkpointJson);
      if (checkpoint) {
        checkpoint.blocked = null;
        checkpoint.updatedAt = now;
        if (input.note) checkpoint.note = input.note;
      }
      ctx.db
        .update(campaignLeads)
        .set({ checkpointJson: checkpoint ? JSON.stringify(checkpoint) : row.checkpointJson, lastError: null, updatedAt: now })
        .where(eq(campaignLeads.id, row.id))
        .run();
      recordAudit(ctx, {
        actor: input.actor ?? "codex",
        action: "campaign.lead_resumed",
        entityType: "campaign_lead",
        entityId: row.id,
        detail: { campaignId: input.campaignId, leadId: input.leadId, note: input.note ?? null },
      });
      return ctx.db.select().from(campaignLeads).where(eq(campaignLeads.id, row.id)).get()!;
    },

    progress(campaignId: string) {
      const campaign = getCampaign(campaignId);
      const rows = ctx.db.select().from(campaignLeads).where(eq(campaignLeads.campaignId, campaignId)).all();
      const counts: Record<string, number> = Object.fromEntries(CAMPAIGN_STAGES.map((stage) => [stage, 0]));
      for (const row of rows) counts[row.stage] = (counts[row.stage] ?? 0) + 1;
      const won = counts.closed_won ?? 0;
      const lost = counts.closed_lost ?? 0;
      const active = rows.filter((row) => !["closed_won", "closed_lost"].includes(row.stage));
      const blockedLeads = active
        .map((row) => ({ row, checkpoint: parseCheckpoint(row.checkpointJson) }))
        .filter((entry) => entry.checkpoint?.blocked)
        .map((entry) => ({
          leadId: entry.row.leadId,
          stage: entry.row.stage,
          reason: entry.checkpoint!.blocked!.reason,
        }));
      const waitingHuman = active.filter((row) => {
        const conversation = conversationForLead(row.leadId);
        return conversation?.status === "human" || conversation?.assignedTo === "human";
      }).length;
      return {
        campaign,
        goalLeads: campaign.goalLeads,
        total: rows.length,
        active: rows.length - won - lost,
        won,
        lost,
        blocked: blockedLeads.length,
        blockedLeads: blockedLeads.slice(0, 20),
        waitingHuman,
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
            ne(conversations.status, "human"),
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
