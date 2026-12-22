import { and, asc, desc, eq, gt, gte, inArray, ne, notInArray, sql } from "drizzle-orm";
import { BusinessRuleError, NotFoundError, ValidationError } from "../core/errors.js";
import { ID_PREFIX, newId } from "../core/ids.js";
import {
  computeCampaignGoal,
  evaluateCampaignLimits,
  mergeCampaignLimits,
  pickBatchTarget,
  type CampaignGoalStatus,
  type CampaignLimits,
} from "../domain/campaign-goal.js";
import { parseCampaignConfig, type CampaignConfig } from "../domain/campaign-config.js";
import {
  CAMPAIGN_PLAYBOOK,
  CAMPAIGN_STAGES,
  canAdvanceCampaign,
  isTerminalCampaignStage,
  type CampaignStage,
  type PlaybookEntry,
} from "../domain/campaign-playbook.js";
import {
  OUTREACH_GOAL_STAGE,
  hasReachedOutreachStage,
  isOutreachExceptionStage,
  nextOutreachStage,
  normalizeOutreachStage,
  stageCountsAsEstablished,
  type OutreachStage,
} from "../domain/outreach-funnel.js";
import {
  classifyInboundResponse,
  isAutomaticResponse,
  isHumanResponse,
  type ResponseKind,
} from "../domain/response-classification.js";
import { buildIdentityDisclosure } from "../domain/identity-disclosure.js";
import {
  auditLog,
  brandProfiles,
  campaignActivity,
  campaignBatches,
  campaignLeads,
  campaigns,
  conversations,
  deals,
  handoffs,
  leads,
  messages,
  payments,
  siteBuilds,
  sites,
  whatsappChecks,
} from "../db/schema.js";
import { recordAudit, recordEvent } from "./audit.js";
import type { CampaignService } from "./campaigns.js";
import type { ServiceContext } from "./context.js";
import type { ConversationService } from "./conversations.js";
import type { LeadService } from "./leads.js";
import type { ProspectingService } from "./prospecting.js";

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
  whatsappStatus: string;
  contactAuthorized: boolean;
  stage: CampaignStage;
  stageLabel: string;
  nextStage: CampaignStage | null;
  waitingOn: string | null;
  establishedAt: number | null;
  attemptCount: number;
  checkpoint: CampaignCheckpoint | null;
  action: PlaybookEntry;
}

export interface CampaignBatchResult {
  searched: boolean;
  reason?: string;
  batchId?: string;
  status?: "completed" | "failed" | "limit_reached";
  error?: string | null;
  city?: string | null;
  segment?: string | null;
  source?: string | null;
  found?: number;
  qualified?: number;
  duplicates?: number;
  skipped?: number;
  registered?: number;
  addedToCampaign?: number;
  candidates?: Array<{
    leadId: string;
    companyName: string;
    phone: string | null;
    leadScore: number;
    hasWebsite: boolean;
  }>;
  goal: CampaignGoalStatus;
}

const MIN_QUALIFIED_SCORE = 40;

const ACCEPTED_DEAL_STAGES = new Set([
  "contract_signed",
  "awaiting_payment",
  "deposit_paid",
  "paid",
  "in_production",
  "client_review",
  "awaiting_balance",
  "paid_in_full",
  "domain_setup",
  "published",
  "delivered",
]);

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function parseCheckpoint(raw: string): CampaignCheckpoint | null {
  const parsed = parseJson<Partial<CampaignCheckpoint> | null>(raw, null);
  if (!parsed || !parsed.stage) return null;
  const stage = normalizeOutreachStage(parsed.stage);
  if (!stage) return null;
  return {
    stage,
    evidence: parsed.evidence ?? {},
    note: parsed.note ?? null,
    updatedAt: parsed.updatedAt ?? 0,
    history: (parsed.history ?? []).map((entry) => ({
      stage: normalizeOutreachStage(entry.stage) ?? entry.stage,
      at: entry.at,
    })) as CampaignCheckpoint["history"],
    blocked: parsed.blocked ?? null,
  };
}

function percent(numerator: number, denominator: number): number | null {
  if (denominator <= 0) return null;
  return Math.round((numerator / denominator) * 1000) / 10;
}

export function createCampaignRunnerService(
  ctx: ServiceContext,
  deps: {
    campaigns: CampaignService;
    prospecting?: ProspectingService;
    leads?: LeadService;
    conversations?: ConversationService;
  },
) {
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

  function inboundMessages(leadId: string) {
    return ctx.db
      .select()
      .from(messages)
      .where(and(eq(messages.leadId, leadId), eq(messages.direction, "inbound")))
      .orderBy(asc(messages.createdAt))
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

  function latestWhatsAppCheck(leadId: string) {
    return ctx.db
      .select()
      .from(whatsappChecks)
      .where(eq(whatsappChecks.leadId, leadId))
      .orderBy(desc(whatsappChecks.checkedAt))
      .limit(1)
      .get();
  }

  function hasPriorOutreach(leadId: string): boolean {
    const sent = ctx.db
      .select({ id: messages.id })
      .from(messages)
      .where(and(eq(messages.leadId, leadId), eq(messages.direction, "outbound"), inArray(messages.status, ["sent", "delivered", "read"])))
      .limit(1)
      .get();
    return Boolean(sent);
  }

  function recordActivity(input: {
    campaignId: string;
    campaignLeadId?: string | null;
    leadId?: string | null;
    type: string;
    fromStage?: string | null;
    toStage?: string | null;
    detail?: Record<string, unknown>;
  }): void {
    ctx.db
      .insert(campaignActivity)
      .values({
        id: newId(ID_PREFIX.campaignActivity),
        campaignId: input.campaignId,
        campaignLeadId: input.campaignLeadId ?? null,
        leadId: input.leadId ?? null,
        type: input.type,
        fromStage: input.fromStage ?? null,
        toStage: input.toStage ?? null,
        detailJson: JSON.stringify(input.detail ?? {}),
        createdAt: ctx.clock(),
      })
      .run();
  }

  /** Configuração persistida da campanha (limites e alvos de pesquisa). */
  function readConfig(campaignId: string): CampaignConfig {
    const campaign = getCampaign(campaignId);
    return parseCampaignConfig(campaign.limitsJson, {
      city: campaign.targetCity,
      segment: campaign.targetSegment,
    });
  }

  /**
   * Evidência válida é a produzida DURANTE a campanha (>= entrada do lead nela)
   * e vinculada ao lead correto. Evita reutilizar artefatos de campanhas antigas.
   */
  function validateEvidence(leadId: string, stage: CampaignStage, since: number): string[] {
    const missing: string[] = [];
    const lead = ctx.db.select().from(leads).where(eq(leads.id, leadId)).get();
    if (!lead) return ["lead_not_found"];
    const brand = latestBrand(leadId);
    const site = latestSite(leadId);

    switch (stage) {
      case "company_found":
        if (!lead.source) missing.push("lead_source");
        break;
      case "company_qualified":
        if (!lead.phoneE164 && !lead.websiteUrl) missing.push("phone_or_website");
        if (lead.leadScore < MIN_QUALIFIED_SCORE) missing.push(`lead_score_min_${MIN_QUALIFIED_SCORE}`);
        break;
      case "whatsapp_identified":
        if (!lead.phoneE164 && !lead.whatsappId) missing.push("phone_identified");
        break;
      case "whatsapp_validated": {
        const check = latestWhatsAppCheck(leadId);
        if (!check || check.state !== "available" || check.checkedAt < since) {
          missing.push("whatsapp_check_available_after_campaign_start");
        }
        break;
      }
      case "contact_authorized":
        if (!lead.contactAuthorized || lead.doNotContact) missing.push("contact_authorized");
        if (!lead.consentSource) missing.push("consent_source");
        break;
      case "visual_identity_analyzed":
        if (!brand || brand.updatedAt < since) missing.push("brand_profile_after_campaign_start");
        break;
      case "demo_site_created":
        if (!site || site.updatedAt < since) missing.push("site_after_campaign_start");
        break;
      case "demo_site_validated": {
        const build = site
          ? ctx.db
              .select()
              .from(siteBuilds)
              .where(and(eq(siteBuilds.siteId, site.id), eq(siteBuilds.environment, "demo")))
              .orderBy(desc(siteBuilds.createdAt))
              .limit(1)
              .get()
          : undefined;
        if (!build || build.status !== "built" || build.createdAt < since) {
          missing.push("site_build_demo_after_campaign_start");
        }
        break;
      }
      case "demo_site_published":
        if (
          !site ||
          site.updatedAt < since ||
          !["demo_published", "staging_published", "production_published"].includes(site.deployStatus)
        ) {
          missing.push("demo_published_after_campaign_start");
        }
        break;
      case "outreach_sent":
      case "awaiting_response":
        if (!outboundMessages(leadId).some((message) => message.createdAt >= since && message.status === "sent")) {
          missing.push("outbound_sent_after_campaign_start");
        }
        break;
      case "human_response_received":
        if (!inboundMessages(leadId).some((message) => message.createdAt >= since && isHumanResponse(message.responseKind as ResponseKind))) {
          missing.push("human_inbound_after_campaign_start");
        }
        break;
      case "conversation_established": {
        const interested = inboundMessages(leadId).some(
          (message) => message.createdAt >= since && message.responseKind === "human_interest",
        );
        if (!interested) missing.push("human_interest_response_after_campaign_start");
        break;
      }
      case "negotiating": {
        const deal = latestDeal(leadId);
        if (!deal || deal.updatedAt < since) missing.push("deal_after_campaign_start");
        break;
      }
      case "proposal_accepted": {
        const deal = latestDeal(leadId);
        if (!deal || deal.updatedAt < since || !ACCEPTED_DEAL_STAGES.has(deal.stage)) {
          missing.push("deal_accepted_after_campaign_start");
        }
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
          .where(
            and(
              eq(payments.leadId, leadId),
              inArray(payments.status, ["reported", "confirmed"]),
              gte(payments.createdAt, since),
            ),
          )
          .get();
        const handoff = ctx.db
          .select()
          .from(handoffs)
          .where(and(eq(handoffs.leadId, leadId), gte(handoffs.createdAt, since)))
          .get();
        if (!reported && !handoff) missing.push("payment_reported_or_handoff_after_campaign_start");
        break;
      }
      case "handoff_to_rafael":
        if (
          !ctx.db
            .select()
            .from(handoffs)
            .where(and(eq(handoffs.leadId, leadId), gte(handoffs.createdAt, since)))
            .get()
        ) {
          missing.push("handoff_after_campaign_start");
        }
        break;
      case "sale_confirmed": {
        const deal = latestDeal(leadId);
        const wonAfter =
          (deal?.stage === "delivered" && deal.updatedAt >= since) || (lead.status === "won" && lead.updatedAt >= since);
        if (!wonAfter) missing.push("deal_delivered_or_lead_won_after_campaign_start");
        break;
      }
      case "refused":
        if (!lead.doNotContact && !inboundMessages(leadId).some((message) => message.createdAt >= since && ["human_refusal", "opt_out"].includes(message.responseKind ?? ""))) {
          missing.push("refusal_or_opt_out_after_campaign_start");
        }
        break;
      case "invalid_contact": {
        const check = latestWhatsAppCheck(leadId);
        const inboundInvalid = inboundMessages(leadId).some(
          (message) => message.createdAt >= since && message.responseKind === "invalid_number",
        );
        if ((!check || check.state !== "invalid" || check.checkedAt < since) && !inboundInvalid && lead.whatsappStatus !== "invalid") {
          missing.push("whatsapp_invalid_check");
        }
        break;
      }
      case "failed":
        break; // exige nota/evidência no checkpoint
      case "discarded":
        break; // exige nota
    }
    return missing;
  }

  function advanceRow(input: {
    campaignId: string;
    row: CampaignLeadRow;
    to: CampaignStage;
    evidence?: Record<string, unknown>;
    note?: string | null;
    actor?: string;
    automatic?: boolean;
  }): { advanced: boolean; row: CampaignLeadRow } {
    return ctx.db.transaction(() => {
      const current = getCampaignLead(input.campaignId, input.row.leadId);
      const from = (normalizeOutreachStage(current.stage) ?? current.stage) as CampaignStage;
      if (from === input.to) return { advanced: false, row: current };
      const previous = parseCheckpoint(current.checkpointJson);
      if (previous?.blocked) {
        throw new BusinessRuleError("Lead bloqueado na campanha. Retome antes de avançar.", {
          reason: previous.blocked.reason,
        });
      }
      if (!canAdvanceCampaign(from, input.to)) {
        throw new BusinessRuleError("Transição de campanha inválida.", {
          from,
          to: input.to,
        });
      }
      const missing = validateEvidence(input.row.leadId, input.to, current.createdAt);
      if (missing.length > 0) {
        throw new BusinessRuleError("Evidências ausentes para o checkpoint.", { stage: input.to, missing });
      }
      const now = ctx.clock();
      const checkpoint: CampaignCheckpoint = {
        stage: input.to,
        evidence: input.evidence ?? {},
        note: input.note ?? null,
        updatedAt: now,
        blocked: null,
        history: [...(previous?.history ?? []), { stage: input.to, at: now }],
      };
      const reachedGoal = hasReachedOutreachStage(input.to, OUTREACH_GOAL_STAGE);
      ctx.db
        .update(campaignLeads)
        .set({
          stage: input.to,
          checkpointJson: JSON.stringify(checkpoint),
          lastError: null,
          updatedAt: now,
          ...(reachedGoal && !current.establishedAt ? { establishedAt: now } : {}),
        })
        .where(eq(campaignLeads.id, current.id))
        .run();
      recordActivity({
        campaignId: input.campaignId,
        campaignLeadId: current.id,
        leadId: input.row.leadId,
        type: input.automatic ? "stage_auto" : "checkpoint",
        fromStage: from,
        toStage: input.to,
        detail: { actor: input.actor ?? "codex", note: input.note ?? null },
      });
      recordAudit(ctx, {
        actor: input.actor ?? "codex",
        action: input.automatic ? "campaign.stage_auto" : "campaign.checkpoint",
        entityType: "campaign_lead",
        entityId: current.id,
        detail: { campaignId: input.campaignId, leadId: input.row.leadId, from, to: input.to, automatic: Boolean(input.automatic) },
      });
      recordEvent(ctx, {
        type: "campaign.checkpoint",
        entityType: "campaign_lead",
        entityId: current.id,
        payload: { campaignId: input.campaignId, stage: input.to, automatic: Boolean(input.automatic) },
      });
      const updated = ctx.db.select().from(campaignLeads).where(eq(campaignLeads.id, current.id)).get()!;
      return { advanced: true, row: updated };
    });
  }

  function campaignLeadRows(campaignId: string): CampaignLeadRow[] {
    return ctx.db.select().from(campaignLeads).where(eq(campaignLeads.campaignId, campaignId)).all();
  }

  function activeRows(campaignId: string): CampaignLeadRow[] {
    return campaignLeadRows(campaignId).filter((row) => {
      const stage = normalizeOutreachStage(row.stage) ?? row.stage;
      return !isTerminalCampaignStage(stage as CampaignStage);
    });
  }

  interface ProgressInternal {
    campaign: ReturnType<CampaignService["get"]>;
    counts: Record<string, number>;
    established: number;
    awaitingResponse: number;
    inProgress: number;
    discarded: number;
    refused: number;
    invalidContacts: number;
    blocked: number;
    blockedLeads: Array<{ leadId: string; stage: string; reason: string }>;
    waitingHuman: number;
    total: number;
    active: number;
    won: number;
    lost: number;
    limits: ReturnType<typeof evaluateCampaignLimits>;
    goal: CampaignGoalStatus;
  }

  /** Cálculo completo (sem efeitos colaterais) do estado operacional da campanha. */
  function computeProgress(campaignId: string): ProgressInternal {
    const campaign = getCampaign(campaignId);
    const rows = campaignLeadRows(campaignId);
    const counts: Record<string, number> = Object.fromEntries(CAMPAIGN_STAGES.map((stage) => [stage, 0]));
    let established = 0;
    let awaitingResponse = 0;
    let blocked = 0;
    let waitingHuman = 0;
    let won = 0;
    let lost = 0;
    const blockedLeads: Array<{ leadId: string; stage: string; reason: string }> = [];
    let outreach = 0;
    let maxAttempts = 0;

    for (const row of rows) {
      const stage = (normalizeOutreachStage(row.stage) ?? row.stage) as CampaignStage;
      counts[stage] = (counts[stage] ?? 0) + 1;
      if (row.establishedAt || stageCountsAsEstablished(stage)) established += 1;
      if (stage === "awaiting_response") awaitingResponse += 1;
      if (stage === "sale_confirmed") won += 1;
      if (isOutreachExceptionStage(stage)) lost += 1;
      const checkpoint = parseCheckpoint(row.checkpointJson);
      if (checkpoint?.blocked) {
        blocked += 1;
        blockedLeads.push({ leadId: row.leadId, stage, reason: checkpoint.blocked.reason });
      }
      const conversation = conversationForLead(row.leadId);
      if (conversation?.status === "human" || conversation?.assignedTo === "human") waitingHuman += 1;
      outreach += outboundMessages(row.leadId).filter((message) => message.status === "sent").length;
      maxAttempts = Math.max(maxAttempts, row.attemptCount);
    }

    const discarded = (counts.discarded ?? 0) + (counts.failed ?? 0);
    const refused = counts.refused ?? 0;
    const invalidContacts = counts.invalid_contact ?? 0;
    const batches = ctx.db
      .select({ n: sql<number>`count(*)` })
      .from(campaignBatches)
      .where(eq(campaignBatches.campaignId, campaignId))
      .get()?.n ?? 0;
    const limits = evaluateCampaignLimits(readConfig(campaignId).limits, {
      searches: batches,
      companies: rows.length,
      outreach,
      maxAttempts,
      elapsedMs: Math.max(0, ctx.clock() - campaign.createdAt),
    });
    const goal = computeCampaignGoal({
      goalConversations: campaign.goalConversations,
      established,
      awaitingResponse,
      inProgress: rows.length - won - lost,
      discarded,
      refused,
      invalidContacts,
      limitsExhausted: limits.exhausted,
      campaignActive: campaign.status === "active",
    });
    return {
      campaign,
      counts,
      established,
      awaitingResponse,
      inProgress: rows.length - won - lost,
      discarded,
      refused,
      invalidContacts,
      blocked,
      blockedLeads,
      waitingHuman,
      total: rows.length,
      active: rows.length - won - lost,
      won,
      lost,
      limits,
      goal,
    };
  }

  /** Persiste o snapshot e decide o desfecho da campanha. */
  function evaluateGoal(campaignId: string): CampaignGoalStatus {
    const progress = computeProgress(campaignId);
    const now = ctx.clock();
    const isActive = progress.campaign.status === "active";
    if (progress.goal.goalReached && (isActive || progress.campaign.status === "limits_reached")) {
      deps.campaigns.updateStatus(campaignId, "goal_reached", {
        outcome: "goal_reached",
        reason: `Meta de ${progress.goal.goal} conversas estabelecidas atingida (${progress.goal.established}).`,
      });
      recordActivity({
        campaignId,
        type: "goal_reached",
        toStage: OUTREACH_GOAL_STAGE,
        detail: { established: progress.goal.established, goal: progress.goal.goal },
      });
    } else if (progress.limits.exhausted && isActive) {
      deps.campaigns.updateStatus(campaignId, "limits_reached", {
        outcome: "limits_reached",
        reason: `Limites atingidos: ${progress.limits.reached.map((item) => `${item.limit} (${item.used}/${item.max})`).join(", ")}.`,
      });
      recordActivity({
        campaignId,
        type: "limits_reached",
        detail: { reached: progress.limits.reached },
      });
    } else if (!progress.goal.goalReached && !progress.limits.exhausted && progress.campaign.status !== "active" && progress.campaign.status !== "paused" && progress.campaign.status !== "archived") {
      deps.campaigns.updateStatus(campaignId, "active", { outcome: null, reason: null });
    }
    ctx.db
      .update(campaigns)
      .set({
        progressJson: JSON.stringify({
          established: progress.established,
          remaining: progress.goal.remaining,
          awaitingResponse: progress.awaitingResponse,
          discarded: progress.discarded,
          refused: progress.refused,
          invalidContacts: progress.invalidContacts,
          outcome: progress.goal.outcome,
          capturedAt: now,
        }),
        lastCheckpointAt: now,
        updatedAt: now,
      })
      .where(eq(campaigns.id, campaignId))
      .run();
    return progress.goal;
  }

  function applyInboundToRow(input: {
    campaignId: string;
    row: CampaignLeadRow;
    message: { id: string; body: string; responseKind: string | null; createdAt: number };
    kind: ResponseKind;
    actor?: string;
  }): { outcome: string; stage: string } {
    const current = getCampaignLead(input.campaignId, input.row.leadId);
    const stage = (normalizeOutreachStage(current.stage) ?? current.stage) as CampaignStage;
    if (isTerminalCampaignStage(stage)) return { outcome: "terminal", stage };
    const now = ctx.clock();
    if (!current.firstResponseAt) {
      ctx.db.update(campaignLeads).set({ firstResponseAt: now }).where(eq(campaignLeads.id, current.id)).run();
    }

    const tryAdvance = (to: CampaignStage, note: string) => {
      try {
        return advanceRow({ campaignId: input.campaignId, row: current, to, note, automatic: true, actor: input.actor ?? "campaign" });
      } catch {
        return null;
      }
    };

    // Se a mensagem chegou logo após o envio, primeiro reconcilia o estado de espera.
    if (stage === "outreach_sent") {
      tryAdvance("awaiting_response", "Resposta recebida: saindo de aguardando.");
    }

    if (input.kind === "opt_out" || input.kind === "human_refusal") {
      if (!isOutreachExceptionStage(stage) && stage !== "sale_confirmed") {
        tryAdvance("refused", `Resposta classificada como ${input.kind}.`);
      }
      recordActivity({
        campaignId: input.campaignId,
        campaignLeadId: current.id,
        leadId: input.row.leadId,
        type: input.kind === "opt_out" ? "opt_out" : "refusal",
        fromStage: stage,
        toStage: "refused",
        detail: { messageId: input.message.id },
      });
      return { outcome: "refused", stage: "refused" };
    }

    if (input.kind === "invalid_number") {
      if (!isOutreachExceptionStage(stage) && stage !== "sale_confirmed") tryAdvance("invalid_contact", "Número inválido.");
      recordActivity({
        campaignId: input.campaignId,
        campaignLeadId: current.id,
        leadId: input.row.leadId,
        type: "invalid_contact",
        fromStage: stage,
        toStage: "invalid_contact",
        detail: { messageId: input.message.id },
      });
      return { outcome: "invalid_contact", stage: "invalid_contact" };
    }

    if (isAutomaticResponse(input.kind)) {
      recordActivity({
        campaignId: input.campaignId,
        campaignLeadId: current.id,
        leadId: input.row.leadId,
        type: "automatic_response",
        fromStage: stage,
        detail: { messageId: input.message.id, kind: input.kind },
      });
      return { outcome: "automatic_ignored", stage };
    }

    // Resposta humana: avança para "resposta recebida" e, se relevante, para "conversa estabelecida".
    let currentStage = stage;
    if (!hasReachedOutreachStage(currentStage, "human_response_received")) {
      const advanced = tryAdvance("human_response_received", `Resposta humana (${input.kind}).`);
      if (advanced) currentStage = "human_response_received";
    }
    if (input.kind === "human_interest" && !hasReachedOutreachStage(currentStage, OUTREACH_GOAL_STAGE)) {
      const advanced = tryAdvance(OUTREACH_GOAL_STAGE, "Interesse humano relevante: conversa estabelecida.");
      if (advanced) currentStage = OUTREACH_GOAL_STAGE;
    }
    recordActivity({
      campaignId: input.campaignId,
      campaignLeadId: current.id,
      leadId: input.row.leadId,
      type: input.kind === "human_interest" ? "conversation_established" : "human_response",
      fromStage: stage,
      toStage: currentStage,
      detail: { messageId: input.message.id, kind: input.kind },
    });
    return { outcome: input.kind === "human_interest" ? "conversation_established" : "human_response", stage: currentStage };
  }

  function addLeads(input: { campaignId: string; leadIds: string[] }) {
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
          stage: "company_found",
          evidence: {},
          note: null,
          updatedAt: now,
          history: [{ stage: "company_found", at: now }],
        };
        ctx.db
          .insert(campaignLeads)
          .values({
            id: newId(ID_PREFIX.campaignLead),
            campaignId: input.campaignId,
            leadId,
            stage: "company_found",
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
  }

  function blockLeadInternal(input: { campaignId: string; leadId: string; reason: string; actor?: string }) {
    getCampaign(input.campaignId);
    const row = getCampaignLead(input.campaignId, input.leadId);
    const now = ctx.clock();
    const checkpoint: CampaignCheckpoint = parseCheckpoint(row.checkpointJson) ?? {
      stage: (normalizeOutreachStage(row.stage) ?? row.stage) as CampaignStage,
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
    recordActivity({
      campaignId: input.campaignId,
      campaignLeadId: row.id,
      leadId: input.leadId,
      type: "blocked",
      detail: { reason: input.reason, by: input.actor ?? "codex" },
    });
    recordAudit(ctx, {
      actor: input.actor ?? "codex",
      action: "campaign.lead_blocked",
      entityType: "campaign_lead",
      entityId: row.id,
      detail: { campaignId: input.campaignId, leadId: input.leadId, reason: input.reason },
    });
    return ctx.db.select().from(campaignLeads).where(eq(campaignLeads.id, row.id)).get()!;
  }

  /**
   * Registra o motivo de uma falha de abordagem no estado da campanha:
   * inválido vira contato inválido; DNC vira recusa; falta de autorização
   * fica aguardando consentimento (bloqueado), sem parar a campanha.
   */
  function recordOutreachFailure(input: { leadId: string; code: string | null; error: string }) {
    const rows = ctx.db.select().from(campaignLeads).where(eq(campaignLeads.leadId, input.leadId)).all();
    const recorded: Array<{ campaignId: string; outcome: string }> = [];
    for (const row of rows) {
      const stage = (normalizeOutreachStage(row.stage) ?? row.stage) as CampaignStage;
      if (isTerminalCampaignStage(stage)) continue;
      let outcome = "error_recorded";
      if (input.code === "whatsapp_invalid") {
        try {
          advanceRow({ campaignId: row.campaignId, row, to: "invalid_contact", automatic: true, note: input.error });
          outcome = "invalid_contact";
        } catch {
          /* mantém o erro registrado */
        }
      } else if (input.code === "do_not_contact") {
        try {
          advanceRow({ campaignId: row.campaignId, row, to: "refused", automatic: true, note: input.error });
          outcome = "refused";
        } catch {
          /* mantém o erro registrado */
        }
      } else if (input.code === "recipient_authorization_missing") {
        blockLeadInternal({
          campaignId: row.campaignId,
          leadId: input.leadId,
          reason: "Aguardando autorização do destinatário para comunicação comercial.",
          actor: "campaign",
        });
        outcome = "awaiting_consent";
      }
      if (outcome === "error_recorded") {
        ctx.db
          .update(campaignLeads)
          .set({ lastError: input.error.slice(0, 1_000), updatedAt: ctx.clock() })
          .where(eq(campaignLeads.id, row.id))
          .run();
      }
      recordActivity({
        campaignId: row.campaignId,
        campaignLeadId: row.id,
        leadId: input.leadId,
        type: "outreach_failed",
        detail: { code: input.code, error: input.error.slice(0, 500), outcome },
      });
      recorded.push({ campaignId: row.campaignId, outcome });
    }
    return recorded;
  }

  return {
    playbook() {
      return CAMPAIGN_STAGES.map((stage) => CAMPAIGN_PLAYBOOK[stage]);
    },

    start(input: {
      name: string;
      targetCity: string;
      targetState?: string;
      targetSegment: string;
      goalConversations?: number;
      /** Alias legado: agora interpretado como meta de CONVERSAS. */
      goalLeads?: number;
      limits?: Partial<CampaignLimits>;
      cities?: string[];
      segments?: string[];
      sources?: string[];
      notes?: string;
    }) {
      const goal = input.goalConversations ?? input.goalLeads ?? 0;
      if (goal < 0 || goal > 10_000) throw new ValidationError("Meta de conversas inválida.");
      const limits = mergeCampaignLimits(input.limits);
      const campaign = deps.campaigns.create({
        name: input.name,
        targetCity: input.targetCity,
        ...(input.targetState ? { targetState: input.targetState } : {}),
        targetSegment: input.targetSegment,
        goalConversations: goal,
        limits,
        targets: {
          cities: input.cities ?? [input.targetCity],
          segments: input.segments ?? [input.targetSegment],
          sources: input.sources ?? [],
        },
        ...(input.notes ? { notes: input.notes } : {}),
      });
      recordAudit(ctx, {
        actor: "codex",
        action: "campaign.workflow_started",
        entityType: "campaign",
        entityId: campaign.id,
        detail: {
          goalConversations: goal,
          city: campaign.targetCity,
          segment: campaign.targetSegment,
          limits,
        },
      });
      return { campaign, playbook: this.playbook(), goal };
    },

    addLeads,

    /** Registra (ou localiza) a conversa comercial e aplica o efeito da resposta no funil. */
    recordInboundMessage(input: {
      leadId: string;
      messageId?: string;
      kind?: ResponseKind;
      actor?: string;
    }) {
      const lead = ctx.db.select().from(leads).where(eq(leads.id, input.leadId)).get();
      if (!lead) throw new NotFoundError("lead", input.leadId);
      const message = input.messageId
        ? ctx.db.select().from(messages).where(eq(messages.id, input.messageId)).get()
        : ctx.db
            .select()
            .from(messages)
            .where(and(eq(messages.leadId, input.leadId), eq(messages.direction, "inbound")))
            .orderBy(desc(messages.createdAt))
            .limit(1)
            .get();
      if (!message) return { processed: false as const, reason: "no_inbound_message" };

      const classification = classifyInboundResponse(message.body);
      const kind = input.kind ?? ((message.responseKind as ResponseKind | null) ?? classification.kind);
      const meta = {
        kind,
        automatic: isAutomaticResponse(kind),
        human: isHumanResponse(kind),
        establishesConversation: kind === "human_interest",
        matched: classification.matched,
        reviewedBy: input.actor ?? null,
      };
      ctx.db
        .update(messages)
        .set({ responseKind: kind, responseMetaJson: JSON.stringify(meta) })
        .where(eq(messages.id, message.id))
        .run();

      const rows = ctx.db
        .select()
        .from(campaignLeads)
        .where(and(eq(campaignLeads.leadId, input.leadId), notInArray(campaignLeads.stage, ["discarded"])))
        .all();
      const results: Array<{ campaignId: string; outcome: string; stage: string }> = [];
      for (const row of rows) {
        const result = applyInboundToRow({ campaignId: row.campaignId, row, message, kind, ...(input.actor ? { actor: input.actor } : {}) });
        results.push({ campaignId: row.campaignId, ...result });
        evaluateGoal(row.campaignId);
      }
      recordAudit(ctx, {
        actor: input.actor ?? "campaign",
        action: "campaign.inbound_classified",
        entityType: "message",
        entityId: message.id,
        detail: { leadId: input.leadId, kind, campaigns: results.length },
      });
      return { processed: true as const, kind, results };
    },

    /** Chamado pelo worker após envio confirmado: atualiza estágios e tentativas. */
    recordOutboundSent(input: { leadId: string; messageId: string }) {
      const now = ctx.clock();
      const rows = ctx.db.select().from(campaignLeads).where(eq(campaignLeads.leadId, input.leadId)).all();
      const results: Array<{ campaignId: string; stage: string; attempt: number; limited: boolean }> = [];
      for (const row of rows) {
        const stage = (normalizeOutreachStage(row.stage) ?? row.stage) as CampaignStage;
        if (isTerminalCampaignStage(stage)) continue;
        const { limits } = readConfig(row.campaignId);
        const attempt = row.attemptCount + 1;
        const limited = attempt > limits.maxAttemptsPerLead;
        ctx.db
          .update(campaignLeads)
          .set({ attemptCount: attempt, lastContactAt: now, updatedAt: now })
          .where(eq(campaignLeads.id, row.id))
          .run();
        ctx.db.update(leads).set({ lastContactAt: now }).where(eq(leads.id, input.leadId)).run();
        let currentStage = stage;
        if (!limited) {
          if (stage === "demo_site_published") {
            const first = advanceRow({ campaignId: row.campaignId, row, to: "outreach_sent", automatic: true, note: "Mensagem enviada." });
            if (first.advanced) currentStage = "outreach_sent";
          }
          if (currentStage === "outreach_sent") {
            const second = advanceRow({
              campaignId: row.campaignId,
              row: { ...row, stage: currentStage },
              to: "awaiting_response",
              automatic: true,
              note: "Aguardando resposta do cliente.",
            });
            if (second.advanced) currentStage = "awaiting_response";
          }
        } else {
          recordActivity({
            campaignId: row.campaignId,
            campaignLeadId: row.id,
            leadId: input.leadId,
            type: "attempt_limit_reached",
            fromStage: stage,
            detail: { attempt, max: limits.maxAttemptsPerLead, messageId: input.messageId },
          });
        }
        recordActivity({
          campaignId: row.campaignId,
          campaignLeadId: row.id,
          leadId: input.leadId,
          type: "outreach_sent",
          fromStage: stage,
          toStage: currentStage,
          detail: { messageId: input.messageId, attempt },
        });
        evaluateGoal(row.campaignId);
        results.push({ campaignId: row.campaignId, stage: currentStage, attempt, limited });
      }
      return { processed: results.length, results };
    },

    /**
     * Reconciliação completa (retomada após reinício):
     * re-deriva o funil das mensagens persistidas sem duplicar contatos.
     */
    sync(campaignId: string) {
      getCampaign(campaignId);
      const rows = activeRows(campaignId);
      let advanced = 0;
      const effects: Array<{ leadId: string; outcome: string; stage: string }> = [];

      for (const row of rows) {
        const current = getCampaignLead(campaignId, row.leadId);
        const stage = (normalizeOutreachStage(current.stage) ?? current.stage) as CampaignStage;
        // WhatsApp inválido descoberto depois do início (antes de uma conversa real).
        const latestChannelCheck = latestWhatsAppCheck(row.leadId);
        if (
          latestChannelCheck?.state === "invalid" &&
          latestChannelCheck.checkedAt >= current.createdAt &&
          !hasReachedOutreachStage(stage, "conversation_established") &&
          !isOutreachExceptionStage(stage)
        ) {
          try {
            advanceRow({ campaignId, row: current, to: "invalid_contact", automatic: true, note: "Número sem WhatsApp." });
            advanced += 1;
            continue;
          } catch {
            /* segue */
          }
        }

        // Mensagens inbound ainda não processadas.
        const lastOutbound = outboundMessages(row.leadId)
          .filter((message) => message.status === "sent")
          .sort((a, b) => b.createdAt - a.createdAt)[0];
        const pendingInbound = inboundMessages(row.leadId).filter((message) => {
          if (lastOutbound && message.createdAt <= lastOutbound.createdAt) return false;
          if (!message.responseKind) return true;
          if (["human_refusal", "opt_out", "invalid_number"].includes(message.responseKind)) {
            return !isTerminalCampaignStage(stage);
          }
          if (message.responseKind === "human_interest") return !current.establishedAt;
          return false;
        });
        for (const message of pendingInbound) {
          const classification = classifyInboundResponse(message.body);
          ctx.db
            .update(messages)
            .set({
              responseKind: classification.kind,
              responseMetaJson: JSON.stringify({ kind: classification.kind, matched: classification.matched, source: "sync" }),
            })
            .where(eq(messages.id, message.id))
            .run();
          const result = applyInboundToRow({ campaignId, row: current, message, kind: classification.kind });
          effects.push({ leadId: row.leadId, ...result });
          advanced += 1;
        }

        // Abordagem enviada e sem resposta: aguardando.
        if (stage === "outreach_sent" && lastOutbound) {
          try {
            advanceRow({
              campaignId,
              row: current,
              to: "awaiting_response",
              automatic: true,
              note: "Reconciliação: mensagem enviada sem resposta.",
            });
            advanced += 1;
          } catch {
            /* segue */
          }
        }
      }

      const goal = evaluateGoal(campaignId);
      recordAudit(ctx, {
        actor: "campaign",
        action: "campaign.synced",
        entityType: "campaign",
        entityId: campaignId,
        detail: { advanced, effects: effects.length },
      });
      return { campaignId, advanced, effects, goal };
    },

    nextActions(input: { campaignId: string; limit?: number }) {
      getCampaign(input.campaignId);
      const limit = Math.min(Math.max(input.limit ?? 10, 1), 50);
      const rows = activeRows(input.campaignId).sort((a, b) => a.updatedAt - b.updatedAt);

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
        const stage = (normalizeOutreachStage(row.stage) ?? row.stage) as CampaignStage;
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
        if (stage === "awaiting_response") {
          waitingOn = "client_response";
        } else if (stage === "pix_sent") {
          waitingOn = "payment";
        } else if (stage === "payment_reported" || stage === "handoff_to_rafael") {
          waitingOn = "human";
        } else if (stage === "conversation_established" || stage === "negotiating") {
          waitingOn = "codex_action";
        }

        actions.push({
          campaignLeadId: row.id,
          leadId: row.leadId,
          companyName: lead?.companyName ?? "?",
          phone: lead?.phoneE164 ?? lead?.whatsappId ?? null,
          whatsappStatus: lead?.whatsappStatus ?? "unknown",
          contactAuthorized: lead?.contactAuthorized ?? false,
          stage,
          stageLabel: CAMPAIGN_PLAYBOOK[stage].title,
          nextStage: nextStageOf(stage),
          waitingOn,
          establishedAt: row.establishedAt,
          attemptCount: row.attemptCount,
          checkpoint,
          action: CAMPAIGN_PLAYBOOK[stage],
        });
      }

      return {
        campaignId: input.campaignId,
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
      const row = getCampaignLead(input.campaignId, input.leadId);
      const result = advanceRow({
        campaignId: input.campaignId,
        row,
        to: input.stage,
        evidence: input.evidence,
        note: input.note ?? null,
      });
      const goal = evaluateGoal(input.campaignId);
      return { ...result, goal };
    },

    /** Bloqueia o lead na campanha (falta de dado, erro externo, revisão humana). */
    blockLead: blockLeadInternal,

    /**
     * Primeira abordagem em lote com tratamento automático de falhas por lead.
     * Um lead inelegível nunca interrompe os demais.
     */
    outreachBatch(input: { items: Array<{ leadId: string; body: string }> }) {
      if (!deps.conversations) throw new ValidationError("Serviço de conversas não configurado.");
      const results = deps.conversations.startOutreachBatch(input);
      const failures = results
        .filter((result) => !result.ok)
        .map((result) => ({
          leadId: result.leadId,
          code: result.code ?? null,
          recorded: recordOutreachFailure({
            leadId: result.leadId,
            code: result.code ?? null,
            error: result.error,
          }),
        }));
      return { results, failures };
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
      recordActivity({
        campaignId: input.campaignId,
        campaignLeadId: row.id,
        leadId: input.leadId,
        type: "resumed",
        detail: { note: input.note ?? null },
      });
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
      const progress = computeProgress(campaignId);
      return {
        campaign: progress.campaign,
        goal: progress.goal,
        goalConversations: progress.goal.goal,
        goalLeads: progress.campaign.goalLeads,
        established: progress.established,
        remaining: progress.goal.remaining,
        awaitingResponse: progress.awaitingResponse,
        discarded: progress.discarded,
        refused: progress.refused,
        invalidContacts: progress.invalidContacts,
        total: progress.total,
        active: progress.active,
        won: progress.won,
        lost: progress.lost,
        blocked: progress.blocked,
        blockedLeads: progress.blockedLeads.slice(0, 20),
        waitingHuman: progress.waitingHuman,
        counts: progress.counts,
        limits: progress.limits,
      };
    },

    /** Ponto de decisão: continuar pesquisando, processar respostas ou encerrar. */
    control(campaignId: string) {
      const goal = evaluateGoal(campaignId);
      const progress = computeProgress(campaignId);
      return {
        campaignId,
        status: progress.campaign.status,
        outcome: progress.campaign.outcome,
        outcomeReason: progress.campaign.outcomeReason,
        goal,
        limits: progress.limits,
        batches: ctx.db
          .select({ n: sql<number>`count(*)` })
          .from(campaignBatches)
          .where(eq(campaignBatches.campaignId, campaignId))
          .get()?.n ?? 0,
        nextStep: goal.shouldSearchMore
          ? "Executar campaign_next_batch (lote controlado) e processar respostas pendentes."
          : "Não iniciar novas oportunidades; processar respostas e negociações existentes.",
        priority: progress.awaitingResponse > 0 ? "process_responses" : "prospect",
      };
    },

    /** Lote de prospecção contínua: pesquisa, filtra, registra e adiciona à campanha. */
    async nextBatch(input: {
      campaignId: string;
      limit?: number;
      city?: string;
      segment?: string;
      source?: string;
      minScore?: number;
      autoRegister?: boolean;
    }): Promise<CampaignBatchResult> {
      const campaign = getCampaign(input.campaignId);
      const goalBefore = evaluateGoal(input.campaignId);
      const config = readConfig(input.campaignId);
      const batchCount =
        ctx.db
          .select({ n: sql<number>`count(*)` })
          .from(campaignBatches)
          .where(eq(campaignBatches.campaignId, input.campaignId))
          .get()?.n ?? 0;
      if (!goalBefore.shouldSearchMore) {
        return {
          searched: false,
          reason: goalBefore.recommendation,
          goal: goalBefore,
        };
      }
      if (!deps.prospecting) throw new ValidationError("Serviço de prospecção não configurado.");
      const elapsed = ctx.clock() - campaign.createdAt;
      if (batchCount >= config.limits.maxSearches || elapsed >= config.limits.maxDurationMs) {
        evaluateGoal(input.campaignId);
        return {
          searched: false,
          reason: "Limite de pesquisas ou duração atingido.",
          goal: computeProgress(input.campaignId).goal,
        };
      }

      const rotated = pickBatchTarget(config.targets, batchCount);
      const city = input.city ?? rotated.city ?? campaign.targetCity ?? null;
      const segment = input.segment ?? rotated.segment ?? campaign.targetSegment ?? null;
      if (!city || !segment) throw new ValidationError("Informe cidade e segmento para o lote.");
      const source = input.source ?? config.targets.sources[batchCount % Math.max(config.targets.sources.length, 1)];
      const requestedLimit = Math.min(Math.max(input.limit ?? 15, 1), 50);
      const minScore = input.minScore ?? MIN_QUALIFIED_SCORE;

      let search: Awaited<ReturnType<ProspectingService["search"]>>;
      try {
        search = await deps.prospecting.search({
          city,
          segment,
          limit: requestedLimit,
          ...(source ? { source } : {}),
        });
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        const batchId = newId(ID_PREFIX.campaignBatch);
        ctx.db
          .insert(campaignBatches)
          .values({
            id: batchId,
            campaignId: input.campaignId,
            source: source ?? "auto",
            city,
            segment,
            requestedLimit,
            status: "failed",
            error: reason.slice(0, 1_000),
            createdAt: ctx.clock(),
          })
          .run();
        recordActivity({
          campaignId: input.campaignId,
          type: "batch_failed",
          detail: { city, segment, source: source ?? "auto", error: reason.slice(0, 500) },
        });
        deps.campaigns.updateStatus(input.campaignId, "active", {
          outcome: null,
          reason: `Falha no lote: ${reason.slice(0, 200)}`,
        });
        return { searched: true, batchId, status: "failed", error: reason, city, segment, source: source ?? "auto", goal: computeProgress(input.campaignId).goal };
      }

      const { limits } = config;
      const registeredSoFar = campaignLeadRows(input.campaignId).length;
      const remainingCompanies = Math.max(0, limits.maxCompanies - registeredSoFar);
      const selected: typeof search.candidates = [];
      let duplicates = 0;
      let skipped = 0;
      for (const candidate of search.candidates) {
        if (selected.length >= remainingCompanies) {
          skipped += 1;
          continue;
        }
        if (candidate.duplicateOf) {
          duplicates += 1;
          const duplicate = candidate.duplicateOf;
          const alreadyInFunnel =
            !duplicate.leadId ||
            hasPriorOutreach(duplicate.leadId) ||
            ["contacted", "engaged", "negotiating", "won", "lost", "do_not_contact"].includes(duplicate.status);
          if (alreadyInFunnel) {
            skipped += 1;
            continue;
          }
          // Duplicata ainda não contatada: segue para merge no CRM e entrada na campanha.
        }
        if (!candidate.phone || candidate.score.score < minScore) {
          skipped += 1;
          continue;
        }
        selected.push(candidate);
      }

      const batchId = newId(ID_PREFIX.campaignBatch);
      let registered = 0;
      let addedToCampaign = 0;
      const candidateSummaries: NonNullable<CampaignBatchResult["candidates"]> = [];
      if (input.autoRegister !== false && selected.length > 0) {
        const registration = deps.prospecting.register({ candidates: selected, campaignId: input.campaignId });
        const leadIds: string[] = [];
        for (const result of registration.results) {
          if (result.status !== "error" && result.leadId) {
            registered += 1;
            leadIds.push(result.leadId);
            const lead = ctx.db.select().from(leads).where(eq(leads.id, result.leadId)).get();
            candidateSummaries.push({
              leadId: result.leadId,
              companyName: result.companyName,
              phone: lead?.phoneE164 ?? null,
              leadScore: lead?.leadScore ?? 0,
              hasWebsite: lead?.hasWebsite ?? false,
            });
          }
        }
        if (leadIds.length > 0) {
          const added = addLeads({ campaignId: input.campaignId, leadIds });
          addedToCampaign = added.added.length;
        }
      }

      ctx.db
        .insert(campaignBatches)
        .values({
          id: batchId,
          campaignId: input.campaignId,
          source: search.source,
          city,
          segment,
          requestedLimit,
          found: search.candidates.length,
          qualified: selected.length,
          duplicates,
          skipped,
          registered,
          addedToCampaign,
          status: "completed",
          createdAt: ctx.clock(),
        })
        .run();
      recordActivity({
        campaignId: input.campaignId,
        type: "batch_searched",
        detail: {
          batchId,
          city,
          segment,
          source: search.source,
          found: search.candidates.length,
          qualified: selected.length,
          registered,
          addedToCampaign,
        },
      });
      const goal = evaluateGoal(input.campaignId);
      return {
        searched: true,
        batchId,
        status: "completed",
        error: null,
        city,
        segment,
        source: search.source,
        found: search.candidates.length,
        qualified: selected.length,
        duplicates,
        skipped,
        registered,
        addedToCampaign,
        candidates: candidateSummaries.slice(0, 20),
        goal,
      };
    },

    /** Relatório completo da campanha (prospecção, contato, conversa, negociação e venda separados). */
    report(campaignId: string) {
      const progress = computeProgress(campaignId);
      const rows = campaignLeadRows(campaignId);
      const leadIds = [...new Set(rows.map((row) => row.leadId))];
      const leadRows = leadIds.length
        ? ctx.db.select().from(leads).where(inArray(leads.id, leadIds)).all()
        : [];
      const messageRows = leadIds.length
        ? ctx.db.select().from(messages).where(inArray(messages.leadId, leadIds)).all()
        : [];
      const siteRows = leadIds.length ? ctx.db.select().from(sites).where(inArray(sites.leadId, leadIds)).all() : [];
      const dealRows = leadIds.length ? ctx.db.select().from(deals).where(inArray(deals.leadId, leadIds)).all() : [];
      const paymentRows = leadIds.length
        ? ctx.db.select().from(payments).where(inArray(payments.leadId, leadIds)).all()
        : [];
      const batchRows = ctx.db
        .select()
        .from(campaignBatches)
        .where(eq(campaignBatches.campaignId, campaignId))
        .all();

      const outbound = messageRows.filter((message) => message.direction === "outbound");
      const inbound = messageRows.filter((message) => message.direction === "inbound");
      const humanResponses = inbound.filter((message) => isHumanResponse(message.responseKind as ResponseKind));
      const automaticResponses = inbound.filter((message) => isAutomaticResponse(message.responseKind as ResponseKind));
      const leadsWithOutreach = new Set(outbound.filter((message) => message.status === "sent").map((message) => message.leadId));
      const leadsWithHumanResponse = new Set(humanResponses.map((message) => message.leadId));
      const openDeals = dealRows.filter((deal) => deal.status === "open");
      const confirmedRevenue = paymentRows
        .filter((payment) => payment.status === "confirmed")
        .reduce((total, payment) => total + (payment.confirmedAmountCents ?? payment.amountCents), 0);

      return {
        campaign: progress.campaign,
        goal: progress.goal,
        prospecting: {
          companiesResearched: batchRows.reduce((total, batch) => total + batch.found, 0),
          companiesQualified: batchRows.reduce((total, batch) => total + batch.qualified, 0),
          duplicates: batchRows.reduce((total, batch) => total + batch.duplicates, 0),
          skipped: batchRows.reduce((total, batch) => total + batch.skipped, 0),
          registeredInCrm: leadRows.length,
          phonesFound: leadRows.filter((lead) => lead.phoneE164).length,
          whatsappAvailable: leadRows.filter((lead) => lead.whatsappStatus === "available").length,
          whatsappInvalid: leadRows.filter((lead) => lead.whatsappStatus === "invalid").length,
          authorizedContacts: leadRows.filter((lead) => lead.contactAuthorized).length,
          batches: batchRows.length,
        },
        contact: {
          messagesSent: outbound.filter((message) => message.status === "sent").length,
          messagesDelivered: outbound.filter((message) => ["delivered", "read"].includes(message.deliveryStatus)).length,
          messagesRead: outbound.filter((message) => message.deliveryStatus === "read").length,
          messagesFailed: outbound.filter((message) => message.status === "failed").length,
          leadsContacted: leadsWithOutreach.size,
          humanResponses: humanResponses.length,
          automaticResponses: automaticResponses.length,
          responseRate: percent(leadsWithHumanResponse.size, leadsWithOutreach.size),
        },
        conversations: {
          established: progress.established,
          awaitingResponse: progress.awaitingResponse,
          humanResponseLeads: leadsWithHumanResponse.size,
          conversionRate: percent(progress.established, leadsWithOutreach.size),
        },
        negotiation: {
          open: openDeals.length,
          proposalAccepted: rows.filter((row) => hasReachedOutreachStage(normalizeOutreachStage(row.stage) ?? "company_found", "proposal_accepted")).length,
          pixSent: rows.filter((row) => hasReachedOutreachStage(normalizeOutreachStage(row.stage) ?? "company_found", "pix_sent")).length,
          paymentsReported: paymentRows.filter((payment) => payment.status === "reported").length,
          awaitingConfirmation: paymentRows.filter((payment) => payment.status === "reported").length,
          refusals: progress.refused,
          invalidContacts: progress.invalidContacts,
          discarded: progress.discarded,
        },
        sales: {
          confirmed: progress.won,
          dealsDelivered: dealRows.filter((deal) => deal.stage === "delivered").length,
          potentialRevenueCents: openDeals.reduce((total, deal) => total + deal.totalCents, 0),
          confirmedRevenueCents: confirmedRevenue,
        },
        sites: {
          developed: siteRows.length,
          published: siteRows.filter((site) => ["demo_published", "staging_published", "production_published"].includes(site.deployStatus)).length,
        },
        counts: progress.counts,
        limits: progress.limits,
      };
    },

    /**
     * Portão de envio: limites de abordagens, tentativas por empresa e duração.
     * Chamado pelo worker imediatamente antes de enviar.
     */
    assertOutreachAllowed(leadId: string): { allowed: boolean; reason?: string } {
      const rows = ctx.db
        .select()
        .from(campaignLeads)
        .where(eq(campaignLeads.leadId, leadId))
        .all()
        .filter((row) => !isTerminalCampaignStage((normalizeOutreachStage(row.stage) ?? row.stage) as CampaignStage));
      for (const row of rows) {
        const campaign = getCampaign(row.campaignId);
        const { limits } = readConfig(row.campaignId);
        if (ctx.clock() - campaign.createdAt >= limits.maxDurationMs) {
          return { allowed: false, reason: "Duração máxima da campanha atingida." };
        }
        if (row.attemptCount >= limits.maxAttemptsPerLead) {
          return { allowed: false, reason: "Máximo de tentativas por empresa atingido." };
        }
        const campaignLeadIds = campaignLeadRows(row.campaignId).map((item) => item.leadId);
        const outreach =
          campaignLeadIds.length === 0
            ? 0
            : (ctx.db
                .select({ n: sql<number>`count(*)` })
                .from(messages)
                .where(
                  and(
                    inArray(messages.leadId, campaignLeadIds),
                    eq(messages.direction, "outbound"),
                    eq(messages.status, "sent"),
                  ),
                )
                .get()?.n ?? 0);
        if (outreach >= limits.maxOutreach) {
          return { allowed: false, reason: "Limite de abordagens da campanha atingido." };
        }
      }
      return { allowed: true };
    },

    /**
     * Portão técnico: dentro de campanha ativa, não se desenvolve site completo
     * antes de WhatsApp validado e autorização registrada.
     */
    assertSiteCreationAllowed(leadId: string): void {
      const rows = ctx.db
        .select()
        .from(campaignLeads)
        .where(eq(campaignLeads.leadId, leadId))
        .all();
      if (rows.length === 0) return; // operação avulsa fora de campanha
      for (const row of rows) {
        const campaign = getCampaign(row.campaignId);
        if (campaign.status === "archived") continue;
        const stage = (normalizeOutreachStage(row.stage) ?? row.stage) as CampaignStage;
        if (isOutreachExceptionStage(stage)) {
          throw new BusinessRuleError("Oportunidade encerrada nesta campanha: desenvolvimento de site bloqueado.", {
            stage,
            campaignId: row.campaignId,
          });
        }
        if (!hasReachedOutreachStage(stage, "contact_authorized")) {
          throw new BusinessRuleError(
            "Antes de desenvolver o site: valide o WhatsApp e registre a autorização de contato.",
            { stage, required: "contact_authorized", campaignId: row.campaignId },
          );
        }
      }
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
        const lastInbound = [...recent].reverse().find((message) => message.direction === "inbound");
        const identityDisclosure = lastInbound ? buildIdentityDisclosure(lastInbound.body) : null;
        if (lead.doNotContact) suggestedAction = "Respeitar opt-out: nenhuma resposta comercial.";
        else if (pendingHandoff) suggestedAction = "Transferência pendente: aguardar o Rafael; não responder comercialmente.";
        else if (identityDisclosure?.asked) {
          suggestedAction = `Pergunta de identidade: responder com honestidade e leveza ("${identityDisclosure.suggestedReply}") e seguir o atendimento.`;
        } else if (deal?.stage === "awaiting_balance") suggestedAction = "Saldo: confirmar aprovação e enviar instruções PIX do saldo.";
        else if (deal?.stage === "awaiting_payment") suggestedAction = "Acompanhar pagamento; se o cliente informar pagamento, registrar e transferir.";
        else if (!lead.contactAuthorized) suggestedAction = "Sem autorização de contato: não enviar abordagem.";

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
          identityDisclosure: identityDisclosure?.asked ? identityDisclosure : null,
          recentMessages: recent.map((message) => ({
            direction: message.direction,
            body: message.body,
            at: message.createdAt,
            responseKind: message.responseKind,
            untrusted: message.isUntrusted,
          })),
          suggestedAction,
        };
      });
    },
  };
}

function nextStageOf(stage: CampaignStage): CampaignStage | null {
  return nextOutreachStage(stage);
}

export type CampaignRunnerService = ReturnType<typeof createCampaignRunnerService>;
