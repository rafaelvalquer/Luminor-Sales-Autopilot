import { ValidationError } from "../core/errors.js";
import { serializeError } from "../core/errors.js";
import { scoreLead, type LeadScoreResult, type LeadSignals } from "../domain/lead-score.js";
import type { ProspectCompany, ProspectingSource } from "../integrations/prospecting/source.js";
import type { WebsiteAnalysis, WebsiteAnalyzer } from "../integrations/prospecting/website-analyzer.js";
import type { WebsiteContactEnricher } from "../integrations/prospecting/contact-extractor.js";
import { recordAudit } from "./audit.js";
import type { ServiceContext } from "./context.js";
import type { LeadService } from "./leads.js";

export interface ProspectCandidate {
  source: string;
  sourceId: string;
  companyName: string;
  phone: string | null;
  email: string | null;
  websiteUrl: string | null;
  instagramUrl: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  segment: string | null;
  sourceUrl: string | null;
  evidence: Record<string, unknown>;
  digitalPresence: WebsiteAnalysis | null;
  signals: LeadSignals;
  score: LeadScoreResult;
  duplicateOf: { leadId: string; companyName: string; status: string } | null;
}

export interface ProspectSearchInput {
  city: string;
  state?: string;
  segment: string;
  limit?: number;
  source?: string;
}

export interface ProspectCandidateInput {
  companyName: string;
  source: string;
  sourceId: string;
  phone?: string | null;
  email?: string | null;
  websiteUrl?: string | null;
  instagramUrl?: string | null;
  city?: string | null;
  state?: string | null;
  segment?: string | null;
  sourceUrl?: string | null;
  evidence?: Record<string, unknown>;
  signals?: Partial<LeadSignals>;
  digitalPresence?: WebsiteAnalysis | null;
}

export interface ProspectRegisterInput {
  candidates: ProspectCandidateInput[];
  campaignId?: string;
  contactAuthorized?: boolean;
  consentSource?: string;
}

export interface ProspectRegisterResult {
  companyName: string;
  status: "created" | "merged" | "error";
  leadId?: string;
  leadScore?: number;
  error?: string;
}

function buildSignals(company: ProspectCompany, analysis: WebsiteAnalysis | null): LeadSignals {
  return {
    hasWebsite: Boolean(company.websiteUrl),
    ...(analysis ? { websiteOutdated: analysis.outdatedSignals.length > 0 || !analysis.reachable } : {}),
    hasPhone: Boolean(company.phone),
    hasWhatsApp: false, // nunca inferir WhatsApp sem evidência
    whatsappValidated: false,
    whatsappInvalid: false,
    hasInstagram: Boolean(company.instagramUrl),
    hasGoogleBusiness: company.source === "google_places",
    segmentFit: "high",
    cityFit: true,
    reviewCount: 0,
    contactAuthorized: false,
  };
}

export function createProspectingService(
  ctx: ServiceContext,
  deps: { leads: LeadService; sources: ProspectingSource[]; analyzer: WebsiteAnalyzer; enricher?: WebsiteContactEnricher },
) {
  function resolveSource(id?: string): ProspectingSource {
    if (!id || id === "auto") {
      const first = deps.sources[0];
      if (!first) throw new ValidationError("Nenhuma fonte de prospecção configurada.");
      return first;
    }
    const found = deps.sources.find((source) => source.id === id);
    if (!found) {
      throw new ValidationError(`Fonte desconhecida: ${id}`, { available: deps.sources.map((source) => source.id) });
    }
    return found;
  }

  return {
    listSources() {
      return deps.sources.map((source) => ({ id: source.id, label: source.label, requiresNetwork: source.requiresNetwork }));
    },

    /**
     * Pesquisa empresas, analisa presença digital, calcula score e sinaliza duplicidades.
     * Não grava nada: o Codex revisa e decide o que registrar.
     */
    async search(input: ProspectSearchInput) {
      const source = resolveSource(input.source);
      const limit = Math.min(Math.max(input.limit ?? 10, 1), 50);
      const companies = await source.search({
        city: input.city,
        ...(input.state ? { state: input.state } : {}),
        segment: input.segment,
        limit,
      });

      const candidates: ProspectCandidate[] = [];
      for (const company of companies) {
        const analysis = company.websiteUrl
          ? await deps.analyzer.analyze(company.websiteUrl).catch(() => null)
          : null;
        // Fonte complementar: site institucional da própria empresa.
        const contact =
          company.websiteUrl && !company.phone && deps.enricher
            ? await deps.enricher.enrich(company.websiteUrl).catch(() => null)
            : null;
        const phone = company.phone ?? contact?.phone ?? null;
        const email = company.email ?? contact?.emails[0] ?? null;
        const effective: ProspectCompany = {
          ...company,
          ...(phone ? { phone } : {}),
          ...(email ? { email } : {}),
          evidence: {
            ...company.evidence,
            ...(contact && contact.evidence.length > 0
              ? { contactEnrichment: { finalUrl: contact.finalUrl, evidence: contact.evidence } }
              : {}),
          },
        };
        const signals = buildSignals(effective, analysis);
        const score = scoreLead(signals);
        const duplicate = deps.leads.findDuplicate({
          phone: effective.phone,
          websiteUrl: effective.websiteUrl,
          companyName: effective.companyName,
          city: effective.city,
        });
        candidates.push({
          source: effective.source,
          sourceId: effective.sourceId,
          companyName: effective.companyName,
          phone: effective.phone ?? null,
          email: effective.email ?? null,
          websiteUrl: effective.websiteUrl ?? null,
          instagramUrl: effective.instagramUrl ?? null,
          address: effective.address ?? null,
          city: effective.city ?? null,
          state: effective.state ?? null,
          segment: effective.segment ?? input.segment,
          sourceUrl: effective.sourceUrl ?? null,
          evidence: effective.evidence,
          digitalPresence: analysis,
          signals,
          score,
          duplicateOf: duplicate
            ? { leadId: duplicate.id, companyName: duplicate.companyName, status: duplicate.status }
            : null,
        });
      }

      recordAudit(ctx, {
        actor: "codex",
        action: "prospect.search",
        detail: {
          source: source.id,
          city: input.city,
          segment: input.segment,
          found: candidates.length,
          duplicates: candidates.filter((candidate) => candidate.duplicateOf).length,
        },
      });

      return {
        source: source.id,
        city: input.city,
        segment: input.segment,
        candidates,
        duplicates: candidates.filter((candidate) => candidate.duplicateOf).length,
      };
    },

    /** Registra no CRM as oportunidades selecionadas (máx. 30), com deduplicação. */
    register(input: ProspectRegisterInput) {
      if (input.candidates.length === 0) throw new ValidationError("Nenhum candidato informado.");
      if (input.candidates.length > 30) throw new ValidationError("Máximo de 30 candidatos por chamada.");
      const results: ProspectRegisterResult[] = [];

      for (const candidate of input.candidates) {
        try {
          const duplicate = deps.leads.findDuplicate({
            phone: candidate.phone,
            websiteUrl: candidate.websiteUrl,
            companyName: candidate.companyName,
            city: candidate.city,
          });
          // Classificação comercial automática baseada na pesquisa verificada.
          // Nunca reclassifica contatos pessoais já protegidos.
          const autoClassification =
            !duplicate || duplicate.classification === "unclassified"
              ? {
                  classification: "business" as const,
                  reason: "Pesquisa comercial em fonte autorizada",
                  source: candidate.source,
                  at: ctx.clock(),
                }
              : null;
          const lead = deps.leads.upsert({
            ...(input.campaignId ? { campaignId: input.campaignId } : {}),
            companyName: candidate.companyName,
            ...(autoClassification ? { classification: autoClassification.classification } : {}),
            ...(candidate.phone ? { phone: candidate.phone, whatsappId: candidate.phone } : {}),
            ...(candidate.email ? { email: candidate.email } : {}),
            ...(candidate.city ? { city: candidate.city } : {}),
            ...(candidate.state ? { state: candidate.state } : {}),
            ...(candidate.segment ? { segment: candidate.segment } : {}),
            ...(candidate.websiteUrl ? { websiteUrl: candidate.websiteUrl } : {}),
            ...(candidate.instagramUrl ? { instagramUrl: candidate.instagramUrl } : {}),
            source: candidate.source,
            ...(candidate.sourceUrl ? { sourceUrl: candidate.sourceUrl } : {}),
            evidence: {
              ...(candidate.evidence ?? {}),
              prospectSourceId: candidate.sourceId,
              ...(candidate.digitalPresence ? { digitalPresence: candidate.digitalPresence } : {}),
              ...(autoClassification ? { autoClassification } : {}),
            },
            notes: `Prospecção ${candidate.source} (${candidate.sourceId}).`,
            contactAuthorized: input.contactAuthorized ?? false,
            ...(input.consentSource ? { consentSource: input.consentSource } : {}),
            ...(candidate.signals ? { signals: candidate.signals } : {}),
          });
          results.push({
            companyName: candidate.companyName,
            status: duplicate ? "merged" : "created",
            leadId: lead.id,
            leadScore: lead.leadScore,
          });
        } catch (error) {
          results.push({
            companyName: candidate.companyName,
            status: "error",
            error: serializeError(error).message,
          });
        }
      }

      recordAudit(ctx, {
        actor: "codex",
        action: "prospect.register",
        detail: {
          total: results.length,
          created: results.filter((result) => result.status === "created").length,
          merged: results.filter((result) => result.status === "merged").length,
          errors: results.filter((result) => result.status === "error").length,
        },
      });
      return { results };
    },

    analyzeWebsite(url: string): Promise<WebsiteAnalysis> {
      return deps.analyzer.analyze(url);
    },
  };
}

export type ProspectingService = ReturnType<typeof createProspectingService>;
