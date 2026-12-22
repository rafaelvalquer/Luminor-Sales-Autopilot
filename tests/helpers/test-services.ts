import { createServices, type Services } from "../../src/services/app.js";
import type { DatabaseHandle } from "../../src/db/client.js";
import type { ProspectingSource } from "../../src/integrations/prospecting/source.js";
import { createTestDatabase } from "./test-db.js";

export interface TestServices {
  services: Services;
  handle: DatabaseHandle;
  close(): void;
}

export interface TestServicesOptions {
  pixKey?: string;
  prospectingSources?: ProspectingSource[];
  websiteFetch?: typeof fetch;
}

export function createTestServices(overrides: TestServicesOptions = {}): TestServices {
  const handle = createTestDatabase();
  const services = createServices({
    db: handle.db,
    pixKeyType: "PHONE",
    pixKey: overrides.pixKey ?? "+5511999999999",
    ...(overrides.prospectingSources ? { prospectingSources: overrides.prospectingSources } : {}),
    ...(overrides.websiteFetch ? { websiteFetch: overrides.websiteFetch } : {}),
  });
  return { services, handle, close: () => handle.close() };
}
