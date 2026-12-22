import { createServices, type Services } from "../../src/services/app.js";
import { FakePaymentGateway } from "./fake-payment-gateway.js";
import { createTestDatabase } from "./test-db.js";

export interface TestServices {
  services: Services;
  gateway: FakePaymentGateway;
  close(): void;
}

export function createTestServices(): TestServices {
  const handle = createTestDatabase();
  const gateway = new FakePaymentGateway();
  const services = createServices({ db: handle.db, paymentGateway: gateway });
  return { services, gateway, close: () => handle.close() };
}
