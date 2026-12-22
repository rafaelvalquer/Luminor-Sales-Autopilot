import { createServices, type Services } from "../../src/services/app.js";
import type { DatabaseHandle } from "../../src/db/client.js";
import { createTestDatabase } from "./test-db.js";

export interface TestServices {
  services: Services;
  handle: DatabaseHandle;
  close(): void;
}

export function createTestServices(overrides: { pixKey?: string } = {}): TestServices {
  const handle = createTestDatabase();
  const services = createServices({
    db: handle.db,
    pixKeyType: "PHONE",
    pixKey: overrides.pixKey ?? "+5511999999999",
  });
  return { services, handle, close: () => handle.close() };
}
