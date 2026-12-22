import { createServices, type Services } from "../../src/services/app.js";
import type { DatabaseHandle } from "../../src/db/client.js";
import type { Clock } from "../../src/core/clock.js";
import type { ProspectingSource } from "../../src/integrations/prospecting/source.js";
import type { HostingProvider } from "../../src/integrations/netlify/hosting.js";
import type { BuildCommandRunner, SiteFactoryConfig } from "../../src/services/site-factory.js";
import { createTestDatabase } from "./test-db.js";

export interface TestServices {
  services: Services;
  handle: DatabaseHandle;
  close(): void;
}

export interface TestServicesOptions {
  pixKey?: string;
  clock?: Clock;
  prospectingSources?: ProspectingSource[];
  websiteFetch?: typeof fetch;
  siteFactory?: { config?: Partial<SiteFactoryConfig>; runner?: BuildCommandRunner };
  netlify?: { hosting?: HostingProvider; token?: string; fetchImpl?: typeof fetch };
}

export function createTestServices(overrides: TestServicesOptions = {}): TestServices {
  const handle = createTestDatabase();
  const services = createServices({
    db: handle.db,
    ...(overrides.clock ? { clock: overrides.clock } : {}),
    pixKeyType: "PHONE",
    pixKey: overrides.pixKey ?? "+5511999999999",
    ...(overrides.prospectingSources ? { prospectingSources: overrides.prospectingSources } : {}),
    ...(overrides.websiteFetch ? { websiteFetch: overrides.websiteFetch } : {}),
    ...(overrides.siteFactory ? { siteFactory: overrides.siteFactory } : {}),
    ...(overrides.netlify ? { netlify: overrides.netlify } : {}),
  });
  return { services, handle, close: () => handle.close() };
}
