import { and, desc, eq, gte, like, or, type SQL } from "drizzle-orm";
import { BusinessRuleError, NotFoundError, ValidationError } from "../core/errors.js";
import { ID_PREFIX, newId } from "../core/ids.js";
import { normalizePhoneE164BR } from "../core/phone.js";
import {
  isLeadClassification,
  type LeadClassification,
} from "../domain/contact-classification.js";
import { scoreLead, type LeadScoreResult, type LeadSignals } from "../domain/lead-score.js";
import { assertLeadTransition, type LeadStatus } from "../domain/pipeline.js";
import { conversations, leads } from "../db/schema.js";
import { recordAudit, recordEvent } from "./audit.js";
import type { ConversationService } from "./conversations.js";
import type { ServiceContext } from "./context.js";

export type LeadRow = typeof leads.$inferSelect;

export interface UpsertLeadInput {
  campaignId?: string | null;
  companyName: string;
  contactName?: string;
  phone?: string;
  whatsappId?: string;
  email?: string;
  city?: string;
  state?: string;
  segment?: string;
  websiteUrl?: string;
  instagramUrl?: string;
  googleBusinessUrl?: string;
  source: string;
  sourceUrl?: string;
  evidence?: Record<string, unknown>;
  notes?: string;
  contactAuthorized?: boolean;
  consentSource?: string;
  /** Data original da autorização (importações/indicações); padrão: agora. */
  consentAt?: number;
  classification?: LeadClassification;
  signals?: Partial<LeadSignals>;
}

export interface LeadListFilter {
  status?: string;
  minScore?: number;
  campaignId?: string;
  search?: string;
  classification?: string;
  limit?: number;
  offset?: number;
}

function slugify(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

export function buildLeadDedupeKey(input: {
  whatsappId?: string | null;
  phone?: string | null;
  websiteUrl?: string | null;
  companyName: string;
  city?: string | null;
}): string {
  const phone = normalizePhoneE164BR(input.whatsappId ?? input.phone ?? null);
  if (phone) return `phone:${phone}`;
  const site = input.websiteUrl
    ?.trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/\/.*$/, "");
  if (site) return `site:${site}`;
  return `company:${slugify(input.companyName)}|${slugify(input.city ?? "")}`;
}

function parseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mergeNotes(current: string | null, incoming?: string): string | null {
  if (!incoming) return current;
  if (!current) return incoming;
  if (current.includes(incoming)) return current;
  return `${current}\n${incoming}`;
}

function deriveSignals(lead: LeadRow, overrides: Partial<LeadSignals> = {}): LeadSignals {
  const whatsappInvalid = lead.whatsappStatus === "invalid";
  return {
    hasWebsite: lead.hasWebsite,
    hasPhone: Boolean(lead.phoneE164),
    hasWhatsApp: Boolean(lead.whatsappId) && !whatsappInvalid,
    whatsappValidated: lead.whatsappStatus === "available",
    whatsappInvalid,
    hasEmail: Boolean(lead.email),
    hasInstagram: Boolean(lead.instagramUrl),
    hasGoogleBusiness: Boolean(lead.googleBusinessUrl),
    segmentFit: "unknown",
    cityFit: false,
    contactAuthorized: lead.contactAuthorized,
    ...overrides,
  };
}

export function createLeadService(
  ctx: ServiceContext,
  deps: { conversations?: ConversationService } = {},
) {
  function get(leadId: string): LeadRow {
    const row = ctx.db.select().from(leads).where(eq(leads.id, leadId)).get();
    if (!row) throw new NotFoundError("lead", leadId);
    return row;
  }

  function applyScore(leadId: string, overrides: Partial<LeadSignals> = {}): LeadScoreResult {
    const lead = get(leadId);
    const result = scoreLead(deriveSignals(lead, overrides));
    ctx.db
      .update(leads)
      .set({
        leadScore: result.score,
        scoreBreakdownJson: JSON.stringify(result.breakdown),
        updatedAt: ctx.clock(),
      })
      .where(eq(leads.id, leadId))
      .run();
    return result;
  }

  return {
    get,

    /** Busca por telefone/WhatsApp normalizado (usado na ingestão do WhatsApp). */
    findByPhone(phone: string): LeadRow | null {
      const normalized = normalizePhoneE164BR(phone);
      if (!normalized) return null;
      return (
        ctx.db
          .select()
          .from(leads)
          .where(or(eq(leads.phoneE164, normalized), eq(leads.whatsappId, normalized)))
          .get() ?? null
      );
    },

    /** Detecta duplicidade antes de registrar uma oportunidade. */
    findDuplicate(input: {
      phone?: string | null;
      websiteUrl?: string | null;
      companyName: string;
      city?: string | null;
    }): LeadRow | null {
      const phone = normalizePhoneE164BR(input.phone ?? null);
      if (phone) {
        const byPhone = ctx.db
          .select()
          .from(leads)
          .where(or(eq(leads.phoneE164, phone), eq(leads.whatsappId, phone)))
          .get();
        if (byPhone) return byPhone;
      }
      const key = buildLeadDedupeKey({
        phone,
        websiteUrl: input.websiteUrl,
        companyName: input.companyName,
        city: input.city,
      });
      const exact = ctx.db.select().from(leads).where(eq(leads.dedupeKey, key)).get();
      if (exact) return exact;
      const companyKey = buildLeadDedupeKey({
        companyName: input.companyName,
        city: input.city,
        phone: null,
        whatsappId: null,
        websiteUrl: null,
      });
      return ctx.db.select().from(leads).where(eq(leads.dedupeKey, companyKey)).get() ?? null;
    },

    upsert(input: UpsertLeadInput): LeadRow {
      if (!input.companyName?.trim()) throw new ValidationError("companyName é obrigatório");
      if (!input.source?.trim()) throw new ValidationError("source é obrigatório");
      if (input.classification !== undefined && !isLeadClassification(input.classification)) {
        throw new ValidationError(`Classificação inválida: ${String(input.classification)}`);
      }
      const now = ctx.clock();
      const phone = normalizePhoneE164BR(input.whatsappId ?? input.phone);

      return ctx.db.transaction(() => {
        let existing: LeadRow | undefined;
        if (phone) {
          existing = ctx.db
            .select()
            .from(leads)
            .where(or(eq(leads.phoneE164, phone), eq(leads.whatsappId, phone)))
            .get();
        }
        const dedupeKey = buildLeadDedupeKey({
          whatsappId: phone,
          phone,
          websiteUrl: input.websiteUrl,
          companyName: input.companyName,
          city: input.city,
        });
        if (!existing) {
          existing = ctx.db.select().from(leads).where(eq(leads.dedupeKey, dedupeKey)).get();
        }
        // Enriquecimento posterior (telefone/site descoberto depois) não pode duplicar o lead.
        if (!existing && input.websiteUrl?.trim()) {
          const siteKey = buildLeadDedupeKey({
            whatsappId: null,
            phone: null,
            websiteUrl: input.websiteUrl,
            companyName: input.companyName,
            city: input.city,
          });
          existing = ctx.db.select().from(leads).where(eq(leads.dedupeKey, siteKey)).get();
        }
        if (!existing) {
          const companyKey = buildLeadDedupeKey({
            whatsappId: null,
            phone: null,
            websiteUrl: null,
            companyName: input.companyName,
            city: input.city,
          });
          existing = ctx.db.select().from(leads).where(eq(leads.dedupeKey, companyKey)).get();
        }

        if (existing) {
          const hasWebsite = input.websiteUrl !== undefined ? input.websiteUrl.trim().length > 0 : existing.hasWebsite;
          const mergedEvidence = {
            ...parseJson<Record<string, unknown>>(existing.evidenceJson, {}),
            ...(input.evidence ?? {}),
          };
          ctx.db
            .update(leads)
            .set({
              campaignId: input.campaignId ?? existing.campaignId,
              companyName: input.companyName.trim(),
              contactName: input.contactName ?? existing.contactName,
              phoneE164: phone ?? existing.phoneE164,
              whatsappId: phone ?? existing.whatsappId,
              email: input.email ?? existing.email,
              city: input.city ?? existing.city,
              state: input.state ?? existing.state,
              segment: input.segment ?? existing.segment,
              websiteUrl: input.websiteUrl ?? existing.websiteUrl,
              hasWebsite,
              instagramUrl: input.instagramUrl ?? existing.instagramUrl,
              googleBusinessUrl: input.googleBusinessUrl ?? existing.googleBusinessUrl,
              classification: input.classification ?? existing.classification,
              evidenceJson: JSON.stringify(mergedEvidence),
              notes: mergeNotes(existing.notes, input.notes),
              updatedAt: now,
            })
            .where(eq(leads.id, existing.id))
            .run();

          if (input.contactAuthorized === true) {
            if (existing.doNotContact) {
              recordAudit(ctx, {
                actor: "codex",
                action: "lead.authorization_ignored_due_to_dnc",
                entityType: "lead",
                entityId: existing.id,
              });
            } else {
              ctx.db
                .update(leads)
                .set({
                  contactAuthorized: true,
                  consentSource: input.consentSource ?? existing.consentSource ?? "upsert",
                  consentAt: existing.consentAt ?? input.consentAt ?? now,
                  updatedAt: now,
                })
                .where(eq(leads.id, existing.id))
                .run();
            }
          }

          applyScore(existing.id, input.signals);
          recordAudit(ctx, { actor: "codex", action: "lead.merged", entityType: "lead", entityId: existing.id, detail: { dedupeKey } });
          return get(existing.id);
        }

        const id = newId(ID_PREFIX.lead);
        const hasWebsite = Boolean(input.websiteUrl?.trim());
        const prospective: LeadRow = {
          id,
          campaignId: input.campaignId ?? null,
          companyName: input.companyName.trim(),
          contactName: input.contactName ?? null,
          phoneE164: phone,
          whatsappId: phone,
          email: input.email ?? null,
          city: input.city ?? null,
          state: input.state ?? null,
          segment: input.segment ?? null,
          websiteUrl: input.websiteUrl ?? null,
          hasWebsite,
          instagramUrl: input.instagramUrl ?? null,
          googleBusinessUrl: input.googleBusinessUrl ?? null,
          source: input.source,
          sourceUrl: input.sourceUrl ?? null,
          evidenceJson: JSON.stringify(input.evidence ?? {}),
          leadScore: 0,
          scoreBreakdownJson: "[]",
          status: "new",
          contactAuthorized: input.contactAuthorized === true,
          consentSource: input.contactAuthorized === true ? (input.consentSource ?? "upsert") : null,
          consentAt: input.contactAuthorized === true ? (input.consentAt ?? now) : null,
          doNotContact: false,
          doNotContactReason: null,
          whatsappStatus: "unknown",
          whatsappCheckedAt: null,
          lastContactAt: null,
          classification: input.classification ?? "business",
          codexAccessBlocked: false,
          codexAccessBlockedReason: null,
          dedupeKey,
          notes: input.notes ?? null,
          createdAt: now,
          updatedAt: now,
        };
        const score = scoreLead(deriveSignals(prospective, input.signals));

        ctx.db
          .insert(leads)
          .values({
            ...prospective,
            leadScore: score.score,
            scoreBreakdownJson: JSON.stringify(score.breakdown),
          })
          .onConflictDoNothing()
          .run();

        const inserted = ctx.db.select().from(leads).where(eq(leads.dedupeKey, dedupeKey)).get();
        if (!inserted) throw new Error("Falha ao inserir lead");
        recordAudit(ctx, {
          actor: "codex",
          action: inserted.id === id ? "lead.created" : "lead.dedupe_race_resolved",
          entityType: "lead",
          entityId: inserted.id,
          detail: { source: input.source, dedupeKey },
        });
        recordEvent(ctx, {
          type: "lead.created",
          entityType: "lead",
          entityId: inserted.id,
          payload: { companyName: inserted.companyName, score: inserted.leadScore },
        });
        return inserted;
      });
    },

    list(filter: LeadListFilter = {}): LeadRow[] {
      const conditions: SQL[] = [];
      if (filter.status) conditions.push(eq(leads.status, filter.status));
      if (filter.minScore !== undefined) conditions.push(gte(leads.leadScore, filter.minScore));
      if (filter.campaignId) conditions.push(eq(leads.campaignId, filter.campaignId));
      if (filter.classification) conditions.push(eq(leads.classification, filter.classification));
      if (filter.search) {
        conditions.push(
          or(like(leads.companyName, `%${filter.search}%`), like(leads.phoneE164, `%${filter.search}%`)) as SQL,
        );
      }
      const limit = Math.min(Math.max(filter.limit ?? 50, 1), 200);
      const offset = Math.max(filter.offset ?? 0, 0);
      const query = ctx.db.select().from(leads);
      const withWhere = conditions.length > 0 ? query.where(and(...conditions)) : query;
      return withWhere.orderBy(desc(leads.leadScore), desc(leads.updatedAt)).limit(limit).offset(offset).all();
    },

    updateStatus(leadId: string, to: LeadStatus): LeadRow {
      const lead = get(leadId);
      if (lead.doNotContact && to !== "do_not_contact") {
        throw new BusinessRuleError("Lead está marcado como do_not_contact e não pode avançar no funil.", { leadId, to });
      }
      assertLeadTransition(lead.status as LeadStatus, to);
      ctx.db.update(leads).set({ status: to, updatedAt: ctx.clock() }).where(eq(leads.id, leadId)).run();
      recordAudit(ctx, { actor: "codex", action: "lead.status_changed", entityType: "lead", entityId: leadId, detail: { from: lead.status, to } });
      recordEvent(ctx, { type: "lead.status_changed", entityType: "lead", entityId: leadId, payload: { from: lead.status, to } });
      return get(leadId);
    },

    setContactAuthorization(leadId: string, authorized: boolean, source?: string): LeadRow {
      const lead = get(leadId);
      if (authorized && lead.doNotContact) {
        throw new BusinessRuleError(
          "Lead marcado do_not_contact. Reautorização exige intervenção manual auditada no dashboard.",
          { leadId },
        );
      }
      const now = ctx.clock();
      ctx.db
        .update(leads)
        .set({
          contactAuthorized: authorized,
          consentSource: authorized ? (source ?? lead.consentSource ?? "manual") : null,
          consentAt: authorized ? (lead.consentAt ?? now) : null,
          updatedAt: now,
        })
        .where(eq(leads.id, leadId))
        .run();
      applyScore(leadId);
      recordAudit(ctx, { actor: "codex", action: authorized ? "lead.contact_authorized" : "lead.contact_authorization_revoked", entityType: "lead", entityId: leadId, detail: { source } });
      return get(leadId);
    },

    /** Classificação administrativa: business | existing_client | unclassified | personal. */
    setClassification(
      leadId: string,
      classification: LeadClassification,
      note?: string,
      actor = "human",
    ): LeadRow {
      const lead = get(leadId);
      if (!isLeadClassification(classification)) {
        throw new ValidationError(`Classificação inválida: ${String(classification)}`);
      }
      const now = ctx.clock();
      ctx.db.update(leads).set({ classification, updatedAt: now }).where(eq(leads.id, leadId)).run();
      if (classification === "personal") {
        ctx.db
          .update(conversations)
          .set({ status: "paused", pauseReason: "personal_contact", updatedAt: now })
          .where(eq(conversations.leadId, leadId))
          .run();
        deps.conversations?.cancelPendingOutboundForLead(leadId, "personal_contact");
      }
      recordAudit(ctx, {
        actor,
        action: "lead.classification_changed",
        entityType: "lead",
        entityId: leadId,
        detail: { from: lead.classification, to: classification, note: note ?? null },
      });
      return get(leadId);
    },

    /** Bloqueio administrativo do acesso do Codex a um contato. */
    setCodexAccess(leadId: string, blocked: boolean, reason?: string, actor = "human"): LeadRow {
      get(leadId);
      const now = ctx.clock();
      ctx.db
        .update(leads)
        .set({
          codexAccessBlocked: blocked,
          codexAccessBlockedReason: blocked ? (reason ?? "Bloqueado pelo administrador") : null,
          updatedAt: now,
        })
        .where(eq(leads.id, leadId))
        .run();
      if (blocked) {
        ctx.db
          .update(conversations)
          .set({ status: "paused", pauseReason: "codex_access_blocked", updatedAt: now })
          .where(eq(conversations.leadId, leadId))
          .run();
        deps.conversations?.cancelPendingOutboundForLead(leadId, "codex_access_blocked");
      }
      recordAudit(ctx, {
        actor,
        action: blocked ? "lead.codex_access_blocked" : "lead.codex_access_unblocked",
        entityType: "lead",
        entityId: leadId,
        detail: { reason: reason ?? null },
      });
      return get(leadId);
    },

    markDoNotContact(leadId: string, reason: string): LeadRow {
      const now = ctx.clock();
      return ctx.db.transaction(() => {
        const lead = get(leadId);
        ctx.db
          .update(leads)
          .set({
            doNotContact: true,
            doNotContactReason: reason,
            contactAuthorized: false,
            status: "do_not_contact",
            updatedAt: now,
          })
          .where(eq(leads.id, leadId))
          .run();
        ctx.db
          .update(conversations)
          .set({ status: "paused", pauseReason: `do_not_contact: ${reason}`, updatedAt: now })
          .where(eq(conversations.leadId, leadId))
          .run();
        deps.conversations?.cancelPendingOutboundForLead(leadId, "do_not_contact");
        recordAudit(ctx, { actor: "codex", action: "lead.do_not_contact", entityType: "lead", entityId: leadId, detail: { reason, previousStatus: lead.status } });
        recordEvent(ctx, { type: "lead.do_not_contact", entityType: "lead", entityId: leadId, payload: { reason } });
        return get(leadId);
      });
    },

    recomputeScore(leadId: string, overrides: Partial<LeadSignals> = {}): LeadScoreResult {
      get(leadId);
      return applyScore(leadId, overrides);
    },

    getScoreBreakdown(leadId: string): LeadScoreResult {
      const lead = get(leadId);
      return {
        score: lead.leadScore,
        band: lead.leadScore >= 70 ? "hot" : lead.leadScore >= 40 ? "warm" : "cold",
        breakdown: parseJson(lead.scoreBreakdownJson, []),
      };
    },
  };
}

export type LeadService = ReturnType<typeof createLeadService>;
