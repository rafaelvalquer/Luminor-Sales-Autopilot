import { systemClock, type Clock } from "../core/clock.js";
import type { Db } from "../db/client.js";
import { createCampaignService } from "./campaigns.js";
import { createContext } from "./context.js";
import { createConversationService } from "./conversations.js";
import { createDealService } from "./deals.js";
import { createDomainService } from "./domains.js";
import { createHandoffService } from "./handoffs.js";
import { createLeadService } from "./leads.js";
import { createPaymentService } from "./payments.js";
import { createProspectingService } from "./prospecting.js";
import { createSettingsService, type PixKeyType } from "./settings.js";
import { createTaskService } from "./tasks.js";
import { createOverpassProspectingSource } from "../integrations/prospecting/overpass-source.js";
import { createWebsiteAnalyzer } from "../integrations/prospecting/website-analyzer.js";
import type { ProspectingSource } from "../integrations/prospecting/source.js";

export interface CreateServicesOptions {
  db: Db;
  clock?: Clock;
  automationPausedByDefault?: boolean;
  pixKeyType?: PixKeyType;
  pixKey?: string;
  prospectingSources?: ProspectingSource[];
  websiteFetch?: typeof fetch;
}

/**
 * Container único de serviços usado por MCP, API e workers.
 * `payments.admin*` são ações administrativas: NUNCA registrar no MCP.
 */
export function createServices(options: CreateServicesOptions) {
  const ctx = createContext(options.db, options.clock ?? systemClock);
  const tasks = createTaskService(ctx);
  const conversations = createConversationService(ctx, { tasks });
  const settings = createSettingsService(ctx, {
    automationPaused: options.automationPausedByDefault ?? false,
    pixKeyType: options.pixKeyType ?? "PHONE",
    ...(options.pixKey ? { pixKey: options.pixKey } : {}),
  });
  const handoffs = createHandoffService(ctx, { conversations });
  const leads = createLeadService(ctx, { conversations });
  const prospecting = createProspectingService(ctx, {
    leads,
    sources: options.prospectingSources ?? [createOverpassProspectingSource()],
    analyzer: createWebsiteAnalyzer(options.websiteFetch ? { fetchImpl: options.websiteFetch } : {}),
  });
  return {
    ctx,
    tasks,
    campaigns: createCampaignService(ctx),
    leads,
    conversations,
    deals: createDealService(ctx),
    handoffs,
    payments: createPaymentService(ctx, { tasks, handoffs, settings }),
    domains: createDomainService(ctx),
    prospecting,
    settings,
  };
}

export type Services = ReturnType<typeof createServices>;
