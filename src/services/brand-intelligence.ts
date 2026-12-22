import { and, desc, eq, type SQL } from "drizzle-orm";
import { BusinessRuleError, NotFoundError, ValidationError } from "../core/errors.js";
import { ID_PREFIX, newId } from "../core/ids.js";
import { brandProfileSchema, validateBrandProfile, type BrandProfile } from "../domain/brand-profile.js";
import { brandProfiles, leads } from "../db/schema.js";
import { recordAudit, recordEvent } from "./audit.js";
import type { ServiceContext } from "./context.js";

export type BrandProfileRow = typeof brandProfiles.$inferSelect;

export interface BrandProfileView {
  row: BrandProfileRow;
  profile: BrandProfile;
  validation: ReturnType<typeof validateBrandProfile>;
}

export function createBrandIntelligenceService(ctx: ServiceContext) {
  function getRow(leadId: string): BrandProfileRow | null {
    return ctx.db.select().from(brandProfiles).where(eq(brandProfiles.leadId, leadId)).get() ?? null;
  }

  function requireLead(leadId: string): void {
    const lead = ctx.db.select().from(leads).where(eq(leads.id, leadId)).get();
    if (!lead) throw new NotFoundError("lead", leadId);
  }

  function view(row: BrandProfileRow): BrandProfileView {
    const profile = brandProfileSchema.parse(JSON.parse(row.profileJson));
    return { row, profile, validation: validateBrandProfile(profile) };
  }

  function upsert(leadId: string, input: unknown): BrandProfileView {
    requireLead(leadId);
    const parsed = brandProfileSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError("brand-profile inválido", parsed.error.issues);
    }
    const validation = validateBrandProfile(parsed.data);
    if (!validation.ok) {
      throw new ValidationError(`brand-profile inconsistente: ${validation.errors.join("; ")}`, validation.errors);
    }

    const now = ctx.clock();
    const existing = getRow(leadId);
    if (existing) {
      ctx.db
        .update(brandProfiles)
        .set({
          profileJson: JSON.stringify(parsed.data),
          version: existing.version + 1,
          status: "draft",
          updatedAt: now,
        })
        .where(eq(brandProfiles.id, existing.id))
        .run();
    } else {
      ctx.db
        .insert(brandProfiles)
        .values({
          id: newId(ID_PREFIX.brand),
          leadId,
          version: 1,
          status: "draft",
          profileJson: JSON.stringify(parsed.data),
          createdAt: now,
          updatedAt: now,
        })
        .run();
    }

    const row = getRow(leadId)!;
    recordAudit(ctx, {
      actor: "codex",
      action: "brand_profile.upserted",
      entityType: "brand_profile",
      entityId: row.id,
      detail: { leadId, version: row.version, warnings: validation.warnings },
    });
    recordEvent(ctx, {
      type: "brand_profile.updated",
      entityType: "brand_profile",
      entityId: row.id,
      payload: { leadId, version: row.version },
    });
    return view(row);
  }

  function get(leadId: string): BrandProfileView | null {
    const row = getRow(leadId);
    return row ? view(row) : null;
  }

  return {
    get,

    upsert,

    /** Atualiza campos de topo (merge raso); qualquer alteração volta o status para draft. */
    update(leadId: string, patch: Record<string, unknown>): BrandProfileView {
      const current = get(leadId);
      if (!current) throw new NotFoundError("perfil visual do lead", leadId);
      return upsert(leadId, { ...current.profile, ...patch });
    },

    validate(leadId: string): BrandProfileView {
      const current = get(leadId);
      if (!current) throw new NotFoundError("perfil visual do lead", leadId);
      if (!current.validation.ok) {
        throw new ValidationError("Perfil visual inválido", current.validation.errors);
      }
      const now = ctx.clock();
      ctx.db
        .update(brandProfiles)
        .set({ status: "validated", updatedAt: now })
        .where(eq(brandProfiles.id, current.row.id))
        .run();
      recordAudit(ctx, {
        actor: "codex",
        action: "brand_profile.validated",
        entityType: "brand_profile",
        entityId: current.row.id,
        detail: { leadId, warnings: current.validation.warnings },
      });
      const row = getRow(leadId)!;
      return view(row);
    },

    /** Usado pela Site Factory: exige perfil existente e validado. */
    requireValidated(leadId: string): BrandProfileView {
      const current = get(leadId);
      if (!current) {
        throw new BusinessRuleError("Lead sem perfil visual. Crie e valide o brand-profile antes de gerar o site.", { leadId });
      }
      if (current.row.status !== "validated") {
        throw new BusinessRuleError("Perfil visual ainda não validado.", { leadId, status: current.row.status });
      }
      return current;
    },

    list(filter: { status?: string; limit?: number } = {}) {
      const conditions: SQL[] = [];
      if (filter.status) conditions.push(eq(brandProfiles.status, filter.status));
      const limit = Math.min(Math.max(filter.limit ?? 50, 1), 200);
      const base = ctx.db
        .select({
          id: brandProfiles.id,
          leadId: brandProfiles.leadId,
          companyName: leads.companyName,
          version: brandProfiles.version,
          status: brandProfiles.status,
          updatedAt: brandProfiles.updatedAt,
        })
        .from(brandProfiles)
        .innerJoin(leads, eq(brandProfiles.leadId, leads.id));
      const withWhere = conditions.length > 0 ? base.where(and(...conditions)) : base;
      return withWhere.orderBy(desc(brandProfiles.updatedAt)).limit(limit).all();
    },
  };
}

export type BrandIntelligenceService = ReturnType<typeof createBrandIntelligenceService>;
