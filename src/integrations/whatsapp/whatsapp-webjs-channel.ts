import { createRequire } from "node:module";
import qrcodeTerminal from "qrcode-terminal";
import type { Client as WhatsAppClient, Message } from "whatsapp-web.js";
import { ExternalServiceError } from "../../core/errors.js";
import { normalizePhoneE164BR } from "../../core/phone.js";
import type { Logger } from "../../logger.js";
import type {
  AckEvent,
  CommunicationChannel,
  InboundMedia,
  InboundWhatsAppMessage,
  SendTextInput,
  SendTextResult,
  WhatsAppStatus,
} from "./channel.js";

// whatsapp-web.js é CommonJS: import nomeado quebra no ESM do Node.
const require = createRequire(import.meta.url);

export interface WhatsAppWebJsOptions {
  sessionPath: string;
  chromiumPath?: string;
  logger: Logger;
  maxReconnectAttempts?: number;
}

const RECONNECT_BASE_MS = 5_000;
const RECONNECT_MAX_MS = 60_000;

/**
 * Adaptador não oficial via whatsapp-web.js (Chromium/Puppeteer).
 * Sem mecanismos de evasão: apenas sessão autenticada pelo QR do próprio número.
 */
export function createWhatsAppWebJsChannel(options: WhatsAppWebJsOptions): CommunicationChannel {
  let client: WhatsAppClient | null = null;
  let inboundHandler: ((message: InboundWhatsAppMessage) => Promise<void>) | null = null;
  let ackHandler: ((event: AckEvent) => void) | null = null;
  let reconnectTimer: NodeJS.Timeout | null = null;
  let reconnectAttempts = 0;
  let stopping = false;
  let status: WhatsAppStatus = {
    state: "stopped",
    qr: null,
    lastError: null,
    connectedAt: null,
    updatedAt: Date.now(),
  };

  const maxReconnects = options.maxReconnectAttempts ?? 5;

  function setStatus(patch: Partial<WhatsAppStatus>): void {
    status = { ...status, ...patch, updatedAt: Date.now() };
  }

  function scheduleReconnect(): void {
    if (stopping) return;
    if (reconnectTimer) return;
    if (reconnectAttempts >= maxReconnects) {
      setStatus({ state: "error", lastError: "Reconexão automática esgotada. Reinicie manualmente." });
      return;
    }
    reconnectAttempts += 1;
    const delay = Math.min(RECONNECT_BASE_MS * 2 ** (reconnectAttempts - 1), RECONNECT_MAX_MS);
    options.logger.warn({ attempt: reconnectAttempts, delay }, "Reagendando conexão do WhatsApp");
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      void start();
    }, delay);
    reconnectTimer.unref();
  }

  async function handleIncoming(message: Message): Promise<void> {
    try {
      if (message.fromMe || message.isStatus) return;
      const chatId = message.from;
      const isGroup = chatId.endsWith("@g.us");
      const phoneDigits = chatId.split("@")[0] ?? "";
      const fromPhone = isGroup ? null : normalizePhoneE164BR(phoneDigits);

      let media: InboundMedia | undefined;
      if (message.hasMedia) {
        const downloaded = await message.downloadMedia();
        if (downloaded?.data) {
          media = {
            mimeType: downloaded.mimetype,
            base64: downloaded.data,
            ...(downloaded.filename ? { filename: downloaded.filename } : {}),
          };
        }
      }

      const inbound: InboundWhatsAppMessage = {
        externalId: message.id?._serialized ?? message.id?.id ?? `${chatId}-${message.timestamp}`,
        chatId,
        fromPhone,
        body: message.body ?? "",
        ...(media ? { media } : {}),
        timestamp: (message.timestamp ?? Math.floor(Date.now() / 1000)) * 1000,
        isGroup,
      };
      if (inboundHandler) await inboundHandler(inbound);
    } catch (error) {
      options.logger.error({ err: error }, "Falha ao processar mensagem recebida do WhatsApp");
    }
  }

  async function start(): Promise<void> {
    if (client) return;
    stopping = false;
    setStatus({ state: "initializing", qr: null, lastError: null });

    const wweb = require("whatsapp-web.js") as typeof import("whatsapp-web.js");
    const puppeteerOptions: NonNullable<ConstructorParameters<typeof wweb.Client>[0]["puppeteer"]> = {
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
    };
    if (options.chromiumPath) puppeteerOptions.executablePath = options.chromiumPath;

    const instance = new wweb.Client({
      authStrategy: new wweb.LocalAuth({ dataPath: options.sessionPath }),
      puppeteer: puppeteerOptions,
    });
    client = instance;

    instance.on("qr", (qr: string) => {
      setStatus({ state: "qr_required", qr });
      qrcodeTerminal.generate(qr, { small: true });
      options.logger.info("QR Code do WhatsApp gerado. Escaneie no celular do Rafael.");
    });
    instance.on("authenticated", () => {
      options.logger.info("Sessão do WhatsApp autenticada.");
      setStatus({ qr: null });
    });
    instance.on("ready", () => {
      reconnectAttempts = 0;
      setStatus({ state: "connected", qr: null, connectedAt: Date.now(), lastError: null });
      options.logger.info("WhatsApp conectado e pronto.");
    });
    instance.on("auth_failure", (message: string) => {
      setStatus({ state: "error", lastError: `Falha de autenticação: ${message}` });
      options.logger.error({ message }, "Falha de autenticação do WhatsApp");
    });
    instance.on("disconnected", (reason) => {
      setStatus({ state: "disconnected", lastError: `Desconectado: ${String(reason)}` });
      options.logger.warn({ reason }, "WhatsApp desconectado");
      const old = client;
      client = null;
      void old?.destroy().catch(() => undefined);
      scheduleReconnect();
    });
    instance.on("message", (message: Message) => {
      void handleIncoming(message);
    });
    instance.on("message_ack", (message: Message, ack: number) => {
      if (message.fromMe === false) return;
      const externalId = message.id?._serialized ?? message.id?.id;
      if (externalId && ackHandler) ackHandler({ externalId, ack });
    });

    try {
      await instance.initialize();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setStatus({ state: "error", lastError: message });
      options.logger.error({ err: error }, "Falha ao iniciar o WhatsApp");
      await instance.destroy().catch(() => undefined);
      client = null;
    }
  }

  return {
    id: "whatsapp-webjs",

    start,

    async stop(): Promise<void> {
      stopping = true;
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      const instance = client;
      client = null;
      if (instance) await instance.destroy().catch(() => undefined);
      setStatus({ state: "stopped", qr: null });
    },

    isReady(): boolean {
      return status.state === "connected";
    },

    status(): WhatsAppStatus {
      return { ...status };
    },

    async sendText(input: SendTextInput): Promise<SendTextResult> {
      if (!client || status.state !== "connected") {
        throw new ExternalServiceError("whatsapp", "WhatsApp não está conectado.");
      }
      let target = input.chatId ?? null;
      if (!target) {
        const digits = input.toE164.replace(/\D/g, "");
        const numberId = await client.getNumberId(digits);
        if (!numberId) throw new ExternalServiceError("whatsapp", `Número sem WhatsApp: ${input.toE164}`);
        target = numberId._serialized;
      }
      const sent = await client.sendMessage(target, input.text);
      const externalId = sent.id?._serialized ?? sent.id?.id;
      if (!externalId) throw new ExternalServiceError("whatsapp", "Envio sem id externo.");
      return { externalId };
    },

    async isRegisteredNumber(phoneE164: string): Promise<boolean> {
      if (!client || status.state !== "connected") {
        throw new ExternalServiceError("whatsapp", "WhatsApp não está conectado.");
      }
      const digits = phoneE164.replace(/\D/g, "");
      if (digits.length < 10) return false;
      const numberId = await client.getNumberId(digits);
      return Boolean(numberId);
    },

    ownNumber(): string | null {
      const user = client?.info?.wid?.user;
      return user ? normalizePhoneE164BR(user) : null;
    },

    onInbound(handler): void {
      inboundHandler = handler;
    },

    onAck(handler): void {
      ackHandler = handler;
    },
  };
}
