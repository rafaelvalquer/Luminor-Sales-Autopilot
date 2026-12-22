import { systemClock, type Clock } from "../core/clock.js";
import type { Db } from "../db/client.js";
import type { PaymentGateway } from "../integrations/payments/gateway.js";
import { NotConfiguredPaymentGateway } from "../integrations/payments/not-configured-gateway.js";
import { createCampaignService } from "./campaigns.js";
import { createContext } from "./context.js";
import { createConversationService } from "./conversations.js";
import { createDealService } from "./deals.js";
import { createLeadService } from "./leads.js";
import { createPaymentService } from "./payments.js";
import { createSettingsService } from "./settings.js";
import { createTaskService } from "./tasks.js";

export interface CreateServicesOptions {
  db: Db;
  clock?: Clock;
  paymentGateway?: PaymentGateway;
  automationPausedByDefault?: boolean;
}

/** Container único de serviços usado por MCP, API e workers. */
export function createServices(options: CreateServicesOptions) {
  const ctx = createContext(options.db, options.clock ?? systemClock);
  const tasks = createTaskService(ctx);
  return {
    ctx,
    tasks,
    campaigns: createCampaignService(ctx),
    leads: createLeadService(ctx),
    conversations: createConversationService(ctx, { tasks }),
    deals: createDealService(ctx),
    payments: createPaymentService(ctx, {
      gateway: options.paymentGateway ?? new NotConfiguredPaymentGateway(),
      tasks,
    }),
    settings: createSettingsService(ctx, { automationPaused: options.automationPausedByDefault ?? false }),
  };
}

export type Services = ReturnType<typeof createServices>;
