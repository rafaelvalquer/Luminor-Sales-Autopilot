import { systemClock, type Clock } from "../core/clock.js";
import { resolve } from "node:path";
import type { Db } from "../db/client.js";
import { createBrandIntelligenceService } from "./brand-intelligence.js";
import { createCampaignService } from "./campaigns.js";
import { createCampaignRunnerService } from "./campaign-runner.js";
import { createContext } from "./context.js";
import { createConversationService } from "./conversations.js";
import { createDealService } from "./deals.js";
import { createDomainService } from "./domains.js";
import { createHandoffService } from "./handoffs.js";
import { createLeadService } from "./leads.js";
import { createPaymentService } from "./payments.js";
import { createProspectingService } from "./prospecting.js";
import { createSettingsService, type PixKeyType } from "./settings.js";
import { createSiteFactoryService, type BuildCommandRunner, type SiteFactoryConfig } from "./site-factory.js";
import { createTaskService } from "./tasks.js";
import { createWhatsAppVerificationService } from "./whatsapp-verification.js";
import { createNetlifyHostingService } from "./netlify-hosting.js";
import { createOverviewService } from "./overview.js";
import { createOutreachPolicyService } from "./outreach-policy.js";
import { createOverpassProspectingSource } from "../integrations/prospecting/overpass-source.js";
import { createWebsiteAnalyzer } from "../integrations/prospecting/website-analyzer.js";
import { createWebsiteContactEnricher } from "../integrations/prospecting/contact-extractor.js";
import type { ProspectingSource } from "../integrations/prospecting/source.js";
import { createNetlifyClient } from "../integrations/netlify/client.js";
import type { HostingProvider } from "../integrations/netlify/hosting.js";

export interface CreateServicesOptions {
  db: Db;
  clock?: Clock;
  automationPausedByDefault?: boolean;
  outreachAutonomyEnabledByDefault?: boolean;
  pixKeyType?: PixKeyType;
  pixKey?: string;
  prospectingSources?: ProspectingSource[];
  websiteFetch?: typeof fetch;
  siteFactory?: { config?: Partial<SiteFactoryConfig>; runner?: BuildCommandRunner };
  netlify?: { hosting?: HostingProvider; token?: string; fetchImpl?: typeof fetch };
}

/**
 * Container único de serviços usado por MCP, API e workers.
 * `payments.admin*` são ações administrativas: NUNCA registrar no MCP.
 */
export function createServices(options: CreateServicesOptions) {
  const ctx = createContext(options.db, options.clock ?? systemClock);
  const tasks = createTaskService(ctx);
  const settings = createSettingsService(ctx, {
    automationPaused: options.automationPausedByDefault ?? false,
    outreachAutonomyEnabled: options.outreachAutonomyEnabledByDefault ?? false,
    pixKeyType: options.pixKeyType ?? "PHONE",
    ...(options.pixKey ? { pixKey: options.pixKey } : {}),
  });
  const outreachPolicy = createOutreachPolicyService(ctx, { settings });
  const conversations = createConversationService(ctx, { tasks, settings, policy: outreachPolicy });
  const handoffs = createHandoffService(ctx, { conversations });
  const leads = createLeadService(ctx, { conversations });
  const brand = createBrandIntelligenceService(ctx);
  const deals = createDealService(ctx);
  const domains = createDomainService(ctx);
  const prospecting = createProspectingService(ctx, {
    leads,
    sources: options.prospectingSources ?? [createOverpassProspectingSource()],
    analyzer: createWebsiteAnalyzer(options.websiteFetch ? { fetchImpl: options.websiteFetch } : {}),
    enricher: createWebsiteContactEnricher(options.websiteFetch ? { fetchImpl: options.websiteFetch } : {}),
  });
  const campaigns = createCampaignService(ctx);
  const campaignRunner = createCampaignRunnerService(ctx, { campaigns, prospecting, leads, conversations });
  const siteFactoryConfig: SiteFactoryConfig = {
    factoryDir: resolve("site-factory"),
    workDir: resolve("data/site-work"),
    outputDir: resolve("sites-out"),
    assetRoots: [resolve("data/media"), resolve("assets")],
    ...options.siteFactory?.config,
  };
  const siteFactory = createSiteFactoryService(ctx, {
    brand,
    config: siteFactoryConfig,
    assertCanCreate: (leadId) => campaignRunner.assertSiteCreationAllowed(leadId),
    ...(options.siteFactory?.runner ? { runner: options.siteFactory.runner } : {}),
  });
  const hosting =
    options.netlify?.hosting ??
    createNetlifyClient({
      ...(options.netlify?.token ? { token: options.netlify.token } : {}),
      ...(options.netlify?.fetchImpl ? { fetchImpl: options.netlify.fetchImpl } : {}),
    });
  const netlify = createNetlifyHostingService(ctx, { hosting, siteFactory, deals, domains });

  return {
    ctx,
    tasks,
    campaigns,
    campaignRunner,
    leads,
    conversations,
    deals,
    handoffs,
    payments: createPaymentService(ctx, { tasks, handoffs, settings }),
    domains,
    prospecting,
    brand,
    siteFactory,
    netlify,
    whatsappVerification: createWhatsAppVerificationService(ctx, { tasks }),
    outreachPolicy,
    overview: createOverviewService(ctx),
    settings,
  };
}

export type Services = ReturnType<typeof createServices>;
