import { desc, eq, inArray, sql } from "drizzle-orm";
import { auditLog, campaignLeads, campaigns, deals, handoffs, leads, messages, payments, sites, tasks } from "../db/schema.js";
import type { ServiceContext } from "./context.js";

/**
 * Agregação do dashboard a partir do SQLite.
 * Nenhum indicador é fictício: tudo é calculado do banco.
 */
export function createOverviewService(ctx: ServiceContext) {
  return {
    snapshot() {
      const db = ctx.db;
      const countOf = (query: { get(): { n: number } | undefined }) => query.get()?.n ?? 0;

      const totalLeads = countOf(db.select({ n: sql<number>`count(*)` }).from(leads));
      const activeCampaigns = countOf(
        db.select({ n: sql<number>`count(*)` }).from(campaigns).where(eq(campaigns.status, "active")),
      );
      const sitesCreated = countOf(db.select({ n: sql<number>`count(*)` }).from(sites));
      const sitesPublished = countOf(
        db
          .select({ n: sql<number>`count(*)` })
          .from(sites)
          .where(inArray(sites.deployStatus, ["demo_published", "staging_published", "production_published"])),
      );
      const contactsMade = countOf(
        db
          .select({ n: sql<number>`count(distinct ${messages.leadId})` })
          .from(messages)
          .where(sql`${messages.direction} = 'outbound' and ${messages.status} = 'sent'`),
      );
      const responsesReceived = countOf(
        db
          .select({ n: sql<number>`count(distinct ${messages.leadId})` })
          .from(messages)
          .where(sql`${messages.direction} = 'inbound' and ${messages.responseKind} in ('human_interest','human_neutral','human_refusal','opt_out')`),
      );
      const conversationsEstablished = countOf(
        db
          .select({ n: sql<number>`count(distinct ${campaignLeads.leadId})` })
          .from(campaignLeads)
          .where(sql`${campaignLeads.establishedAt} is not null`),
      );
      const openDeals = db.select().from(deals).where(eq(deals.status, "open")).all();
      const wonDeals = countOf(db.select({ n: sql<number>`count(*)` }).from(deals).where(eq(deals.status, "won")));
      const lostDeals = countOf(
        db
          .select({ n: sql<number>`count(*)` })
          .from(deals)
          .where(inArray(deals.status, ["lost", "cancelled"])),
      );
      const confirmedRevenue =
        db
          .select({
            total: sql<number>`coalesce(sum(coalesce(${payments.confirmedAmountCents}, ${payments.amountCents})), 0)`,
          })
          .from(payments)
          .where(eq(payments.status, "confirmed"))
          .get()?.total ?? 0;
      const reportedPayments = countOf(
        db.select({ n: sql<number>`count(*)` }).from(payments).where(eq(payments.status, "reported")),
      );
      const potentialRevenue = openDeals.reduce((total, deal) => total + deal.totalCents, 0);
      const pendingHandoffs = countOf(
        db.select({ n: sql<number>`count(*)` }).from(handoffs).where(eq(handoffs.status, "pending")),
      );
      const pendingTasks = countOf(
        db.select({ n: sql<number>`count(*)` }).from(tasks).where(eq(tasks.status, "pending")),
      );
      const closed = wonDeals + lostDeals;
      const conversionRate = closed > 0 ? Math.round((wonDeals / closed) * 1000) / 10 : null;

      const recentActivity = db
        .select({
          id: auditLog.id,
          actor: auditLog.actor,
          action: auditLog.action,
          entityType: auditLog.entityType,
          entityId: auditLog.entityId,
          createdAt: auditLog.createdAt,
        })
        .from(auditLog)
        .orderBy(desc(auditLog.createdAt))
        .limit(15)
        .all();

      return {
        totalLeads,
        activeCampaigns,
        sitesCreated,
        sitesPublished,
        contactsMade,
        responsesReceived,
        conversationsEstablished,
        negotiationsInProgress: openDeals.length,
        reportedPayments,
        salesConfirmed: wonDeals,
        revenueConfirmedCents: confirmedRevenue,
        potentialRevenueCents: potentialRevenue,
        conversionRate,
        pendingHandoffs,
        pendingTasks,
        recentActivity,
      };
    },
  };
}

export type OverviewService = ReturnType<typeof createOverviewService>;
