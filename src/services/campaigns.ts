import { and, desc, eq, type SQL } from "drizzle-orm";
import { ID_PREFIX, newId } from "../core/ids.js";
import { NotFoundError } from "../core/errors.js";
import { mergeCampaignLimits, type CampaignLimits } from "../domain/campaign-goal.js";
import { campaigns } from "../db/schema.js";
import { recordAudit, recordEvent } from "./audit.js";
import type { ServiceContext } from "./context.js";

export type CampaignRow = typeof campaigns.$inferSelect;

export const CAMPAIGN_STATUSES = ["active", "paused", "goal_reached", "limits_reached", "archived"] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

export interface CreateCampaignInput {
  name: string;
  targetCity?: string;
  targetState?: string;
  targetSegment?: string;
  /** Legado: espelha a meta de conversas. */
  goalLeads?: number;
  goalConversations?: number;
  limits?: Partial<CampaignLimits>;
  targets?: { cities?: string[]; segments?: string[]; sources?: string[] };
  notes?: string;
}

export function createCampaignService(ctx: ServiceContext) {
  return {
    create(input: CreateCampaignInput): CampaignRow {
      const now = ctx.clock();
      const id = newId(ID_PREFIX.campaign);
      const goal = input.goalConversations ?? input.goalLeads ?? 0;
      const limits = mergeCampaignLimits(input.limits);
      const targets = {
        cities: input.targets?.cities ?? (input.targetCity ? [input.targetCity] : []),
        segments: input.targets?.segments ?? (input.targetSegment ? [input.targetSegment] : []),
        sources: input.targets?.sources ?? [],
      };
      ctx.db
        .insert(campaigns)
        .values({
          id,
          name: input.name,
          status: "active",
          targetCity: input.targetCity ?? null,
          targetState: input.targetState ?? null,
          targetSegment: input.targetSegment ?? null,
          goalLeads: goal,
          goalKind: "conversations",
          goalConversations: goal,
          limitsJson: JSON.stringify({ limits, targets }),
          outcome: null,
          outcomeReason: null,
          notes: input.notes ?? null,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      recordAudit(ctx, {
        actor: "codex",
        action: "campaign.created",
        entityType: "campaign",
        entityId: id,
        detail: { name: input.name, goalConversations: goal, limits, targets },
      });
      recordEvent(ctx, {
        type: "campaign.created",
        entityType: "campaign",
        entityId: id,
        payload: { name: input.name, goalConversations: goal },
      });
      return this.get(id);
    },

    get(campaignId: string): CampaignRow {
      const row = ctx.db.select().from(campaigns).where(eq(campaigns.id, campaignId)).get();
      if (!row) throw new NotFoundError("campanha", campaignId);
      return row;
    },

    list(filter: { status?: string; limit?: number } = {}): CampaignRow[] {
      const conditions: SQL[] = [];
      if (filter.status) conditions.push(eq(campaigns.status, filter.status));
      const limit = Math.min(Math.max(filter.limit ?? 50, 1), 200);
      const query = ctx.db.select().from(campaigns);
      const withWhere = conditions.length > 0 ? query.where(and(...conditions)) : query;
      return withWhere.orderBy(desc(campaigns.createdAt)).limit(limit).all();
    },

    updateStatus(
      campaignId: string,
      status: CampaignStatus,
      options: { outcome?: string | null; reason?: string | null } = {},
    ): CampaignRow {
      const current = this.get(campaignId);
      ctx.db
        .update(campaigns)
        .set({
          status,
          outcome: options.outcome !== undefined ? options.outcome : current.outcome,
          outcomeReason: options.reason !== undefined ? options.reason : current.outcomeReason,
          updatedAt: ctx.clock(),
        })
        .where(eq(campaigns.id, campaignId))
        .run();
      recordAudit(ctx, {
        actor: "codex",
        action: "campaign.status_changed",
        entityType: "campaign",
        entityId: campaignId,
        detail: { from: current.status, status, outcome: options.outcome ?? null, reason: options.reason ?? null },
      });
      return this.get(campaignId);
    },

    /** Ajusta a meta de conversas de uma campanha já criada. */
    setGoal(campaignId: string, goalConversations: number, actor = "codex"): CampaignRow {
      this.get(campaignId);
      ctx.db
        .update(campaigns)
        .set({ goalConversations, goalLeads: goalConversations, goalKind: "conversations", updatedAt: ctx.clock() })
        .where(eq(campaigns.id, campaignId))
        .run();
      recordAudit(ctx, {
        actor,
        action: "campaign.goal_updated",
        entityType: "campaign",
        entityId: campaignId,
        detail: { goalConversations },
      });
      return this.get(campaignId);
    },
  };
}

export type CampaignService = ReturnType<typeof createCampaignService>;
