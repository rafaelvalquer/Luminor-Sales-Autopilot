import type {
  AckEvent,
  CommunicationChannel,
  InboundWhatsAppMessage,
  SendTextInput,
  SendTextResult,
  WhatsAppStatus,
} from "../../src/integrations/whatsapp/channel.js";

/** Canal WhatsApp determinístico para testes: sem rede, sem Chromium. */
export class FakeCommunicationChannel implements CommunicationChannel {
  readonly id = "fake-whatsapp";
  readonly sent: SendTextInput[] = [];
  ready = true;
  failNext = false;
  nextError: Error | null = null;
  readonly registeredNumbers = new Set<string>();
  ownNumberValue: string | null = null;
  private inboundHandler: ((message: InboundWhatsAppMessage) => Promise<void>) | null = null;
  private ackHandler: ((event: AckEvent) => void) | null = null;
  private state: WhatsAppStatus = {
    state: "connected",
    qr: null,
    lastError: null,
    connectedAt: Date.now(),
    updatedAt: Date.now(),
  };

  async start(): Promise<void> {
    this.state = { ...this.state, state: "connected", updatedAt: Date.now() };
  }

  async stop(): Promise<void> {
    this.state = { ...this.state, state: "stopped", updatedAt: Date.now() };
  }

  isReady(): boolean {
    return this.ready && this.state.state === "connected";
  }

  status(): WhatsAppStatus {
    return { ...this.state };
  }

  async sendText(input: SendTextInput): Promise<SendTextResult> {
    if (this.nextError) {
      const error = this.nextError;
      this.nextError = null;
      throw error;
    }
    if (this.failNext) {
      this.failNext = false;
      throw new Error("falha simulada de envio");
    }
    this.sent.push(input);
    return { externalId: `fake_out_${this.sent.length}` };
  }

  async isRegisteredNumber(phoneE164: string): Promise<boolean> {
    return this.registeredNumbers.has(phoneE164);
  }

  ownNumber(): string | null {
    return this.ownNumberValue;
  }

  onInbound(handler: (message: InboundWhatsAppMessage) => Promise<void>): void {
    this.inboundHandler = handler;
  }

  onAck(handler: (event: AckEvent) => void): void {
    this.ackHandler = handler;
  }

  async emitInbound(message: InboundWhatsAppMessage): Promise<void> {
    if (!this.inboundHandler) throw new Error("Nenhum handler inbound registrado");
    await this.inboundHandler(message);
  }

  emitAck(externalId: string, ack: number): void {
    if (!this.ackHandler) throw new Error("Nenhum handler de ack registrado");
    this.ackHandler({ externalId, ack });
  }
}
