import { ExternalServiceError } from "../../core/errors.js";
import type { CreateGatewayChargeInput, GatewayCharge, PaymentGateway } from "./gateway.js";

/**
 * Gateway usado enquanto o Asaas não está configurado.
 * Falha de forma explícita e auditável em vez de simular pagamentos.
 */
export class NotConfiguredPaymentGateway implements PaymentGateway {
  readonly id = "not_configured";

  async createCharge(_input: CreateGatewayChargeInput): Promise<GatewayCharge> {
    throw new ExternalServiceError(
      "asaas",
      "Gateway financeiro não configurado. Defina ASAAS_API_KEY e ASAAS_WEBHOOK_SECRET no .env.",
    );
  }

  async getCharge(_externalId: string): Promise<GatewayCharge> {
    throw new ExternalServiceError("asaas", "Gateway financeiro não configurado.");
  }

  verifyWebhook(_payload: string, _signature: string | undefined): boolean {
    return false;
  }
}
