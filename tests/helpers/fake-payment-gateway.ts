import type {
  CreateGatewayChargeInput,
  GatewayCharge,
  PaymentGateway,
} from "../../src/integrations/payments/gateway.js";

/** Gateway determinístico para testes: nada sai para a rede. */
export class FakePaymentGateway implements PaymentGateway {
  readonly id = "fake";
  readonly webhookSecret = "test-webhook-secret";
  private readonly charges = new Map<string, GatewayCharge>();
  private counter = 0;

  async createCharge(input: CreateGatewayChargeInput): Promise<GatewayCharge> {
    this.counter += 1;
    const externalId = `fake_charge_${this.counter}`;
    const charge: GatewayCharge = {
      externalId,
      status: "pending",
      amountCents: input.amountCents,
      invoiceUrl: `https://fake-gateway.local/invoice/${externalId}`,
      dueDate: "2026-12-31",
      raw: { input, externalId },
    };
    this.charges.set(externalId, charge);
    return charge;
  }

  async getCharge(externalId: string): Promise<GatewayCharge> {
    const charge = this.charges.get(externalId);
    if (!charge) throw new Error(`Cobrança inexistente no fake: ${externalId}`);
    return charge;
  }

  markPaid(externalId: string): void {
    const charge = this.charges.get(externalId);
    if (!charge) throw new Error(`Cobrança inexistente no fake: ${externalId}`);
    this.charges.set(externalId, { ...charge, status: "paid" });
  }

  verifyWebhook(_payload: string, signature: string | undefined): boolean {
    return signature === this.webhookSecret;
  }
}
