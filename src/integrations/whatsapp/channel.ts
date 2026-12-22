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
  onInbound(handler: (message: InboundWhatsAppMessage) => Promise<void>): void;
}
