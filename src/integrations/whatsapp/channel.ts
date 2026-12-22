/** Porta de comunicação com o WhatsApp. O adaptador real usa whatsapp-web.js. */

export interface InboundMedia {
  mimeType: string;
  base64: string;
  filename?: string;
}

export interface InboundWhatsAppMessage {
  externalId: string;
  chatId: string;
  /** Telefone normalizado em E.164, quando identificável. */
  fromPhone: string | null;
  body: string;
  media?: InboundMedia;
  timestamp: number;
  isGroup: boolean;
}

export interface SendTextInput {
  toE164: string;
  chatId?: string | null;
  text: string;
}

export interface SendTextResult {
  externalId: string;
}

/** Confirmação de entrega/leitura do provedor (ack do WhatsApp). */
export interface AckEvent {
  externalId: string;
  /** 1-2: enviada; 3: entregue; 4: lida; negativo: falha. */
  ack: number;
}

export type WhatsAppState =
  | "stopped"
  | "initializing"
  | "qr_required"
  | "connected"
  | "disconnected"
  | "error";

export interface WhatsAppStatus {
  state: WhatsAppState;
  qr: string | null;
  lastError: string | null;
  connectedAt: number | null;
  updatedAt: number;
}

export interface CommunicationChannel {
  readonly id: string;
  start(): Promise<void>;
  stop(): Promise<void>;
  isReady(): boolean;
  status(): WhatsAppStatus;
  sendText(input: SendTextInput): Promise<SendTextResult>;
  /** Verifica se o número possui WhatsApp (não envia mensagem). */
  isRegisteredNumber(phoneE164: string): Promise<boolean>;
  /** Número da própria conta conectada (E.164), quando disponível. */
  ownNumber(): string | null;
  onInbound(handler: (message: InboundWhatsAppMessage) => Promise<void>): void;
  onAck(handler: (event: AckEvent) => void): void;
}
