import { eq } from "drizzle-orm";
import { BusinessRuleError } from "../core/errors.js";
import { canPublishDefinitively, isPaymentModality } from "../domain/business-rules.js";
import { domains } from "../db/schema.js";
import type { DeployResult, HostedSite, HostingProvider, SslStatus } from "../integrations/netlify/hosting.js";
import { recordAudit, recordEvent } from "./audit.js";
import type { ServiceContext } from "./context.js";
import type { DealService } from "./deals.js";
import type { DomainService } from "./domains.js";
import type { SiteEnvironment } from "./site-factory.js";
import type { SiteFactoryService, SiteRow } from "./site-factory.js";

export interface NetlifyHostingOptions {
  hosting: HostingProvider;
  siteFactory: SiteFactoryService;
  deals: DealService;
  domains: DomainService;
}

function slugify(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 40);
}

/**
 * Orquestra publicação no Netlify com idempotência local e gating comercial.
 * Demonstrações são noindex; produção exige quitação confirmada + domínio + HTTPS.
 */
export function createNetlifyHostingService(ctx: ServiceContext, deps: NetlifyHostingOptions) {
  function domainForLead(leadId: string) {
    return ctx.db.select().from(domains).where(eq(domains.leadId, leadId)).get();
  }

  async function ensureSite(siteId: string): Promise<{ site: SiteRow; hosted: HostedSite }> {
    const site = deps.siteFactory.get(siteId);
    if (site.netlifySiteId) {
      return { site, hosted: await deps.hosting.getSite(site.netlifySiteId) };
    }
    const hosted = await deps.hosting.createSite({
      name: `luminor-${slugify(site.name) || "site"}-${site.id.slice(-6)}`,
    });
    const updated = deps.siteFactory.updateDeployment(siteId, {
      netlifySiteId: hosted.siteId,
      deployStatus: "site_created",
      previewUrl: hosted.url,
    });
    recordAudit(ctx, {
      actor: "codex",
      action: "netlify.site_created",
      entityType: "site",
      entityId: siteId,
      detail: { netlifySiteId: hosted.siteId, url: hosted.url },
    });
    return { site: updated, hosted };
  }

  /**
   * Publicação só usa o artefato do ambiente correto: um build demo nunca vira produção.
   */
  function requireBuiltEnvironment(siteId: string, environment: SiteEnvironment) {
    const build = deps.siteFactory.getLatestBuild(siteId, environment);
    if (!build || build.status !== "built" || !build.outputPath) {
      throw new BusinessRuleError(
        `Nenhum build ${environment} aprovado para publicação. Gere o site nesse ambiente antes.`,
        { siteId, environment, buildStatus: build?.status ?? "none" },
      );
    }
    return build;
  }

  return {
    async listSites(): Promise<HostedSite[]> {
      return deps.hosting.listSites();
    },

    /** Custos/consumo detalhados não são expostos pela API pública do Netlify. */
    usage() {
      return {
        available: false,
        message:
          "A API pública do Netlify não expõe custos/consumo detalhados. Consulte o dashboard do Netlify para faturamento e uso.",
      };
    },

    ensureSite,

    async publishDemo(siteId: string) {
      const build = requireBuiltEnvironment(siteId, "demo");
      const { hosted } = await ensureSite(siteId);
      const deploy = await deps.hosting.deployDirectory({
        siteId: hosted.siteId,
        directory: build.outputPath!,
        title: `Demonstração v${build.version}`,
        draft: false,
      });
      const updated = deps.siteFactory.updateDeployment(siteId, {
        deployStatus: "demo_published",
        // A URL do site é estável; a URL por deploy pode ter rótulo DNS inválido quando longa.
        previewUrl: hosted.url,
      });
      recordAudit(ctx, {
        actor: "codex",
        action: "netlify.demo_published",
        entityType: "site",
        entityId: siteId,
        detail: { buildId: build.id, deployId: deploy.deployId, deployUrl: deploy.deployUrl, state: deploy.state },
      });
      recordEvent(ctx, { type: "site.demo_published", entityType: "site", entityId: siteId, payload: { deployUrl: deploy.deployUrl } });
      return { site: updated, hosted, deploy, build };
    },

    /** Publica a versão STAGING para aprovação do cliente, sem indexação. */
    async publishStaging(siteId: string) {
      const build = requireBuiltEnvironment(siteId, "staging");
      const { hosted } = await ensureSite(siteId);
      const deploy = await deps.hosting.deployDirectory({
        siteId: hosted.siteId,
        directory: build.outputPath!,
        title: `Aprovação v${build.version}`,
        draft: false,
      });
      const updated = deps.siteFactory.updateDeployment(siteId, {
        deployStatus: "staging_published",
        stagingUrl: hosted.url,
      });
      recordAudit(ctx, {
        actor: "codex",
        action: "netlify.staging_published",
        entityType: "site",
        entityId: siteId,
        detail: { buildId: build.id, deployId: deploy.deployId },
      });
      return { site: updated, hosted, deploy, build };
    },

    async publishProduction(input: { siteId: string; dealId?: string }) {
      const site = deps.siteFactory.get(input.siteId);
      const build = requireBuiltEnvironment(site.id, "production");

      const dealId = input.dealId ?? site.dealId;
      if (!dealId) {
        throw new BusinessRuleError("Vincule um negócio ao site antes da publicação definitiva.");
      }
      const deal = deps.deals.get(dealId);
      const paid = deps.deals.confirmedPaidCents(deal.id);
      const domain = domainForLead(site.leadId);
      const decision = canPublishDefinitively({
        modality: deal.modality && isPaymentModality(deal.modality) ? deal.modality : null,
        paidCents: paid,
        clientApproved: Boolean(deal.clientApprovedAt),
        requireDomain: true,
        domainConfigured: domain?.status === "active",
        httpsValid: Boolean(domain?.httpsValid),
      });
      if (!decision.allowed) {
        throw new BusinessRuleError("Publicação definitiva bloqueada.", { reasons: decision.reasons });
      }
      if (!domain) throw new BusinessRuleError("Domínio não registrado para o lead.");

      const { hosted } = await ensureSite(site.id);
      if (hosted.customDomain !== domain.fqdn) {
        await deps.hosting.setCustomDomain(hosted.siteId, domain.fqdn);
      }
      const deploy = await deps.hosting.deployDirectory({
        siteId: hosted.siteId,
        directory: build.outputPath!,
        title: `Produção v${build.version}`,
        draft: false,
      });
      const updated = deps.siteFactory.updateDeployment(site.id, {
        deployStatus: "production_published",
        productionUrl: `https://${domain.fqdn}`,
        indexable: true,
      });
      recordAudit(ctx, {
        actor: "codex",
        action: "netlify.production_published",
        entityType: "site",
        entityId: site.id,
        detail: { dealId: deal.id, buildId: build.id, deployId: deploy.deployId, domain: domain.fqdn },
      });
      recordEvent(ctx, { type: "site.production_published", entityType: "site", entityId: site.id, payload: { deployUrl: deploy.deployUrl } });
      return { site: updated, hosted, deploy, build };
    },

    async status(siteId: string) {
      const site = deps.siteFactory.get(siteId);
      if (!site.netlifySiteId) return { site, hosted: null, ssl: null };
      const hosted = await deps.hosting.getSite(site.netlifySiteId);
      const ssl: SslStatus | null = await deps.hosting.getSsl(site.netlifySiteId).catch(() => null);
      return { site, hosted, ssl };
    },

    async rollback(siteId: string, deployId: string): Promise<DeployResult> {
      const site = deps.siteFactory.get(siteId);
      if (!site.netlifySiteId) throw new BusinessRuleError("Site ainda não possui projeto no Netlify.");
      const deploy = await deps.hosting.rollback(site.netlifySiteId, deployId);
      deps.siteFactory.updateDeployment(siteId, { deployStatus: "rolled_back" });
      recordAudit(ctx, {
        actor: "codex",
        action: "netlify.rollback",
        entityType: "site",
        entityId: siteId,
        detail: { deployId, restoredDeployId: deploy.deployId },
      });
      return deploy;
    },

    async setDomain(siteId: string, fqdn: string) {
      const site = deps.siteFactory.get(siteId);
      const domain = domainForLead(site.leadId);
      if (!domain || domain.fqdn !== fqdn) {
        throw new BusinessRuleError("Registre o domínio no CRM (admin) antes de configurá-lo no Netlify.", {
          fqdn,
          registered: domain?.fqdn ?? null,
        });
      }
      const { hosted } = await ensureSite(siteId);
      const updated = await deps.hosting.setCustomDomain(hosted.siteId, fqdn);
      deps.domains.linkNetlify(domain.id, true, "codex");
      recordAudit(ctx, {
        actor: "codex",
        action: "netlify.custom_domain_set",
        entityType: "site",
        entityId: siteId,
        detail: { fqdn, netlifySiteId: hosted.siteId },
      });
      return updated;
    },

    async validateHttps(siteId: string) {
      const site = deps.siteFactory.get(siteId);
      if (!site.netlifySiteId) throw new BusinessRuleError("Site ainda não possui projeto no Netlify.");
      const domain = domainForLead(site.leadId);
      if (!domain) throw new BusinessRuleError("Domínio não registrado para o lead.");
      const ssl = await deps.hosting.getSsl(site.netlifySiteId);
      if (ssl.valid) {
        deps.domains.setHttpsValid(domain.id, true, "codex");
        deps.siteFactory.updateDeployment(siteId, { productionUrl: `https://${domain.fqdn}` });
      }
      recordAudit(ctx, {
        actor: "codex",
        action: "netlify.https_checked",
        entityType: "site",
        entityId: siteId,
        detail: { valid: ssl.valid, state: ssl.state },
      });
      return ssl;
    },
  };
}

export type NetlifyHostingService = ReturnType<typeof createNetlifyHostingService>;
