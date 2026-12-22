import { and, desc, eq, type SQL } from "drizzle-orm";
import { ConflictError, NotFoundError, ValidationError } from "../core/errors.js";
import { ID_PREFIX, newId } from "../core/ids.js";
import { PRODUCT } from "../domain/business-rules.js";
import { domains, leads, renewals } from "../db/schema.js";
import { recordAudit, recordEvent } from "./audit.js";
import type { ServiceContext } from "./context.js";

export type DomainRow = typeof domains.$inferSelect;
export type RenewalRow = typeof renewals.$inferSelect;

function normalizeFqdn(raw: string): string {
  const value = raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/\.$/, "");
  if (!/^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(value)) {
    throw new ValidationError(`Domínio inválido: "${raw}"`);
  }
  return value;
}

export function createDomainService(ctx: ServiceContext) {
  function get(domainId: string): DomainRow {
    const row = ctx.db.select().from(domains).where(eq(domains.id, domainId)).get();
    if (!row) throw new NotFoundError("domínio", domainId);
    return row;
  }

  return {
    get,

    register(input: {
      leadId: string;
      fqdn: string;
      registrar?: string;
      expiresAt?: number;
      notes?: string;
      actor?: string;
    }): DomainRow {
      const lead = ctx.db.select().from(leads).where(eq(leads.id, input.leadId)).get();
      if (!lead) throw new NotFoundError("lead", input.leadId);
      const fqdn = normalizeFqdn(input.fqdn);
      const existing = ctx.db.select().from(domains).where(eq(domains.fqdn, fqdn)).get();
      if (existing) throw new ConflictError(`Domínio já registrado: ${fqdn}`, { domainId: existing.id });

      const now = ctx.clock();
      const id = newId(ID_PREFIX.domain);
      ctx.db
        .insert(domains)
        .values({
          id,
          leadId: input.leadId,
          fqdn,
          registrar: input.registrar ?? "manual",
          status: "registered",
          netlifyLinked: false,
          httpsValid: false,
          registeredAt: now,
          expiresAt: input.expiresAt ?? null,
          autoRenew: false,
          dnsJson: "{}",
          notes: input.notes ?? null,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      recordAudit(ctx, {
        actor: input.actor ?? "human",
        action: "domain.registered",
        entityType: "domain",
        entityId: id,
        detail: { fqdn, leadId: input.leadId, registrar: input.registrar ?? "manual" },
      });
      recordEvent(ctx, { type: "domain.registered", entityType: "domain", entityId: id, payload: { fqdn } });
      return get(id);
    },

    list(filter: { leadId?: string; status?: string; limit?: number } = {}): DomainRow[] {
      const conditions: SQL[] = [];
      if (filter.leadId) conditions.push(eq(domains.leadId, filter.leadId));
      if (filter.status) conditions.push(eq(domains.status, filter.status));
      const limit = Math.min(Math.max(filter.limit ?? 50, 1), 200);
      const query = ctx.db.select().from(domains);
      const withWhere = conditions.length > 0 ? query.where(and(...conditions)) : query;
      return withWhere.orderBy(desc(domains.createdAt)).limit(limit).all();
    },

    setHttpsValid(domainId: string, valid: boolean, actor = "human"): DomainRow {
      const domain = get(domainId);
      const status = valid && domain.netlifyLinked ? "active" : domain.status;
      ctx.db
        .update(domains)
        .set({ httpsValid: valid, status, updatedAt: ctx.clock() })
        .where(eq(domains.id, domainId))
        .run();
      recordAudit(ctx, { actor, action: "domain.https_validation", entityType: "domain", entityId: domainId, detail: { valid } });
      return get(domainId);
    },

    linkNetlify(domainId: string, linked: boolean, actor = "human"): DomainRow {
      const domain = get(domainId);
      const status = linked && domain.httpsValid ? "active" : domain.status;
      ctx.db
        .update(domains)
        .set({ netlifyLinked: linked, status, updatedAt: ctx.clock() })
        .where(eq(domains.id, domainId))
        .run();
      recordAudit(ctx, { actor, action: "domain.netlify_link", entityType: "domain", entityId: domainId, detail: { linked } });
      return get(domainId);
    },

    /** Programa a renovação anual de R$ 99,00 (pagamento via PIX/manual). */
    scheduleRenewal(input: { domainId: string; dueAt: number; actor?: string }): RenewalRow {
      get(input.domainId);
      if (!Number.isSafeInteger(input.dueAt) || input.dueAt <= 0) {
        throw new ValidationError("dueAt deve ser timestamp em milissegundos.");
      }
      const now = ctx.clock();
      const id = newId(ID_PREFIX.renewal);
      ctx.db
        .insert(renewals)
        .values({
          id,
          domainId: input.domainId,
          amountCents: PRODUCT.renewalCents,
          status: "scheduled",
          dueAt: input.dueAt,
          paymentId: null,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      recordAudit(ctx, {
        actor: input.actor ?? "human",
        action: "renewal.scheduled",
        entityType: "renewal",
        entityId: id,
        detail: { domainId: input.domainId, dueAt: input.dueAt, amountCents: PRODUCT.renewalCents },
      });
      return ctx.db.select().from(renewals).where(eq(renewals.id, id)).get()!;
    },

    listRenewals(filter: { status?: string; dueBefore?: number; limit?: number } = {}): RenewalRow[] {
      const conditions: SQL[] = [];
      if (filter.status) conditions.push(eq(renewals.status, filter.status));
      if (filter.dueBefore) conditions.push(eq(renewals.status, "scheduled"));
      const limit = Math.min(Math.max(filter.limit ?? 50, 1), 200);
      const query = ctx.db.select().from(renewals);
      const withWhere = conditions.length > 0 ? query.where(and(...conditions)) : query;
      return withWhere.orderBy(renewals.dueAt).limit(limit).all();
    },
  };
}

export type DomainService = ReturnType<typeof createDomainService>;
