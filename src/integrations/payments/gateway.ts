/** Porta do gateway financeiro. O adaptador real (Asaas) implementa este contrato. */

export type GatewayChargeStatus = "pending" | "paid" | "overdue" | "cancelled" | "refunded";

export interface GatewayCharge {
  externalId: string;
  status: GatewayChargeStatus;
  amountCents: number;
  invoiceUrl?: string;
  dueDate?: string;
  raw?: unknown;
}

export interface CreateGatewayChargeInput {
  customer: {
    name: string;
    phone?: string;
    email?: string;
    cpfCnpj?: string;
  };
  amountCents: number;
  description: string;
  /** Referência interna (ex.: id do pagamento) para conciliação. */
  externalReference: string;
  billingType?: "PIX" | "BOLETO" | "CREDIT_CARD";
}

export interface PaymentGateway {
  readonly id: string;
  createCharge(input: CreateGatewayChargeInput): Promise<GatewayCharge>;
  getCharge(externalId: string): Promise<GatewayCharge>;
  /** Valida assinatura do webhook. Sem assinatura válida, nenhum pagamento é confirmado. */
  verifyWebhook(payload: string, signature: string | undefined): boolean;
}
